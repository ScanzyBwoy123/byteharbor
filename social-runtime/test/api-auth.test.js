'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');

const CUSTOMER_ID = 'customer-a';

function makeAdmin() {
  const filters = [];
  const rows = {
    byteharbor_social_accounts: [
      { id: 'account-a', owner_id: CUSTOMER_ID, platform: 'facebook', username: 'alpha' },
      { id: 'account-b', owner_id: 'customer-b', platform: 'instagram', username: 'beta' }
    ],
    byteharbor_social_subscriptions: []
  };

  return {
    filters,
    from(table) {
      const query = {
        select() { return query; },
        eq(column, value) { filters.push({ table, column, value }); return query; },
        order() { return query; },
        in() { return query; },
        maybeSingle: async () => ({ data: null, error: null }),
        single: async () => ({ data: null, error: null }),
        insert() { return query; },
        then(resolve, reject) {
          const ownerFilter = filters.findLast((item) => item.table === table && item.column === 'owner_id');
          const data = (rows[table] || []).filter((row) => !ownerFilter || row.owner_id === ownerFilter.value);
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        }
      };
      return query;
    }
  };
}

async function withServer(run) {
  const admin = makeAdmin();
  const authClient = {
    auth: {
      async getUser(token) {
        if (token === 'valid-customer-a') {
          return { data: { user: { id: CUSTOMER_ID, email: 'a@example.com' } }, error: null };
        }
        return { data: { user: null }, error: { message: 'Invalid token' } };
      }
    }
  };
  const app = createApp({
    authClient,
    admin,
    trialHmacSecret: 'test-only-secret-that-is-long-enough-for-unit-tests',
    allowedOrigins: ['https://example.test']
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  try {
    await run('http://127.0.0.1:' + address.port, admin);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test('customer endpoints reject requests without a bearer token', async () => {
  await withServer(async (base) => {
    const response = await fetch(base + '/api/social/accounts');
    assert.equal(response.status, 401);
    assert.equal((await response.json()).ok, false);
  });
});

test('customer endpoints reject invalid bearer tokens', async () => {
  await withServer(async (base) => {
    const response = await fetch(base + '/api/social/me', {
      headers: { Authorization: 'Bearer forged-token' }
    });
    assert.equal(response.status, 401);
  });
});

test('account query is scoped to the authenticated customer', async () => {
  await withServer(async (base, admin) => {
    const response = await fetch(base + '/api/social/accounts', {
      headers: { Authorization: 'Bearer valid-customer-a' }
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.accounts.map((account) => account.id), ['account-a']);
    assert.ok(admin.filters.some((filter) =>
      filter.table === 'byteharbor_social_accounts' &&
      filter.column === 'owner_id' &&
      filter.value === CUSTOMER_ID
    ));
    assert.equal(body.accounts.some((account) => account.owner_id === 'customer-b'), false);
  });
});
