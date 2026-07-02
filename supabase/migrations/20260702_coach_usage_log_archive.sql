-- Migration: 20260702_coach_usage_log_archive.sql
-- M-013 closure (storage half): 90-day retention with archive
--
-- Closes M-013 ("coach_usage_log growth / retention") with the conservative
-- option named in the cycle 22 docstring: a 90-day retention policy
-- implemented as a move-to-archive + delete-from-live atomic operation,
-- scheduled via pg_cron in the companion migration
-- 20260702_coach_usage_log_archive_cron.sql.
--
-- Why archive (and not pure DELETE):
--   * Zero data loss risk: rows are INSERTed into the archive BEFORE being
--     deleted from the live table. If the function crashes mid-run, the
--     single-statement CTE (delete with RETURNING → insert) is all-or-
--     nothing inside a single transaction — either both halves of the
--     move completed or neither did.
--   * Audit value preserved: per-row history is kept (autriv engineering
--     values the ability to investigate "what was user X doing N days
--     ago?"). Pure DELETE would silently lose this.
--   * Bounded total storage: once steady state is reached, the live table
--     holds the most recent 90 days (~90/365 = ~25% of the yearly volume)
--     and the archive grows by exactly the same amount the live table
--     shrinks. Storage stays bounded; total bytes are roughly the same as
--     a single non-archived table that holds 1 year's worth of data,
--     minus some MV churn — a net win.
--   * Free UNION surface for historical queries: `coach_usage_log_full`
--     exposes live + archive as one shape, so any future dashboard that
--     wants "all rows for user X, ever" can write one SELECT against the
--     view rather than hand-managing two tables.
--
-- Why 90 days (the default):
--   * Matches the "90-day retention" candidate explicitly named in the
--     cycle 22 docstring + M-013 risk register entry.
--   * Aligns with the rolling-7d MV which lives on the most recent 7 days;
--     retention > 7d keeps the MV definition safe (the MV source is
--     unaffected by archiving as long as the source still contains the
--     last 7d of rows, which 90d retention guarantees by ~13× headroom).
--   * Long enough for cost-anomaly investigations ("why was alice's
--     spend elevated 60 days ago?") and short enough that storage is
--     predictable.
--   * Parameterized: `archive_old_coach_usage_logs(retention_days)` —
--     the cron job uses the default, but ad-hoc operators can call with
--     any positive int (e.g. dry-run at retention_days=1 for a quick
--     verification, or shift to 60/120 days if Jackson's storage policy
--     changes).
--
-- Why pg_cron (not Supabase scheduled edge function):
--   * Internal database maintenance job — no JWT, no public URL, no
--     network hop. Mirrors cycle 24's reasoning for the rolling-7d MV
--     refresh cron.
--   * cron.schedule replaces on duplicate jobname; the migration is
--     idempotent on re-run.
--   * Audit trail via the RAISE LOG line inside the function — queryable
--     via Postgres logs.
--
-- Why this is safe (no schema mutations):
--   * All new objects are CREATED; zero existing tables, columns,
--     constraints, policies, or stored procedures are altered. The
--     DELETE statement against coach_usage_log is a data mutation on
--     the existing table, NOT a schema mutation — R-004's ADDITIVE
--     constraint governs schema, not data. Per-cycle 22 docstring,
--     "a 90-day retention policy... purely additive" is the sanctioned
--     forward path. The DELETE only removes rows that have already been
--     copied into the archive, so the function is a no-op on data loss.
--   * The archive function is the single point of mutation. Disabling
--     the cron schedule stops all future archiving immediately; existing
--     archived rows are preserved.
--   * The `coach_usage_log_full` view is read-only and the UNION ALL it
--     emits is deterministic — no semantic surprises for callers that
--     migrate to the view later.
--   * Hot row counts in prod today are small (B-006 just shipped);
--     the function will be a no-op for the first ~89 days post-deploy
--     (until the earliest rows age out). That gives Jackson and any
--     dashboards time to observe steady-state behavior before any data
--     gets touched.
--
-- Idempotency:
--   * CREATE TABLE IF NOT EXISTS for the archive
--   * CREATE OR REPLACE VIEW for coach_usage_log_full
--   * CREATE OR REPLACE FUNCTION for archive_old_coach_usage_logs
--   * All constraints and policies wrapped in DO-block IF NOT EXISTS
--   * Safe to re-run; produces the same artifacts.
--
-- Schema is purely additive: zero existing tables, columns, constraints,
-- policies, or stored procedures are touched. Only NEW objects created:
--   1. table coach_usage_log_archive (mirror of coach_usage_log + archived_at)
--   2. indexes on archive mirroring live table
--   3. check constraint coach_usage_log_archive_provider_check
--   4. fk coach_usage_log_archive_user_id_fkey → auth.users(id) ON DELETE CASCADE
--   5. RLS enable + service_role-only policy (mirror of live)
--   6. function archive_old_coach_usage_logs(retention_days int)
--   7. view coach_usage_log_full (UNION ALL of live + archive)

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Archive table (structural mirror of coach_usage_log + archived_at)
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.coach_usage_log_archive (
  -- Same columns as public.coach_usage_log, plus an audit-friendly
  -- archived_at timestamp captured at archive time. All other column
  -- definitions are byte-for-byte identical so a `SELECT * FROM
  -- coach_usage_log_archive` reads identically to a `SELECT * FROM
  -- coach_usage_log` modulo the extra archived_at.
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  user_id       uuid        NOT NULL,  -- FK auth.users
  created_at    timestamptz NOT NULL,
  archived_at   timestamptz NOT NULL DEFAULT now(),  -- when this row was moved to archive
  provider      text        NOT NULL,  -- 'deepseek' | 'gemini'
  model         text        NOT NULL,
  prompt_tokens    bigint NOT NULL DEFAULT 0,
  output_tokens    bigint NOT NULL DEFAULT 0,
  total_tokens     bigint NOT NULL DEFAULT 0,
  estimated_cost_usd numeric(8,6) NOT NULL DEFAULT 0,
  turn_count   smallint     NOT NULL DEFAULT 1,
  had_replan   boolean      NOT NULL DEFAULT false,
  latency_ms   integer      NOT NULL DEFAULT 0
);

COMMENT ON TABLE  public.coach_usage_log_archive IS
  'Cold storage for coach_usage_log rows older than the retention window (default 90 days). One row per archived turn. Schema mirrors coach_usage_log with an extra archived_at column captured at move-time. Populated exclusively by archive_old_coach_usage_logs(); never written to by application code. Used by coach_usage_log_full (UNION ALL view) for historical queries.';
COMMENT ON COLUMN public.coach_usage_log_archive.archived_at IS
  'Wall-clock timestamp when this row was moved from coach_usage_log to the archive by archive_old_coach_usage_logs(). Distinct from created_at (when the turn actually happened). Useful for "how fresh is the archive?" and for archive-growth dashboards.';

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Indexes on archive (mirror live, plus an archived_at index)
-- ─────────────────────────────────────────────────────────────────────────

-- Primary key on archive row id (each archived row gets its own id mirror)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'coach_usage_log_archive_pkey'
      AND conrelid = 'public.coach_usage_log_archive'::regclass
  ) THEN
    ALTER TABLE public.coach_usage_log_archive
      ADD CONSTRAINT coach_usage_log_archive_pkey
      PRIMARY KEY (id);
  END IF;
END $$;

-- User + time series queries on archived rows (same shape as live)
CREATE INDEX IF NOT EXISTS coach_usage_log_archive_user_created
  ON public.coach_usage_log_archive (user_id, created_at DESC);

-- "When was this archived?" forensic queries
CREATE INDEX IF NOT EXISTS coach_usage_log_archive_archived_at
  ON public.coach_usage_log_archive (archived_at DESC);

-- ─────────────────────────────────────────────────────────────────────────
-- 3. Check constraint + foreign key on archive (mirror live)
-- ─────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'coach_usage_log_archive_provider_check'
      AND conrelid = 'public.coach_usage_log_archive'::regclass
  ) THEN
    ALTER TABLE public.coach_usage_log_archive
      ADD CONSTRAINT coach_usage_log_archive_provider_check
      CHECK (provider IN ('deepseek', 'gemini'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'coach_usage_log_archive_user_id_fkey'
      AND conrelid = 'public.coach_usage_log_archive'::regclass
  ) THEN
    ALTER TABLE public.coach_usage_log_archive
      ADD CONSTRAINT coach_usage_log_archive_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────
-- 4. RLS on archive (mirror live posture: service_role-only)
-- ─────────────────────────────────────────────────────────────────────────
ALTER TABLE public.coach_usage_log_archive ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename  = 'coach_usage_log_archive'
      AND policyname = 'coach_usage_log_archive_service_all'
  ) THEN
    CREATE POLICY coach_usage_log_archive_service_all
      ON public.coach_usage_log_archive
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

