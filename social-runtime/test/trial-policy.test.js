'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PLATFORMS,
  normalizeEmail,
  validPhone,
  verifiedIdentity,
  createTrialWindow,
  entitlementIsActive
} = require('../trial-policy');

test('only the three supported social platforms are accepted', () => {
  assert.deepEqual([...PLATFORMS], ['facebook', 'instagram', 'tiktok']);
  assert.equal(PLATFORMS.has('whatsapp'), false);
});

test('email normalization is case- and whitespace-insensitive', () => {
  assert.equal(normalizeEmail('  USER@Example.COM '), 'user@example.com');
});

test('phone validation accepts E.164 and rejects local or malformed numbers', () => {
  assert.equal(validPhone('+233 24 123 4567'), '+233241234567');
  assert.equal(validPhone('0241234567'), null);
  assert.equal(validPhone('+0123456789'), null);
  assert.equal(validPhone('+233123'), null);
});

test('trial requires both email and phone verification', () => {
  const verified = {
    email: 'user@example.com',
    phone: '+233241234567',
    email_confirmed_at: '2026-12-20T10:00:00.000Z',
    phone_confirmed_at: '2026-12-20T10:01:00.000Z'
  };
  assert.equal(verifiedIdentity(verified), true);
  assert.equal(verifiedIdentity({ ...verified, phone_confirmed_at: null }), false);
  assert.equal(verifiedIdentity({ ...verified, email_confirmed_at: null }), false);
  assert.equal(verifiedIdentity({ ...verified, phone: '0241234567' }), false);
});

test('trial window lasts exactly three days', () => {
  const window = createTrialWindow('2026-12-21T12:00:00.000Z');
  assert.equal(window.trial_started_at, '2026-12-21T12:00:00.000Z');
  assert.equal(window.trial_ends_at, '2026-12-24T12:00:00.000Z');
  assert.throws(() => createTrialWindow('not-a-date'), TypeError);
});

test('entitlements are platform-status and expiry aware', () => {
  const now = Date.parse('2026-12-21T12:00:00.000Z');
  assert.equal(entitlementIsActive({ status: 'trialing', trial_ends_at: '2026-12-22T12:00:00.000Z' }, now), true);
  assert.equal(entitlementIsActive({ status: 'trialing', trial_ends_at: '2026-12-20T12:00:00.000Z' }, now), false);
  assert.equal(entitlementIsActive({ status: 'active', current_period_end: '2026-12-22T12:00:00.000Z' }, now), true);
  assert.equal(entitlementIsActive({ status: 'past_due', current_period_end: '2026-12-22T12:00:00.000Z' }, now), false);
  assert.equal(entitlementIsActive({ status: 'cancelled', current_period_end: '2026-12-22T12:00:00.000Z' }, now), false);
});
