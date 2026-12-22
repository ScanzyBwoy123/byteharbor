create extension if not exists pgcrypto;

create table if not exists public.sms_pairing_codes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null unique,
  device_name text not null,
  device_kind text not null check (device_kind in ('android','gsm-modem')),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.sms_devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  device_name text not null,
  device_kind text not null check (device_kind in ('android','gsm-modem')),
  token_hash text not null unique,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.sms_messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null references public.sms_devices(id) on delete cascade,
  external_id text not null,
  direction text not null check (direction in ('inbound','outbound')),
  phone_number text not null,
  body_ciphertext text not null,
  body_iv text not null,
  body_tag text not null,
  preview text not null,
  is_otp boolean not null default false,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(device_id, external_id)
);

alter table public.sms_pairing_codes enable row level security;
alter table public.sms_devices enable row level security;
alter table public.sms_messages enable row level security;

revoke all on public.sms_pairing_codes, public.sms_devices, public.sms_messages from anon, authenticated;
grant all on public.sms_pairing_codes, public.sms_devices, public.sms_messages to service_role;