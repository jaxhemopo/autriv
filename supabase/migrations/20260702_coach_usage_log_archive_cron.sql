-- Migration: 20260702_coach_usage_log_archive_cron.sql
-- M-013 closure (companion): daily pg_cron archive sweep
--
-- Wires a pg_cron schedule that calls
-- public.archive_old_coach_usage_logs(retention_days := 90) once a day.
-- Companion to 20260702_coach_usage_log_archive.sql (which ships the
-- archive table + atomic move function).
--
-- Cadence choice: daily at 03:15 UTC.
--   * DAILY (not hourly): archiving an entire batch every hour would
--     cost 24× the write overhead for zero UX benefit — once a row is
--     90d old, deleting it 5 minutes or 23 hours later changes nothing
--     for any user-facing query. Daily is the natural frequency for a
--     maintenance job that moves rows in bulk.
--   * 03:15 UTC offset: spread 15 minutes past the cycle 24 hourly job
--     (which fires at :05 of every hour) so both cron jobs never
--     collide on the same minute. Also avoids the universal :00 stampede
--     that many providers schedule on. 03:15 UTC is a typical off-peak
--     window for global users — minimal concurrent load on the table.
--   * First fire: ~03:15 UTC the day after this migration applies.
--     The first ~89 daily fires will be no-ops (no rows older than 90
--     days yet), so the cron schedule has zero user-facing impact
--     until day 91 post-deploy. After that, the schedule becomes
--     active in steady state: ~1 day's worth of rows moves daily.
--
-- Jobname: 'archive-old-coach-usage-logs'
--   Stable; cron.schedule on a duplicate replaces the prior schedule
--   (Postgres semantics). Re-running this migration safely updates the
--   schedule to the same definition, never raising a duplicate-key
--   error — same pattern as cycle 24.
--
-- Why pg_cron (and not a Supabase scheduled edge function):
--   * The archive function lives in postgres; calling it via pg_cron
--     runs IN the database with no network hop — mirrors the cycle 24
--     rationale for the rolling-7d MV refresh cron.
--   * The function is idempotent (a second call in the same window
--     moves 0 rows) so the scheduling layer is intentionally trivial.
--   * pg_cron is pre-installed on Supabase managed Postgres with the
--     same extensions.grant_pg_cron_access() event trigger that
--     cycle 24 relies on. No additional config needed.
--
-- Idempotency:
--   * cron.unschedule guard inside DO block handles re-run safely.
--   * CREATE EXTENSION IF NOT EXISTS pg_cron is idempotent.
--   * The DO-block pattern keeps the extension + schedule as one
--     transaction — if the extension fails to install (e.g. on a
--     self-hosted Postgres), the schedule is never registered.
--
-- Rollback:
--   SELECT cron.unschedule('archive-old-coach-usage-logs');
-- Stops future archives; existing archived rows are preserved.
--
-- To verify the schedule is active:
--   SELECT jobname, schedule, active, database FROM cron.job;
--   Expected row: archive-old-coach-usage-logs | 15 3 * * * | t | <dbname>
--
-- To manually trigger an out-of-band archive sweep (e.g. before a
-- migration that touches coach_usage_log): 
--   SELECT public.archive_old_coach_usage_logs(90);
--
-- Schema is purely additive: zero existing tables, columns, constraints,
-- policies, or stored procedures are touched. Only NEW objects created:
--   1. extensions.pg_cron (idempotent — pre-installed on Supabase)
--   2. one cron.schedule row with jobname 'archive-old-coach-usage-logs'

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Enable pg_cron extension (idempotent — pre-installed on Supabase)
-- ─────────────────────────────────────────────────────────────────────────
-- pg_cron was first enabled by 20260702_coach_usage_mv_refresh_cron.sql
-- (cycle 24). The CREATE EXTENSION IF NOT EXISTS pattern is benign
-- on re-run; this line is included so this migration is independently
-- applicable on a fresh database that hasn't yet run cycle 24's
-- migration.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Schedule the daily archive sweep
-- ─────────────────────────────────────────────────────────────────────────
-- cron expression '15 3 * * *' = at 03:15 UTC every day.
-- The DO-block pattern (unschedule → schedule) is identical to
-- cycle 24 and makes the migration idempotent on re-run.
DO $$
BEGIN
    PERFORM cron.unschedule('archive-old-coach-usage-logs');

    PERFORM cron.schedule(
        'archive-old-coach-usage-logs',        -- jobname (stable; idempotent)
        '15 3 * * *',                           -- daily at 03:15 UTC
        $cmd$ SELECT public.archive_old_coach_usage_logs(90); $cmd$
    );
END $$;
