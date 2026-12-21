'use strict';

const PLATFORMS = new Set(['facebook', 'instagram', 'tiktok']);
const TRIAL_MS = 3 * 24 * 60 * 60 * 1000;

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function validPhone(value) {
  const phone = String(value || '').replace(/[\\s()-]/g, '');
  return /^\\+[1-9]\\d{7,14}$/.test(phone) ? phone : null;
}

function verifiedIdentity(user) {
  const email = normalizeEmail(user?.email);
  const phone = validPhone(user?.phone);
  return Boolean(email && user?.email_confirmed_at && phone && user?.phone_confirmed_at);
}

function createTrialWindow(start = new Date()) {
  const startedAt = new Date(start);
  if (Number.isNaN(startedAt.getTime())) throw new TypeError('Invalid trial start time');
  return {
    trial_started_at: startedAt.toISOString(),
    trial_ends_at: new Date(startedAt.getTime() + TRIAL_MS).toISOString()
  };
}

function entitlementIsActive(row, now = Date.now()) {
  if (!row || !['trialing', 'active'].includes(row.status)) return false;
  const end = row.status === 'trialing' ? row.trial_ends_at : row.current_period_end;
  const endTime = end ? new Date(end).getTime() : NaN;
  return Number.isFinite(endTime) && endTime > now;
}

module.exports = {
  PLATFORMS,
  normalizeEmail,
  validPhone,
  verifiedIdentity,
  createTrialWindow,
  entitlementIsActive
};
