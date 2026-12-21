'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');

const SECRET = 'mock-only-secret-long-enough-for-hmac-tests';
const VERIFIED_A = {
  id: 'customer-a',
  email: 'a@example.test',
  phone: '+233241234567',
  email_confirmed_at: '2026-12-20T10:00:00.000Z',
  phone_confirmed_at: '2026-12-20T10:01:00.000Z'
};

function memoryAdmin(seed = {}) {
  const tables = {
    byteharbor_social_trial_registry: [...(seed.registry || [])],
    byteharbor_social_subscriptions: [...(seed.subscriptions || [])]
  };
  let nextId = 1;

  function builder(table) {
    let filters = [];
    let pendingInsert = null;
    const q = {
      select() { return q; },
      eq(column, value) { filters.push((row) => row[column] === value); return q; },
      in(column, values) { filters.push((row) => values.includes(row[column])); return q; },
      order() { return q; },
      insert(value) { pendingInsert = value; return q; },
      async maybeSingle() {
        const found = (tables[table] || []).filter((row) => filters.every((fn) => fn(row)));
        return { data: found[0] || null, error: null };
      },
      async single() {
        const result = await q.executeInsert();
        return result;
      },
      async executeInsert() {
        const rows = tables[table] || (tables[table] = []);
        const values = Array.isArray(pendingInsert) ? pendingInsert : [pendingInsert];
        for (const value of values) {
          if (table === 'byteharbor_social_trial_registry' &&
              rows.some((row) => row.phone_hmac === value.phone_hmac || row.email_hmac === value.email_hmac)) {
            return { data: null, error: { code: '23505' } };
          }
          if (table === 'byteharbor_social_subscriptions' &&
              rows.some((row) => row.owner_id === value.owner_id &&
                row.platform === value.platform &&
                ['trialing', 'pending', 'active', 'past_due'].includes(row.status))) {
            return { data: null, error: { code: '23505' } };
          }
          rows.push({ id: 'mock-' + nextId++, ...value });
        }
        const inserted = rows.slice(-values.length);
        return { data: inserted.length === 1 ? inserted[0] : inserted, error: null };
      },
      then(resolve, reject) {
        const found = (tables[table] || []).filter((row) => filters.every((fn) => fn(row)));
        return Promise.resolve({ data: found, error: null }).then(resolve, reject);
      }
    };
    return q;
  }

  return { tables, from: builder };
}

async function withApi({ users = { 'token-a': VERIFIED_A }, seed }, run) {
  const admin = memoryAdmin(seed);
  const authClient = { auth: { async getUser(token) {
    const user = users[token];
    return user
      ? { data: { user }, error: null }
      : { data: { user: null }, error: { message: 'invalid token' } };
  } } };
  const app = createApp({ authClient, admin, trialHmacSecret: SECRET });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try { await run(base, admin); }
  finally { await new Promise((resolve, reject) => server.close((e) => e ? reject(e) : resolve())); }
}

test('trial claim requires both verified email and verified phone', async () => {
  const unverified = { ...VERIFIED_A, phone_confirmed_at: null };
  await withApi({ users: { 'token-a': unverified } }, async (base) => {
    const response = await fetch(base + '/api/social/trial/claim', {
      method: 'POST',
      headers: { Authorization: 'Bearer token-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'facebook' })
    });
    assert.equal(response.status, 403);
  });
});

test('one phone cannot claim the shared trial under a second customer account', async () => {
  const secondCustomer = {
    ...VERIFIED_A,
    id: 'customer-b',
    email: 'b@example.test'
  };
  await withApi({ users: { 'token-a': VERIFIED_A, 'token-b': secondCustomer } }, async (base) => {
    const claim = (token, platform) => fetch(base + '/api/social/trial/claim', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform })
    });
    const first = await claim('token-a', 'facebook');
    assert.equal(first.status, 201);
    const second = await claim('token-b', 'instagram');
    assert.equal(second.status, 409);
  });
});

test('different platforms for the same verified customer share one fixed three-day trial window', async () => {
  await withApi({}, async (base, admin) => {
    const claim = (platform) => fetch(base + '/api/social/trial/claim', {
      method: 'POST',
      headers: { Authorization: 'Bearer token-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform })
    });
    const facebookResponse = await claim('facebook');
    assert.equal(facebookResponse.status, 201);
    const facebook = await facebookResponse.json();

    const instagramResponse = await claim('instagram');
    assert.equal(instagramResponse.status, 201);
    const instagram = await instagramResponse.json();

    assert.equal(admin.tables.byteharbor_social_trial_registry.length, 1);
    assert.equal(admin.tables.byteharbor_social_subscriptions.length, 2);
    assert.equal(instagram.subscription.trial_started_at, facebook.subscription.trial_started_at);
    assert.equal(instagram.subscription.trial_ends_at, facebook.subscription.trial_ends_at);
  });
});

test('entitlements are isolated by authenticated owner and platform', async () => {
  const now = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const otherNow = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const seed = { subscriptions: [
    { id: 'a-fb', owner_id: 'customer-a', platform: 'facebook', status: 'active', current_period_end: now },
    { id: 'a-ig', owner_id: 'customer-a', platform: 'instagram', status: 'cancelled', current_period_end: now },
    { id: 'b-tt', owner_id: 'customer-b', platform: 'tiktok', status: 'active', current_period_end: otherNow }
  ] };
  await withApi({ seed }, async (base) => {
    const response = await fetch(base + '/api/social/entitlements', {
      headers: { Authorization: 'Bearer token-a' }
    });
    assert.equal(response.status, 200);
    const { entitlements } = await response.json();
    assert.equal(entitlements.facebook.enabled, true);
    assert.equal(entitlements.instagram.enabled, false);
    assert.equal(entitlements.tiktok.enabled, false);
  });
});
