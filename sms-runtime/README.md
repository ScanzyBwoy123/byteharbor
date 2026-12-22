# ByteHarbor SMS Runtime (isolated)

This service is intentionally separate from the existing ByteHarbor runtime and does not modify existing bot, hosting, or API services.

## Required environment
- SUPABASE_URL
- SUPABASE_ANON_KEY
- SUPABASE_SERVICE_ROLE_KEY (server only; never put in a browser or Android app)
- SMS_ENCRYPTION_KEY (base64 for 32 random bytes)
- SMS_APP_ORIGIN (defaults to the ByteHarbor GitHub Pages origin)
- PORT (optional; defaults to 3030)

Generate an encryption key with: `openssl rand -base64 32`.

## Database
Create a separate Supabase project for SMS Monitor, then run `schema.sql` in its SQL editor. Do not reuse or alter existing project tables for this isolated service unless explicitly approved.

## API
- GET /health and /ready
- POST /api/pairing-codes (owner Supabase bearer token; {deviceName, kind})
- POST /api/device/pair ({code}) returns a one-time device token
- POST /api/device/heartbeat (X-Device-Token)
- POST /api/device/messages (X-Device-Token; owner-consent confirmation required)
- GET /api/devices (owner Supabase bearer token)
- DELETE /api/devices/:id (owner Supabase bearer token)

Device tokens are stored only as SHA-256 hashes. Message bodies are encrypted using AES-256-GCM before storage; previews are masked. This is a backend foundation, not a completed Android application or modem driver. No device is connected until a real paired connector sends a heartbeat.

## Safety
Only pair devices and SIMs you own or are explicitly authorized to administer. Do not use this service for covert monitoring. Device-side permission prompts and consent confirmation must be implemented in the companion connector before production use.