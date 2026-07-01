-- Migration: 20260702_coach_budget_alerts.sql
-- B-014: Per-user weekly token budget + alert
--
-- Closes the B-006 → B-013 → B-014 thread: now that coach_usage_log has the
-- raw rows AND daily rollup views, the natural next step is "who is burning
-- the most, and which users need an alert?" This migration ships a
-- read-only monitor that fires idempotent alerts when any single user
-- exceeds a configurable weekly token threshold.
--
-- Three artifacts:
--   1. coach_budget_alerts        — append-only log of fired alerts (PK =
--                                    (user_id, week_start) so the same user
--                                    + week can never fire twice)
--   2. coach_budget_alert_candidates
--                                 — pure SQL view: users currently over the
--                                    default 5M token / rolling-7-day budget
--                                    with their actual usage
--   3. fire_weekly_budget_alerts() — parameterized RPC: takes a threshold
--                                    + week-start, dedupes against the log
--                                    table, and inserts a row per newly
--                                    qualifying user. Returns the new rows.
--
-- Design notes:
--   * "Week" is a ROLLING 7-day window (now() - 7 days .. now()). Calendar
--     weeks would let a user front-load spend on Sunday then idle for six
--     days; the rolling window catches sustained heavy usage, which is what
--     "budget" means in practice.
--   * Threshold is parameterized. Default is 5,000,000 tokens/week per user
--     (≈ $1.74 at DeepSeek rates, ≈ $0.54 at Gemini rates — well above any
--     legitimate single user but low enough to catch runaway loops quickly).
--     Threshold is NOT a column on the alerts table because the firing
--     function records the actual threshold used at fire-time, so audits
--     see "alice fired at 5M" or "alice fired at 1M" without ambiguity.
--   * Dedupe is structural: PRIMARY KEY (user_id, week_start). Re-firing
--     the same week for the same user is a no-op (ON CONFLICT DO NOTHING).
--     This means the edge function is safe to call from cron, on-demand,
--     or from a manual button without any idempotency logic on its side.
--   * week_start is normalized to the floor of the rolling window
--     (date_trunc('day', now() - interval '7 days')). A natural day bucket
--     means the same firing produces the same week_start regardless of
--     clock-drift between firings within the same 24h, but changes on a
--     day boundary — which is correct (a user who fires Mon at 09:00
--     should be allowed to fire again Tue at 09:00 once the window has
--     actually rolled forward).
--   * RLS: ENABLE + service_role-only policy, mirrors coach_usage_log.
--     The view is SECURITY_INVOKER OFF (default) so it runs as the view
--     owner / service_role and is readable by the edge function.
--
-- Schema is purely additive: zero existing tables, columns, constraints,
-- policies, or stored procedures are touched. Re-running is safe —
-- everything is CREATE OR REPLACE / IF NOT EXISTS / DO-block guarded.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Alert log table
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.coach_budget_alerts (
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  user_id         uuid        NOT NULL,    -- FK auth.users
  week_start      date        NOT NULL,    -- floor(now() - interval '7 days')
  threshold_tokens bigint     NOT NULL,    -- the threshold used at fire-time
  total_tokens    bigint      NOT NULL,    -- actual usage in the rolling window
  estimated_cost_usd numeric(12,6) NOT NULL, -- actual spend in the window
  fired_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, week_start)
);

CREATE INDEX IF NOT EXISTS coach_budget_alerts_fired
  ON public.coach_budget_alerts (fired_at DESC);

CREATE INDEX IF NOT EXISTS coach_budget_alerts_user_fired
  ON public.coach_budget_alerts (user_id, fired_at DESC);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'coach_budget_alerts_user_id_fkey'
      AND conrelid = 'public.coach_budget_alerts'::regclass
  ) THEN
    ALTER TABLE public.coach_budget_alerts
      ADD CONSTRAINT coach_budget_alerts_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;

COMMENT ON TABLE  public.coach_budget_alerts IS
  'Idempotent per-user weekly budget alert log. One row per (user_id, week_start). Inserted by fire_weekly_budget_alerts() when a user crosses the threshold in a rolling 7-day window.';
COMMENT ON COLUMN public.coach_budget_alerts.week_start IS
  'Floor of the rolling 7-day window used for the alert. Day-bucketed so two firings within the same UTC day produce the same week_start; rolls forward once a day.';
COMMENT ON COLUMN public.coach_budget_alerts.threshold_tokens IS
  'The token threshold passed to fire_weekly_budget_alerts() at fire-time. Recorded so audits can distinguish "alice fired at 5M" from "alice fired at 1M" without ambiguity.';
