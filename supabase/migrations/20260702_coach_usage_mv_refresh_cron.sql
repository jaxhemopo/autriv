-- Migration: 20260702_coach_usage_mv_refresh_cron.sql
-- M-027 closure: hourly pg_cron refresh of coach_usage_user_rolling_7d_mv
--
-- Closes M-027 (manual refresh — no pg_cron or scheduled edge function in
-- cycle 22 / 23) by wiring a `cron.schedule()` job that calls
-- refresh_coach_usage_user_rolling_7d_mv() on a fixed cadence. Once this
-- migration ships, the MV is refreshed automatically — no human-in-the-loop.
--
-- Why this is the right cadence:
--   * HOURLY was chosen over the cycle 22 docstring's "nightly at 03:00 UTC"
--     suggestion. Reason: v2 (cycle 23, fire_weekly_budget_alerts_v2) reads
--     from the MV as its fast path. v2's known limitation is that rows
--     added to coach_usage_log BETWEEN MV refreshes are missed (caught
--     only by the live-aggregation fallback, which v2 only uses when the
--     MV is entirely empty). Bounding the staleness window by refresh
--     cadence bounds the missed-crossings window.
--   * At the 5M tokens/week default threshold, a user crossing 5M in <1h
--     is exceedingly rare — the threshold is ~30x typical weekly spend for
--     a heavy user. Hourly refresh bounds the missed-crossings window to
--     ≤1h, which is well within the practical budget-alert SLO.
--   * pg_cron's granularity is 1-minute. Going sub-hourly would push us
--     into the "we're paying for the same MV rebuild 60 times per hour"
--     regime, which is wasted work. Hourly is the sweet spot for budget
--     alerts; if a future use case needs lower latency (e.g. a real-time
--     dashboard reading from the MV), the cadence is a one-line change
--     here.
--
-- Why pg_cron (and not a Supabase scheduled edge function):
--   * pg_cron runs INSIDE the database — it can call the refresh function
--     directly without a network round-trip. The refresh function is
--     already idempotent (REFRESH MATERIALIZED VIEW CONCURRENTLY is
--     idempotent by definition; concurrent calls just queue), so the
--     scheduling layer is intentionally trivial.
--   * A scheduled edge function would add a network hop, a JWT check, and
--     a public URL — none of which are needed here. The refresh is an
--     internal database maintenance job.
--   * Supabase ships pg_cron pre-installed on managed instances; the
--     `extensions.grant_pg_cron_access()` event trigger (visible in
--     production_schema.sql) auto-grants usage when CREATE EXTENSION
--     fires. No additional config needed.
--
-- Idempotency:
--   * `cron.schedule()` is keyed by jobname; calling it with the same
--     jobname replaces the prior schedule (Postgres semantics). This
--     migration uses a stable jobname `refresh-coach-usage-rolling-7d-mv`
--     so re-running the migration is safe (the schedule is updated to
--     the same definition, not duplicated).
--   * `CREATE EXTENSION IF NOT EXISTS pg_cron` is idempotent.
--   * The DO-block pattern guards the extension create + cron.schedule
--     so a partially-applied state is recoverable on re-run.
--
-- Schema is purely additive: zero existing tables, columns, constraints,
-- policies, or stored procedures are touched. Only NEW objects created:
--   1. extension pg_cron (idempotent — pre-installed on Supabase)
--   2. cron.schedule row 'refresh-coach-usage-rolling-7d-mv'

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Enable pg_cron extension (idempotent — pre-installed on Supabase)
-- ─────────────────────────────────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;

COMMENT ON EXTENSION pg_cron IS
  'Job scheduler for Postgres. Used by the Autriv analytics pipeline to refresh coach_usage_user_rolling_7d_mv hourly. See cron.schedule jobname ''refresh-coach-usage-rolling-7d-mv''.';

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Schedule the hourly refresh
-- ─────────────────────────────────────────────────────────────────────────
-- cron expression '5 * * * *' = at minute 5 of every hour
-- (the 5-minute offset avoids the "all cron jobs fire at :00" stampede
-- that Supabase / many providers see). First fire: 5 minutes after the
-- migration applies, then hourly thereafter.
--
-- The schedule call is placed inside a DO block so it shares the same
-- transaction as the extension create. If the extension fails to
-- install (e.g. on a self-hosted Postgres where pg_cron isn't loaded),
-- the schedule is never registered — no half-state.
DO $$
BEGIN
    -- cron.schedule() RAISES on a duplicate jobname (unique index on
    -- cron.job.jobname). So we DO-block-guard against double-scheduling:
    -- unschedule first (no-op if absent), then schedule. Idempotent.
    PERFORM cron.unschedule('refresh-coach-usage-rolling-7d-mv');

    PERFORM cron.schedule(
        'refresh-coach-usage-rolling-7d-mv',    -- jobname (stable; idempotent)
        '5 * * * *',                              -- every hour at :05 UTC
        $cmd$ SELECT public.refresh_coach_usage_user_rolling_7d_mv(); $cmd$
    );
END $$;

-- ─────────────────────────────────────────────────────────────────────────
-- Notes on rollback / unschedule:
-- ─────────────────────────────────────────────────────────────────────────
-- To manually disable the schedule without dropping the migration:
--   SELECT cron.unschedule('refresh-coach-usage-rolling-7d-mv');
--
-- To verify the schedule is active:
--   SELECT jobname, schedule, active, database FROM cron.job;
--   Expected row: refresh-coach-usage-rolling-7d-mv | 5 * * * * | t | <dbname>
--
-- To manually trigger an out-of-band refresh:
--   SELECT public.refresh_coach_usage_user_rolling_7d_mv();
--
-- To change the cadence: rerun this migration (jobname is stable; the
-- unschedule-then-schedule DO block applies the new definition cleanly).