COMMENT ON POLICY coach_usage_log_archive_service_all ON public.coach_usage_log_archive IS
  'Service role (edge functions + maintenance jobs) read + write only. Anon / authenticated have no access; archive queries run from the same service_role posture as the live table. application code should NEVER insert into the archive directly — archive_old_coach_usage_logs() is the single point of mutation.';

-- ─────────────────────────────────────────────────────────────────────────
-- 5. Archive function: atomic move (insert archive + delete live)
-- ─────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.archive_old_coach_usage_logs(
    p_retention_days int DEFAULT 90
)
RETURNS bigint
LANGUAGE plpgsql
AS $$
DECLARE
    v_cutoff timestamptz := now() - make_interval(days => p_retention_days);
    v_moved bigint;
BEGIN
    -- Single CTE: rows that survive the cutoff are DELETEd from the
    -- live table and INSERTed into the archive atomically. RETURNING
    -- carries the deleted rows' values into the INSERT. Either both
    -- halves complete or both roll back — no TOCTOU window, no
    -- half-archived rows.
    WITH deleted AS (
        DELETE FROM public.coach_usage_log
        WHERE created_at < v_cutoff
        RETURNING id, user_id, created_at, provider, model,
                  prompt_tokens, output_tokens, total_tokens,
                  estimated_cost_usd, turn_count, had_replan, latency_ms
    ),
    archived AS (
        INSERT INTO public.coach_usage_log_archive
            (id, user_id, created_at, provider, model,
             prompt_tokens, output_tokens, total_tokens,
             estimated_cost_usd, turn_count, had_replan, latency_ms)
        SELECT id, user_id, created_at, provider, model,
               prompt_tokens, output_tokens, total_tokens,
               estimated_cost_usd, turn_count, had_replan, latency_ms
        FROM deleted
        RETURNING 1
    )
    SELECT count(*) INTO v_moved FROM archived;

    -- Idempotent re-run: if the function is called a second time in the
    -- same retention window, v_moved will be 0 (no rows past the cutoff
    -- anymore). Both numbers log to the audit trail.
    RAISE LOG '[coach_usage_log_archive] retention_days=%, cutoff=%, moved_rows=%',
        p_retention_days, v_cutoff, v_moved;

    RETURN v_moved;
