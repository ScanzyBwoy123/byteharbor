# ByteHarbor Social Runtime

This service is intentionally separate from `customer-runtime/`. Do not mount it into or replace the existing WhatsApp process.

## Included API

- `GET /health`
- `GET /api/social/me`
- `GET /api/social/accounts`
- `GET /api/social/subscriptions`
- `GET /api/social/entitlements`
- `POST /api/social/trial/claim` with JSON body `{"platform":"facebook"}`, `instagram`, or `tiktok`

All customer endpoints require a Supabase access token in `Authorization: Bearer <token>`.

Trial eligibility requires Supabase Auth to confirm both the customer's email and E.164 phone number. The first platform starts a single three-day clock in `byteharbor_social_trial_registry`; claims for other platforms use that same original expiry. HMAC digests are stored instead of raw phone/email values. A database unique index prevents concurrent current subscriptions for the same customer/platform.

## Required server-only environment variables

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — never place in browser code or Git.
- `BYTEHARBOR_SOCIAL_TRIAL_HMAC_SECRET` — generate a random secret of at least 32 bytes.
- `BYTEHARBOR_SOCIAL_ALLOWED_ORIGINS` — comma-separated exact frontend origins.

Do not deploy until these secrets are configured in the target runtime. Do not log access tokens, raw phone numbers, email addresses, or provider credentials.

## Deliberately not included

OAuth start/callback, provider token storage, token encryption, Paystack checkout/webhooks, bot actions, and social-platform automation are not enabled here. They require separate implementation and provider approval. This API does not alter the WhatsApp runtime.
