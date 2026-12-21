'use strict';

const crypto = require('node:crypto');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { createClient } = require('@supabase/supabase-js');

const PORT = Number(process.env.PORT || 3100);
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TRIAL_HMAC_SECRET = process.env.BYTEHARBOR_SOCIAL_TRIAL_HMAC_SECRET;
const ALLOWED_ORIGINS = new Set(
  (process.env.BYTEHARBOR_SOCIAL_ALLOWED_ORIGINS || 'https://scanzybwoy123.github.io')
    .split(',').map((value) => value.trim()).filter(Boolean)
);
const PLATFORMS = new Set(['facebook', 'instagram', 'tiktok']);
const TRIAL_MS = 3 * 24 * 60 * 60 * 1000;

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || ALLOWED_ORIGINS.has(origin)) return callback(null, true);
    return callback(new Error('Origin not allowed'));
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type']
}));
app.use(express.json({ limit: '16kb' }));
app.use(rateLimit({
  windowMs: 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

const configured = Boolean(
  SUPABASE_URL && SUPABASE_ANON_KEY &&
  SUPABASE_SERVICE_ROLE_KEY && TRIAL_HMAC_SECRET
);
const authClient = SUPABASE_URL && SUPABASE_ANON_KEY
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
  : null;
const admin = configured
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
  : null;

function digest(value) {
  return crypto.createHmac('sha256', TRIAL_HMAC_SECRET).update(value).digest('hex');
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function validPhone(value) {
  const phone = String(value || '').replace(/[\s()-]/g, '');
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

function sendError(res, status, error) {
  return res.status(status).json({ ok: false, error });
}

async function requireCustomer(req, res, next) {
  const match = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!match) return sendError(res, 401, 'Sign-in required.');
  if (!authClient || !admin) return sendError(res, 503, 'Social backend is not configured.');

  try {
    const { data, error } = await authClient.auth.getUser(match[1]);
    if (error || !data?.user?.id) return sendError(res, 401, 'Your sign-in session is invalid or expired.');
    req.customer = data.user;
    return next();
  } catch {
    return sendError(res, 401, 'Could not verify your sign-in session.');
  }
}

function verifiedIdentity(user) {
  const email = normalizeEmail(user.email);
  const phone = validPhone(user.phone);
  return Boolean(
    email && user.email_confirmed_at &&
    phone && user.phone_confirmed_at
  );
}

async function findTrial(phoneHash, emailHash) {
  const byPhone = await admin.from('byteharbor_social_trial_registry')
    .select('id, owner_id, phone_hmac, email_hmac, trial_started_at, trial_ends_at')
    .eq('phone_hmac', phoneHash).maybeSingle();
  if (byPhone.error) throw byPhone.error;

  const byEmail = await admin.from('byteharbor_social_trial_registry')
    .select('id, owner_id, phone_hmac, email_hmac, trial_started_at, trial_ends_at')
    .eq('email_hmac', emailHash).maybeSingle();
  if (byEmail.error) throw byEmail.error;

  return { byPhone: byPhone.data, byEmail: byEmail.data };
}

app.get('/health', (_req, res) => {
  res.status(configured ? 200 : 503).json({
    ok: configured,
    service: 'byteharbor-social-runtime',
    configured
  });
});

app.get('/api/social/me', requireCustomer, (req, res) => {
  res.json({
    ok: true,
    customerId: req.customer.id,
    email: req.customer.email || null,
    emailVerified: Boolean(req.customer.email_confirmed_at),
    phoneVerified: Boolean(req.customer.phone_confirmed_at)
  });
});

app.get('/api/social/accounts', requireCustomer, async (req, res) => {
  const { data, error } = await admin.from('byteharbor_social_accounts')
    .select('id, platform, provider_account_id, display_name, username, token_expires_at, granted_scopes, status, connected_at')
    .eq('owner_id', req.customer.id)
    .order('created_at', { ascending: false });
  if (error) return sendError(res, 500, 'Could not load social accounts.');
  return res.json({ ok: true, accounts: data || [] });
});

app.get('/api/social/subscriptions', requireCustomer, async (req, res) => {
  const { data, error } = await admin.from('byteharbor_social_subscriptions')
    .select('id, platform, plan_name, status, amount_minor, currency, trial_started_at, trial_ends_at, current_period_start, current_period_end, cancel_at_period_end, cancelled_at, created_at')
    .eq('owner_id', req.customer.id)
    .order('created_at', { ascending: false });
  if (error) return sendError(res, 500, 'Could not load subscriptions.');
  return res.json({ ok: true, subscriptions: data || [] });
});

app.get('/api/social/entitlements', requireCustomer, async (req, res) => {
  const { data, error } = await admin.from('byteharbor_social_subscriptions')
    .select('platform, status, trial_ends_at, current_period_end, cancel_at_period_end')
    .eq('owner_id', req.customer.id)
    .in('status', ['trialing', 'active', 'past_due']);
  if (error) return sendError(res, 500, 'Could not check social access.');

  const now = Date.now();
  const entitlements = Object.fromEntries([...PLATFORMS].map((platform) => {
    const row = (data || []).find((item) => {
      if (item.platform !== platform) return false;
      const end = item.status === 'trialing' ? item.trial_ends_at : item.current_period_end;
      return end && new Date(end).getTime() > now &&
        (item.status === 'trialing' || item.status === 'active');
    });
    return [platform, {
      enabled: Boolean(row),
      status: row?.status || 'inactive',
      endsAt: row?.status === 'trialing' ? row.trial_ends_at : row?.current_period_end || null
    }];
  }));
  return res.json({ ok: true, entitlements });
});

app.post('/api/social/trial/claim', requireCustomer, async (req, res) => {
  const platform = String(req.body?.platform || '').toLowerCase();
  if (!PLATFORMS.has(platform)) return sendError(res, 400, 'Choose Facebook, Instagram or TikTok.');
  if (!verifiedIdentity(req.customer)) {
    return sendError(res, 403, 'Verify both your email address and phone number before claiming a trial.');
  }

  const phone = validPhone(req.customer.phone);
  const email = normalizeEmail(req.customer.email);
  const phoneHash = digest('phone:' + phone);
  const emailHash = digest('email:' + email);
  const now = new Date();
  let trial = null;

  try {
    const { data: existing, error: lookupError } = await admin.from('byteharbor_social_subscriptions')
      .select('id, status, trial_started_at, trial_ends_at, current_period_end')
      .eq('owner_id', req.customer.id)
      .eq('platform', platform)
      .in('status', ['trialing', 'pending', 'active', 'past_due'])
      .maybeSingle();
    if (lookupError) return sendError(res, 500, 'Could not check the platform subscription.');
    if (existing) {
      if (existing.status === 'trialing' &&
          new Date(existing.trial_ends_at).getTime() > Date.now()) {
        return res.json({ ok: true, platform, subscription: existing, trialEndsAt: existing.trial_ends_at });
      }
      return sendError(res, 409, 'This platform already has a current subscription.');
    }

    const matches = await findTrial(phoneHash, emailHash);
    if (matches.byEmail && matches.byEmail.phone_hmac !== phoneHash) {
      return sendError(res, 409, 'This verified email has already been used for a social-bot trial.');
    }
    if (matches.byPhone) {
      if (matches.byPhone.owner_id !== req.customer.id) {
        return sendError(res, 409, 'This verified phone number has already been used for a social-bot trial.');
      }
      trial = matches.byPhone;
      if (new Date(trial.trial_ends_at).getTime() <= now.getTime()) {
        return sendError(res, 409, 'The three-day social-bot trial for this phone number has ended.');
      }
    } else {
      const startedAt = now.toISOString();
      const endsAt = new Date(now.getTime() + TRIAL_MS).toISOString();
      const { data, error } = await admin.from('byteharbor_social_trial_registry')
        .insert({
          owner_id: req.customer.id,
          phone_hmac: phoneHash,
          email_hmac: emailHash,
          phone_verified_at: req.customer.phone_confirmed_at,
          email_verified_at: req.customer.email_confirmed_at,
          trial_started_at: startedAt,
          trial_ends_at: endsAt
        })
        .select('id, owner_id, phone_hmac, email_hmac, trial_started_at, trial_ends_at')
        .single();

      if (error) {
        if (error.code === '23505') {
          const raced = await findTrial(phoneHash, emailHash);
          if (raced.byPhone?.owner_id === req.customer.id &&
              new Date(raced.byPhone.trial_ends_at).getTime() > Date.now()) {
            trial = raced.byPhone;
          } else {
            return sendError(res, 409, 'A trial has already been claimed with this verified phone or email.');
          }
        } else {
          return sendError(res, 500, 'Could not register the trial.');
        }
      } else {
        trial = data;
      }
    }

    const { data: subscription, error: insertError } = await admin.from('byteharbor_social_subscriptions')
      .insert({
        owner_id: req.customer.id,
        platform,
        plan_name: 'trial',
        status: 'trialing',
        currency: 'GHS',
        trial_started_at: trial.trial_started_at,
        trial_ends_at: trial.trial_ends_at,
        current_period_start: trial.trial_started_at,
        current_period_end: trial.trial_ends_at
      })
      .select('id, platform, plan_name, status, trial_started_at, trial_ends_at')
      .single();

    if (insertError) {
      if (insertError.code === '23505') {
        return sendError(res, 409, 'A current subscription already exists for this platform.');
      }
      return sendError(res, 500, 'Could not start the social-bot trial.');
    }

    return res.status(201).json({
      ok: true,
      platform,
      subscription,
      trialEndsAt: trial.trial_ends_at,
      message: 'Your three-day trial is active for this platform. The same verified phone can receive only one three-day trial across all social platforms.'
    });
  } catch {
    return sendError(res, 500, 'The trial request could not be completed.');
  }
});

app.use((err, _req, res, _next) => {
  if (err?.message === 'Origin not allowed') return sendError(res, 403, 'Origin not allowed.');
  return sendError(res, 500, 'Internal server error.');
});

app.listen(PORT, '0.0.0.0', () => {
  console.log('ByteHarbor social runtime listening on port ' + PORT);
});
