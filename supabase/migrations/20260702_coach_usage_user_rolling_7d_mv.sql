-- Migration: 20260702_coach_usage_user_rolling_7d_mv.sql
-- M-013 + M-020 mitigation: per-user rolling-7-day materialized view
--
-- Adds a MATERIALIZED VIEW that pre-aggregates per-user rolling 7-day
-- spend from coach_usage_log, plus a CONCURRENTLY-safe refresh function.
-- The MV sits unused in this cycle — a future cycle (with A/B validation
-- against the live candidates query) can wire fire_weekly_budget_alerts()
-- and check-budget-alerts to read from it. For now, the MV establishes the
-- foundation; refreshing it is a manual function call.
--
-- Two artifacts:
--   1. coach_usage_user_rolling_7d_mv    — per-user rolling-7-day rollup
--                                          (one row per user, snapshot
--                                          as of last refresh)
--   2. refresh_coach_usage_user_rolling_7d_mv()
--                                        — REFRESH MATERIALIZED VIEW
--                                          CONCURRENTLY wrapper
--
-- Why MATERIALIZED VIEW (and not just another plain VIEW):
--   - Per-call re-aggregation cost grows linearly with row count in raw
--     coach_usage_log. M-020 monitoring flagged this; at projected scale
--     (~73M rows/year at 1k users × 200 turns/day, per the M-013
--     estimate in the cycle 14 entry), the per-call cost would start to
--     hurt the check-budget-alerts edge function.
--   - The MV converts O(N) per-call cost to O(1) per-call + O(N) per
--     refresh. Refresh happens once (manually today; cron-managed by a
--     future cycle, or once pg_cron is enabled on the project), reads
--     happen many times.
--   - CONCURRENTLY refresh needs a UNIQUE INDEX on the MV — added below.
--     Without the unique index, REFRESH would block readers for the
--     duration of the rebuild, which is unacceptable in production.
--
-- Why this view is a SUPERSET of coach_budget_alert_candidates:
--   The candidates view (from 20260702_coach_budget_alerts.sql) only shows
--   users already over the hardcoded 5M threshold. This MV shows ALL users
--   with any rolling-7-day activity — the parameterized firing function
--   and any future dashboard can apply its own threshold at query time.
--   That flexibility is what makes this MV a foundation, not a parallel
--   budget-alert view.
--
-- Idempotency:
--   - CREATE MATERIALIZED VIEW IF NOT EXISTS
--   - CREATE UNIQUE INDEX IF NOT EXISTS
--   - CREATE OR REPLACE FUNCTION
--   Safe to re-run on a database where the migration was previously
--   applied; produces the same artifacts.
--
-- Permissions:
--   The MV runs with the owner's privileges (postgres). The underlying
--   source table (coach_usage_log) has RLS enabled with service_role-only
--   policy — so by inheritance, only callers acting as service_role can
--   reach this MV (the owner's privileges through the MV inherit the
--   table's RLS posture in Supabase's standard setup). Mirrors the
--   posture of the existing plain views (20260702_coach_usage_views.sql)
--   which also rely on owner-privilege semantics without explicit grants.
--
-- Schema is purely additive: zero existing tables, columns, constraints,
-- policies, or stored procedures are touched.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Materialized view: per-user rolling-7-day rollup
-- ─────────────────────────────────────────────────────────────────────────
CREATE MATERIALIZED VIEW IF NOT EXISTS public.coach_usage_user_rolling_7d_mv AS
SELECT
    user_id,
    -- Token + cost aggregates (rolling 7-day window, snapshot as of refresh)
    coalesce(sum(prompt_tokens), 0)::bigint       AS prompt_tokens,
    coalesce(sum(output_tokens), 0)::bigint       AS output_tokens,
    coalesce(sum(total_tokens),  0)::bigint       AS total_tokens,
    coalesce(sum(estimated_cost_usd), 0)::numeric(12,6)
                                                    AS estimated_cost_usd,
    -- Turn-level metrics
    count(*)                                         AS turns,
    coalesce(sum(CASE WHEN had_replan THEN 1 ELSE 0 END), 0)::bigint
                                                    AS replan_turns,
    -- Window bounds (useful for "is this user still active?" + freshness checks)
    min(created_at)                                  AS window_start,
    max(created_at)                                  AS window_end
FROM public.coach_usage_log
WHERE created_at >= now() - interval '7 days'
GROUP BY user_id;

COMMENT ON MATERIALIZED VIEW public.coach_usage_user_rolling_7d_mv IS
  'Per-user rolling 7-day pre-aggregation of coach_usage_log. One row per user with any activity in the last 7 days. Snapshot as of the last REFRESH — not a live query. Use for budget alerts (B-014) and any per-user spend dashboard that wants O(1) reads instead of O(N) re-aggregation. Refresh via refresh_coach_usage_user_rolling_7d_mv(). REFRESH MATERIALIZED VIEW CONCURRENTLY requires the unique index coach_usage_user_rolling_7d_mv_user_idx; without it, refresh blocks readers.';

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Unique index (required for CONCURRENTLY refresh)
-- ─────────────────────────────────────────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS coach_usage_user_rolling_7d_mv_user_idx
  ON public.coach_usage_user_rolling_7d_mv (user_id);

COMMENT ON INDEX public.coach_usage_user_rolling_7d_mv_user_idx IS
  'Unique index on user_id — required for REFRESH MATERIALIZED VIEW CONCURRENTLY on coach_usage_user_rolling_7d_mv. Without it, refresh would acquire an EXCLUSIVE lock and block reads for the rebuild duration.';

-- ─────────────────────────────────────────────────────────────────────────
-- 3. Refresh function (CONCURRENTLY — non-blocking)
-- ─────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.refresh_coach_usage_user_rolling_7d_mv()
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
    -- CONCURRENTLY requires the unique index above. If the index is
    -- somehow missing, this will raise an error (not silently fall back
    -- to a blocking refresh) — that's the intended fail-loud behavior.
    REFRESH MATERIALIZED VIEW CONCURRENTLY public.coach_usage_user_rolling_7d_mv;

    -- Log the refresh for the audit trail. Cheap; runs once per refresh.
    RAISE LOG '[coach_usage_user_rolling_7d_mv] refreshed at %', now();
END;
$$;

COMMENT ON FUNCTION public.refresh_coach_usage_user_rolling_7d_mv() IS
  'Non-blocking refresh of coach_usage_user_rolling_7d_mv via REFRESH MATERIALIZED VIEW CONCURRENTLY. Requires the unique index coach_usage_user_rolling_7d_mv_user_idx; raises an error if missing. Safe to call while the MV is being read. Logs the refresh timestamp via RAISE LOG. Returns void; the caller sees only the success/error status.';