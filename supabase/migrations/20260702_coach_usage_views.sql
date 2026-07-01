-- 2026-07-02 — Daily aggregation views for coach_usage_log (B-013)
--
-- Adds three views on top of coach_usage_log so dashboards don't have to
-- re-aggregate raw rows on every page load. The base table already has
-- the right indexes (B-006 migrations), but raw aggregation over a growing
-- table still scans the time window. These views keep that work server-side.
--
-- ─────────────────────────────────────────────────────────────────────────
-- View 1: coach_usage_daily
--   Global daily rollup. One row per UTC day. The main dashboard query:
--     "how many turns, tokens, and dollars today vs yesterday?"
--
-- View 2: coach_usage_daily_by_provider
--   Daily cost split by provider+model. The cost-attribution query:
--     "what fraction of today's spend went to deepseek vs gemini?"
--   Also useful for catching a provider drift (e.g. all traffic moved to
--   fallback because primary was down).
--
-- View 3: coach_usage_daily_by_user
--   Daily per-user rollup. Foundation for B-014 (per-user budget alerts).
--   One row per (day, user_id). Backs the "who's burning the most?"
--   budget-watch query and the per-user token-budget threshold check.
--
-- ─────────────────────────────────────────────────────────────────────────
-- Why VIEW (not MATERIALIZED VIEW):
--   - Pure additive: zero new cron jobs, zero refresh logic, zero infra.
--   - coach_usage_log is append-mostly; PostgreSQL can aggregate quickly
--     because the (created_at DESC) index already covers the GROUP BY.
--   - If raw-row count crosses the threshold where re-aggregation hurts,
--     a future cycle (with Jackson's sign-off) can promote one or more
--     of these to MATERIALIZED VIEW + nightly pg_cron refresh.
--
-- Time zone: UTC day boundaries. Day values are date-typed so equality
-- comparisons against a dashboard's "today" (which is also UTC) are
-- unambiguous.
--
-- ─────────────────────────────────────────────────────────────────────────
-- Permissions: views by default run as the view owner (postgres /
-- service_role in Supabase) — i.e. SECURITY_INVOKER is OFF. The base
-- table's RLS allows service_role only, so these views are effectively
-- service_role-only too. That's the intended surface for now: dashboards
-- run via the service role. If user-facing dashboards ever want to read
-- a user's own row, add a `coach_usage_daily_by_user` policy that lets
-- `authenticated` SELECT where user_id = auth.uid().
--
-- Schema is purely additive. No existing tables, columns, constraints,
-- policies, or stored procedures are touched. Re-running is safe — every
-- view is CREATE OR REPLACE.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Global daily rollup
-- ─────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.coach_usage_daily AS
SELECT
    (created_at AT TIME ZONE 'UTC')::date                 AS day,
    count(*)                                              AS turns,
    count(DISTINCT user_id)                               AS unique_users,
    coalesce(sum(prompt_tokens), 0)::bigint               AS prompt_tokens,
    coalesce(sum(output_tokens), 0)::bigint               AS output_tokens,
    coalesce(sum(total_tokens),  0)::bigint               AS total_tokens,
    coalesce(sum(estimated_cost_usd), 0)::numeric(12,6)   AS estimated_cost_usd,
    avg(latency_ms)::numeric(10,2)                        AS avg_latency_ms,
    coalesce(sum(CASE WHEN had_replan THEN 1 ELSE 0 END), 0)::bigint
                                                           AS replan_turns
FROM public.coach_usage_log
GROUP BY 1
ORDER BY 1 DESC;

COMMENT ON VIEW public.coach_usage_daily IS
  'Per-UTC-day rollup of coach_usage_log. One row per day. Use for global dashboard (turns, tokens, cost, latency, replan count). Base table: coach_usage_log.';


-- ─────────────────────────────────────────────────────────────────────────
-- 2. Daily provider split (cost attribution)
-- ─────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.coach_usage_daily_by_provider AS
SELECT
    (created_at AT TIME ZONE 'UTC')::date                 AS day,
    provider,
    model,
    count(*)                                              AS turns,
    count(DISTINCT user_id)                               AS unique_users,
    coalesce(sum(prompt_tokens), 0)::bigint               AS prompt_tokens,
    coalesce(sum(output_tokens), 0)::bigint               AS output_tokens,
    coalesce(sum(total_tokens),  0)::bigint               AS total_tokens,
    coalesce(sum(estimated_cost_usd), 0)::numeric(12,6)   AS estimated_cost_usd,
    avg(latency_ms)::numeric(10,2)                        AS avg_latency_ms,
    coalesce(sum(CASE WHEN had_replan THEN 1 ELSE 0 END), 0)::bigint
                                                           AS replan_turns
FROM public.coach_usage_log
GROUP BY 1, 2, 3
ORDER BY 1 DESC, 2, 3;

COMMENT ON VIEW public.coach_usage_daily_by_provider IS
  'Per-UTC-day, per-provider, per-model rollup of coach_usage_log. Use for cost-attribution dashboard and provider-drift detection. Base table: coach_usage_log.';


-- ─────────────────────────────────────────────────────────────────────────
-- 3. Daily per-user rollup
-- ─────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.coach_usage_daily_by_user AS
SELECT
    (created_at AT TIME ZONE 'UTC')::date                 AS day,
    user_id,
    count(*)                                              AS turns,
    coalesce(sum(prompt_tokens), 0)::bigint               AS prompt_tokens,
    coalesce(sum(output_tokens), 0)::bigint               AS output_tokens,
    coalesce(sum(total_tokens),  0)::bigint               AS total_tokens,
    coalesce(sum(estimated_cost_usd), 0)::numeric(12,6)   AS estimated_cost_usd,
    coalesce(sum(CASE WHEN had_replan THEN 1 ELSE 0 END), 0)::bigint
                                                           AS replan_turns
FROM public.coach_usage_log
GROUP BY 1, 2
ORDER BY 1 DESC, 2;

COMMENT ON VIEW public.coach_usage_daily_by_user IS
  'Per-UTC-day, per-user rollup of coach_usage_log. Foundation for B-014 (per-user budget alerts) and "who is burning the most" queries. Base table: coach_usage_log.';