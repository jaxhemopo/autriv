-- Migration: 20260702_coach_usage_log_constraints.sql
-- B-006 (companion): governance tightening for coach_usage_log
--
-- Companion to 20260702_coach_usage_log.sql. Adds:
--   1. CHECK constraint on `provider` to enforce the documented enum.
--   2. Foreign key from `user_id` to auth.users(id).
--   3. RLS enable + explicit policy for service_role (write + read).
--
-- All blocks are wrapped in `DO $$ ... $$` so the migration is idempotent
-- on re-run. The underlying table is unchanged in shape — only governance.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. CHECK constraint on provider
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'coach_usage_log_provider_check'
      AND conrelid = 'public.coach_usage_log'::regclass
  ) THEN
    ALTER TABLE public.coach_usage_log
      ADD CONSTRAINT coach_usage_log_provider_check
      CHECK (provider IN ('deepseek', 'gemini'));
  END IF;
END $$;

COMMENT ON CONSTRAINT coach_usage_log_provider_check ON public.coach_usage_log
  IS 'Provider must be one of the currently configured LLM providers.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Foreign key on user_id → auth.users(id)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'coach_usage_log_user_id_fkey'
      AND conrelid = 'public.coach_usage_log'::regclass
  ) THEN
    ALTER TABLE public.coach_usage_log
      ADD CONSTRAINT coach_usage_log_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;

COMMENT ON CONSTRAINT coach_usage_log_user_id_fkey ON public.coach_usage_log
  IS 'ON DELETE CASCADE: when an auth user is removed, their usage rows go with them.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Row-level security + service_role policy
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.coach_usage_log ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename  = 'coach_usage_log'
      AND policyname = 'coach_usage_log_service_all'
  ) THEN
    CREATE POLICY coach_usage_log_service_all
      ON public.coach_usage_log
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

COMMENT ON POLICY coach_usage_log_service_all ON public.coach_usage_log
  IS 'Service role (edge functions) read + write only. Anon / authenticated have no access; cost analytics require the service role.';

-- The default Supabase GRANTs (anon/authenticated) do not get base table
-- access once RLS is enabled, but we leave any inherited grants in place
-- and rely on the policy above to keep the table locked down to service_role.
