-- ByteHarbor <-> NexaBot integration preparation.
-- Review-only migration: do not apply until the matching NexaBot adapter is ready.

ALTER TABLE public.byteharbor_customer_bots
  ADD COLUMN IF NOT EXISTS nexabot_account_id uuid,
  ADD COLUMN IF NOT EXISTS verified_whatsapp_number text,
  ADD COLUMN IF NOT EXISTS paired_at timestamptz,
  ADD COLUMN IF NOT EXISTS trial_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS trial_expires_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS byteharbor_customer_bots_nexabot_account_id_uidx
  ON public.byteharbor_customer_bots (nexabot_account_id)
  WHERE nexabot_account_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'byteharbor_customer_bots_trial_window_check'
      AND conrelid = 'public.byteharbor_customer_bots'::regclass
  ) THEN
    ALTER TABLE public.byteharbor_customer_bots
      ADD CONSTRAINT byteharbor_customer_bots_trial_window_check
      CHECK (
        (trial_started_at IS NULL AND trial_expires_at IS NULL)
        OR
        (trial_started_at IS NOT NULL AND trial_expires_at > trial_started_at)
      );
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION byteharbor_private.confirm_nexabot_pairing_and_claim_trial(
  p_bot_id uuid,
  p_nexabot_account_id uuid,
  p_verified_phone_e164 text,
  p_phone_hash text
)
RETURNS TABLE (
  trial_activated boolean,
  trial_started_at timestamptz,
  trial_expires_at timestamptz,
  reason text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_bot public.byteharbor_customer_bots%ROWTYPE;
  v_claimed_hash text;
  v_started_at timestamptz;
  v_expires_at timestamptz;
BEGIN
  IF p_bot_id IS NULL
     OR p_nexabot_account_id IS NULL
     OR p_verified_phone_e164 IS NULL
     OR p_verified_phone_e164 !~ '^[1-9][0-9]{7,14}$'
     OR p_phone_hash IS NULL
     OR p_phone_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid pairing confirmation input';
  END IF;

  SELECT *
    INTO v_bot
    FROM public.byteharbor_customer_bots
   WHERE id = p_bot_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ByteHarbor bot not found';
  END IF;

  IF v_bot.whatsapp_number IS DISTINCT FROM p_verified_phone_e164 THEN
    RAISE EXCEPTION 'Verified WhatsApp number does not match the bot record';
  END IF;

  IF v_bot.nexabot_account_id IS NOT NULL
     AND v_bot.nexabot_account_id <> p_nexabot_account_id THEN
    RAISE EXCEPTION 'Bot is already mapped to a different NexaBot account';
  END IF;

  UPDATE public.byteharbor_customer_bots
     SET nexabot_account_id = p_nexabot_account_id,
         verified_whatsapp_number = p_verified_phone_e164,
         paired_at = COALESCE(paired_at, pg_catalog.now()),
         status = 'connected',
         updated_at = pg_catalog.now()
   WHERE id = p_bot_id;

  -- A bot that already received a trial cannot receive another one.
  IF v_bot.trial_started_at IS NOT NULL THEN
    RETURN QUERY SELECT false, v_bot.trial_started_at, v_bot.trial_expires_at, 'bot_trial_already_started'::text;
    RETURN;
  END IF;

  INSERT INTO byteharbor_private.trial_phone_claims (phone_hash)
  VALUES (p_phone_hash)
  ON CONFLICT (phone_hash) DO NOTHING
  RETURNING phone_hash INTO v_claimed_hash;

  IF v_claimed_hash IS NULL THEN
    RETURN QUERY SELECT false, NULL::timestamptz, NULL::timestamptz, 'phone_trial_already_claimed'::text;
    RETURN;
  END IF;

  v_started_at := pg_catalog.now();
  v_expires_at := v_started_at + interval '72 hours';

  UPDATE public.byteharbor_customer_bots
     SET trial_started_at = v_started_at,
         trial_expires_at = v_expires_at,
         updated_at = v_started_at
   WHERE id = p_bot_id;

  RETURN QUERY SELECT true, v_started_at, v_expires_at, 'trial_activated'::text;
END
$function$;

REVOKE ALL ON FUNCTION byteharbor_private.confirm_nexabot_pairing_and_claim_trial(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION byteharbor_private.confirm_nexabot_pairing_and_claim_trial(uuid, uuid, text, text)
  TO service_role;