COMMENT ON COLUMN public.coach_budget_alerts.total_tokens IS
  'Actual sum(total_tokens) for the user in the rolling window at fire-time.';
COMMENT ON COLUMN public.coach_budget_alerts.estimated_cost_usd IS
  'Actual sum(estimated_cost_usd) for the user in the rolling window at fire-time.';

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Candidates view (default threshold: 5M tokens / rolling 7 days)
-- ─────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.coach_budget_alert_candidates AS
SELECT
    user_id,
    sum(total_tokens)            AS total_tokens,
    sum(estimated_cost_usd)      AS estimated_cost_usd,
    count(*)                     AS turns,
    min(created_at)              AS window_start,
    max(created_at)              AS window_end,
    date_trunc('day', now() - interval '7 days')::date
                                 AS week_start,
    5000000::bigint              AS threshold_tokens
FROM public.coach_usage_log
WHERE created_at >= now() - interval '7 days'
GROUP BY user_id
HAVING sum(total_tokens) >= 5000000
ORDER BY sum(total_tokens) DESC;

COMMENT ON VIEW public.coach_budget_alert_candidates IS
  'Users currently over the default 5M tokens / rolling-7-day budget. One row per qualifying user. Threshold is hardcoded in the view definition; use fire_weekly_budget_alerts(threshold) for parameterized firing. Base data: coach_usage_log.';

-- ─────────────────────────────────────────────────────────────────────────
-- 3. Parameterized firing function
-- ─────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fire_weekly_budget_alerts(
    p_threshold_tokens bigint DEFAULT 5000000
)
RETURNS SETOF public.coach_budget_alerts
LANGUAGE plpgsql
AS $$
DECLARE
    v_week_start date := date_trunc('day', now() - interval '7 days')::date;
    v_inserted_count integer := 0;
BEGIN
    -- Insert one row per (user_id, week_start) where the rolling-7-day
    -- usage crosses the threshold. ON CONFLICT DO NOTHING is the
    -- structural dedupe — re-firing for the same user+week is a no-op.
    WITH candidates AS (
        SELECT
            user_id,
            sum(total_tokens)         AS total_tokens,
            sum(estimated_cost_usd)   AS estimated_cost_usd
        FROM public.coach_usage_log
        WHERE created_at >= now() - interval '7 days'
        GROUP BY user_id
        HAVING sum(total_tokens) >= p_threshold_tokens
    ),
    inserted AS (
        INSERT INTO public.coach_budget_alerts
            (user_id, week_start, threshold_tokens, total_tokens, estimated_cost_usd)
        SELECT
            c.user_id,
            v_week_start,
            p_threshold_tokens,
            c.total_tokens,
            c.estimated_cost_usd
        FROM candidates c
        ON CONFLICT (user_id, week_start) DO NOTHING
        RETURNING *
    )
    SELECT count(*) INTO v_inserted_count FROM inserted;

    -- Return ALL rows for this week — both newly-fired and pre-existing —
    -- so the caller sees the full set of users currently over budget.
    -- The caller can compare against last-known-fired to detect new
    -- alerts vs. sustained ones.
    RETURN QUERY
    SELECT *
    FROM public.coach_budget_alerts
    WHERE week_start = v_week_start
    ORDER BY total_tokens DESC;

    -- The v_inserted_count is computed but not returned directly; the
    -- caller can compare the RETURN QUERY size against a previous fetch
    -- to derive it. We log it so the edge function can echo it.
    RAISE LOG '[coach_budget_alerts] week_start=%, threshold=%, newly_inserted=%',
        v_week_start, p_threshold_tokens, v_inserted_count;
END;
$$;

COMMENT ON FUNCTION public.fire_weekly_budget_alerts(bigint) IS
  'Fires idempotent per-user budget alerts for the rolling 7-day window. Threshold parameter (default 5M tokens). Returns the full set of users currently over budget for this week (both newly-fired and pre-existing). Safe to call repeatedly: ON CONFLICT (user_id, week_start) DO NOTHING ensures the same user never appears twice in the same week.';

-- ─────────────────────────────────────────────────────────────────────────
-- 4. RLS: mirror coach_usage_log posture (service_role-only)
-- ─────────────────────────────────────────────────────────────────────────
ALTER TABLE public.coach_budget_alerts ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename  = 'coach_budget_alerts'
      AND policyname = 'coach_budget_alerts_service_role_all'
  ) THEN
    CREATE POLICY coach_budget_alerts_service_role_all
      ON public.coach_budget_alerts
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;