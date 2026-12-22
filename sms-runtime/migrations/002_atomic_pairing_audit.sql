create table if not exists public.sms_audit_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid references public.sms_devices(id) on delete set null,
  event_type text not null check (event_type in ('device_paired','device_heartbeat','sms_received','sms_sent','device_revoked','message_body_revealed')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.sms_audit_logs enable row level security;
revoke all on public.sms_audit_logs from anon, authenticated;
grant all on public.sms_audit_logs to service_role;

create or replace function public.sms_claim_pairing_code(p_code_hash text, p_device_id uuid, p_token_hash text)
returns table(owner_id uuid, device_name text, device_kind text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pairing public.sms_pairing_codes%rowtype;
begin
  select * into v_pairing
  from public.sms_pairing_codes
  where code_hash = p_code_hash and used_at is null and expires_at > now()
  for update;
  if not found then return; end if;
  update public.sms_pairing_codes set used_at = now() where id = v_pairing.id;
  insert into public.sms_devices(id, owner_id, device_name, device_kind, token_hash, last_seen_at)
  values (p_device_id, v_pairing.owner_id, v_pairing.device_name, v_pairing.device_kind, p_token_hash, now());
  insert into public.sms_audit_logs(owner_id, device_id, event_type, metadata)
  values (v_pairing.owner_id, p_device_id, 'device_paired', jsonb_build_object('device_kind', v_pairing.device_kind));
  return query select v_pairing.owner_id, v_pairing.device_name, v_pairing.device_kind;
end;
$$;
revoke all on function public.sms_claim_pairing_code(text, uuid, text) from public, anon, authenticated;
grant execute on function public.sms_claim_pairing_code(text, uuid, text) to service_role;