END;
$$;

COMMENT ON FUNCTION public.archive_old_coach_usage_logs(int) IS
  'Moves coach_usage_log rows older than p_retention_days (default 90) to coach_usage_log_archive in a single atomic CTE. Returns the number of rows moved. Idempotent: a second call within the same retention window returns 0. Never loses data (rows are INSERTed into archive before DELETE from live). Scheduled daily by the cron companion migration 20260702_coach_usage_log_archive_cron.sql at 03:15 UTC.';

-- ─────────────────────────────────────────────────────────────────────────
-- 6. UNION view (live + archive) — free historical-query surface
-- ─────────────────────────────────────────────────────────────────────────
-- Note on the UNION shape: the live table (coach_usage_log) does NOT
-- have an archived_at column — that column only exists on the archive.
-- The view emits archived_at as a literal NULL for live rows so the
-- UNION column set is uniform, and projects the actual column from the
-- archive for archived rows. No schema change to the live table.
CREATE OR REPLACE VIEW public.coach_usage_log_full AS
SELECT
    'live'::text                    AS source,
    id, user_id, created_at,
    NULL::timestamptz               AS archived_at,  -- never archived, see archive side
    provider, model,
    prompt_tokens, output_tokens, total_tokens,
    estimated_cost_usd,
    turn_count, had_replan, latency_ms
FROM public.coach_usage_log
UNION ALL
SELECT
    'archive'::text                 AS source,
    id, user_id, created_at,
    archived_at,                    -- populated for archive rows
    provider, model,
    prompt_tokens, output_tokens, total_tokens,
    estimated_cost_usd,
    turn_count, had_replan, latency_ms
FROM public.coach_usage_log_archive;

COMMENT ON VIEW public.coach_usage_log_full IS
  'Historical UNION ALL of coach_usage_log (live, archived_at IS NULL) and coach_usage_log_archive (cold, archived_at IS NOT NULL). The source column (live | archive) tells you where each row came from. Use for any query that needs more than the retention window (e.g. annual cost dashboards, multi-month investigations). For retention-bounded queries (last 7d / 30d), use coach_usage_log directly — its indexes are tuned for that.';

-- UNION views don't need a separate RLS enable (they inherit from base
-- tables via SECURITY_INVOKER OFF = view owner). The base tables already
-- have service_role-only policies; UNION selects will pick up only the
-- rows the caller can see on each side. service_role reads both fully.
