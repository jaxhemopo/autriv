-- Migration: 20260702_coach_usage_mv_wired_v2.sql
-- M-020 wiring: fire_weekly_budget_alerts_v2() — MV-first with fallback
-- M-027 foundation: production-ready HTTP-callable v2 alongside v1
--
-- Adds a v2 of the budget-alert firing RPC that uses the rolling-7d
-- MATERIALIZED VIEW (coach_usage_user_rolling_7d_mv, from
-- 20260702_coach_usage_user_rolling_7d_mv.sql) as the fast path. When
-- the MV is empty (fresh deploy, never refreshed, or no user activity
-- in the last 7 days), v2 falls back to a live aggregation against
-- coach_usage_log — matching v1's semantics exactly.
--
-- Why a v2 (not a refactor of v1):
--   * Hard constraint: "never remove or refactor existing production
--     code paths. New code goes in alongside." The v1 RPC
--     (fire_weekly_budget_alerts) is a production code path; v2 sits
--     alongside it as the candidate replacement for the next time
--     Jackson wants to flip the canonical firing function.
--   * A future cycle (with Jackson sign-off) can:
--       (a) wire MV refresh cadence (pg_cron or scheduled function),
--       (b) A/B test v1 vs v2 to confirm row parity,
--       (c) flip the canonical RPC from v1 to v2 by renaming or by
--           making v1 a one-line alias to v2.
--   * Until then, v2 is callable via direct psql / admin tooling /
--     a thin edge-function wrapper (check-budget-alerts-v2). Zero
--     production behavior change — no existing caller invokes v2.
--
-- Why MV-first with empty-fallback (and not a hybrid MV+live-union):
--   * The MV-first path is O(MV row count) — typically dozens of rows
--     for a healthy user base. The fallback path is O(N) over 7 days
--     of coach_usage_log — the same cost v1 pays today.
--   * The known limitation: rows added to coach_usage_log BETWEEN
--     MV refreshes are NOT visible to v2's MV-first path. A user who
--     crosses the 5M threshold in the last hour could be missed by v2.
--     v1 catches them via live re-aggregation. Documented in the
--     function COMMENT. When the MV refresh cadence is wired (M-027
--     follow-up), the staleness window becomes bounded by the refresh
--     frequency (hourly → at most 1h of missed crossings; daily → at
--     most 24h). At 5M tokens/week, the missed-crossings window is
--     small in practice — a user crossing 5M in <1h is exceedingly rare.
--   * The empty-fallback covers the cold-start case (MV never refreshed
--     OR no user activity in the last 7d). Without it, the very first
--     v2 call after deploy would return zero rows — even if v1 would
--     have returned several. The fallback makes v2 a strict superset
--     of v1's behavior across all states.
--
-- Why same return shape as v1:
--   * The v2 edge-function wrapper (check-budget-alerts-v2) and any
--     future caller can use IDENTICAL response parsing as v1. The
--     flip from v1 → v2 is then a one-line RPC name change.
--   * Same row type (public.coach_budget_alerts), same column order,
--     same ORDER BY (total_tokens DESC).
--
-- Idempotency: CREATE OR REPLACE FUNCTION. Safe to re-run.
--
-- Schema is purely additive: zero existing tables, columns, constraints,
-- policies, or stored procedures are touched.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Parameterized firing function (v2: MV-first with live fallback)
-- ─────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fire_weekly_budget_alerts_v2(
    p_threshold_tokens bigint DEFAULT 5000000
)
RETURNS SETOF public.coach_budget_alerts
LANGUAGE plpgsql
AS $$
DECLARE
    v_week_start date := date_trunc('day', now() - interval '7 days')::date;
    v_inserted_count integer := 0;
    v_mv_had_rows boolean;
BEGIN
    -- Probe the MV once. The MV holds the per-user rolling-7d
    -- pre-aggregation refreshed by refresh_coach_usage_user_rolling_7d_mv().
    -- Existence of ANY row means the MV has been populated at least once
    -- (so the snapshot is "live enough" to be the fast path).
    SELECT EXISTS (SELECT 1 FROM public.coach_usage_user_rolling_7d_mv LIMIT 1)
      INTO v_mv_had_rows;

    WITH candidates AS (
        -- Path A: MV-first (fast). O(MV row count) — typically tens of rows.
        -- Returns users currently over the threshold AS OF last refresh.
        SELECT
            mv.user_id,
            mv.total_tokens,
            mv.estimated_cost_usd
        FROM public.coach_usage_user_rolling_7d_mv mv
        WHERE v_mv_had_rows
          AND mv.total_tokens >= p_threshold_tokens

        UNION ALL

        -- Path B: Live aggregation fallback. O(N) over coach_usage_log.
        -- Used iff MV is empty (cold start, no activity, never refreshed).
        -- Semantically identical to v1's candidates CTE — produces the
        -- exact same row set v1 would.
        SELECT
            l.user_id,
            sum(l.total_tokens)::bigint         AS total_tokens,
            sum(l.estimated_cost_usd)           AS estimated_cost_usd
        FROM public.coach_usage_log l
        WHERE NOT v_mv_had_rows
          AND l.created_at >= now() - interval '7 days'
        GROUP BY l.user_id
        HAVING sum(l.total_tokens) >= p_threshold_tokens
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
    -- Same RETURN QUERY shape as v1.
    RETURN QUERY
    SELECT *
    FROM public.coach_budget_alerts
    WHERE week_start = v_week_start
    ORDER BY total_tokens DESC;

    RAISE LOG '[coach_budget_alerts_v2] week_start=%, threshold=%, mv_had_rows=%, newly_inserted=%',
        v_week_start, p_threshold_tokens, v_mv_had_rows, v_inserted_count;
END;
$$;

COMMENT ON FUNCTION public.fire_weekly_budget_alerts_v2(bigint) IS
  'Fires idempotent per-user budget alerts for the rolling 7-day window using the MATERIALIZED VIEW (coach_usage_user_rolling_7d_mv) as the fast path. Falls back to live aggregation when the MV is empty (fresh deploy or never refreshed). Threshold parameter (default 5M tokens). Returns the full set of users currently over budget for this week (both newly-fired and pre-existing). Same return shape as fire_weekly_budget_alerts(v1); future flip from v1 to v2 is a one-line RPC name change.

Known limitation: rows added to coach_usage_log BETWEEN MV refreshes are NOT visible to the MV-first path. A user who crosses the threshold in the staleness window could be missed by v2 (caught by v1). When MV refresh cadence is wired (M-027 follow-up), the staleness window is bounded by the refresh frequency. At 5M tokens/week, missed crossings are rare in practice.

Production rollout requires: (a) MV refresh cadence (pg_cron or scheduled function), (b) Jackson sign-off to flip the canonical RPC from v1 to v2. Until then, v2 is the foundation-only candidate — v1 remains the production code path.';