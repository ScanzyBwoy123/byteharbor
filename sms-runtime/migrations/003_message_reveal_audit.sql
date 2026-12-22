alter table public.sms_audit_logs drop constraint if exists sms_audit_logs_event_type_check;
alter table public.sms_audit_logs add constraint sms_audit_logs_event_type_check check (event_type in ('device_paired','device_heartbeat','sms_received','sms_sent','device_revoked','message_body_revealed'));
