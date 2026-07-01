-- Migration: 20260702_coach_usage_log.sql
-- B-006: Coach cost analytics — track per-turn token usage persistently
--
-- Adds a coach_usage_log table for per-turn token cost visibility.
-- Each coach-chat invocation inserts one row after the turn completes.
-- Data enables:
--   - Per-user, per-day, per-week token usage dashboards
--   - Provider cost attribution (deepseek vs gemini)
--   - Token budget forecasting
--   - Anomaly detection (e.g. a turn that blew the budget)
--
-- Schema is purely additive: no existing tables or columns touched.
-- The table is unauthenticated read for the service role (coach-chat
-- edge function writes; analytics views can join on user_id).

-- ─────────────────────────────────────────────────────────────────────────────
-- Table
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.coach_usage_log (
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  user_id       uuid        NOT NULL,  --FK auth.users
  created_at    timestamptz NOT NULL DEFAULT now(),

  -- Provider + model that served this turn
  provider      text        NOT NULL,  -- 'deepseek' | 'gemini'
  model         text        NOT NULL,  -- e.g. 'deepseek-chat' | 'gemini-2.5-flash'

  -- Token breakdown (from LLM provider usage metadata)
  prompt_tokens    bigint NOT NULL DEFAULT 0,
  output_tokens    bigint NOT NULL DEFAULT 0,
  total_tokens     bigint NOT NULL DEFAULT 0,

  -- Estimated cost at standard public API rates (USD, approximate)
  -- DeepSeek V3 (deepseek-chat):  $0.27 / M input  | $1.10 / M output
  -- Gemini 2.5 Flash:             $0.10 / M input  | $0.40 / M output
  -- Rates are approximate; billing should use provider invoices.
  estimated_cost_usd numeric(8,6) NOT NULL DEFAULT 0,

  -- Turn metadata
  turn_count   smallint     NOT NULL DEFAULT 1,  -- number of decide() calls (1 = no replan; 2 = backstop triggered one replan)
  had_replan   boolean      NOT NULL DEFAULT false,
  latency_ms   integer      NOT NULL DEFAULT 0   -- wall-clock time for the LLM call(s) in ms
);

-- ─────────────────────────────────────────────────────────────────────────────
-- Indexes
-- ─────────────────────────────────────────────────────────────────────────────

-- Primary key
ALTER TABLE public.coach_usage_log ADD CONSTRAINT coach_usage_log_pkey
  PRIMARY KEY (id);

-- User + time series queries (dashboard, per-user cost over time)
CREATE INDEX IF NOT EXISTS coach_usage_log_user_created
  ON public.coach_usage_log (user_id, created_at DESC);

-- Cost aggregation by day (daily cost dashboard)
CREATE INDEX IF NOT EXISTS coach_usage_log_created_cost
  ON public.coach_usage_log (created_at DESC)
  INCLUDE (total_tokens, estimated_cost_usd);

-- ─────────────────────────────────────────────────────────────────────────────
-- Comments
-- ─────────────────────────────────────────────────────────────────────────────

COMMENT ON TABLE  public.coach_usage_log              IS 'Per-turn coach-chat token usage + cost log. One row per coach-chat invocation.';
COMMENT ON COLUMN public.coach_usage_log.user_id       IS 'FK to auth.users';
COMMENT ON COLUMN public.coach_usage_log.provider      IS 'LLM provider: deepseek | gemini';
COMMENT ON COLUMN public.coach_usage_log.model         IS 'Provider model name used this turn (e.g. deepseek-chat, gemini-2.5-flash)';
COMMENT ON COLUMN public.coach_usage_log.prompt_tokens  IS 'Input tokens this turn (prompt)';
COMMENT ON COLUMN public.coach_usage_log.output_tokens IS 'Output tokens this turn (completion)';
COMMENT ON COLUMN public.coach_usage_log.total_tokens  IS 'prompt_tokens + output_tokens';
COMMENT ON COLUMN public.coach_usage_log.estimated_cost_usd IS 'Approximate cost at public API rates; use provider invoices for billing';
COMMENT ON COLUMN public.coach_usage_log.turn_count    IS 'Number of decide() calls this turn (1 = no replan; 2+ = replan(s) occurred)';
COMMENT ON COLUMN public.coach_usage_log.had_replan    IS 'True if the safety backstop triggered a replan this turn';
COMMENT ON COLUMN public.coach_usage_log.latency_ms    IS 'Wall-clock ms for all LLM calls this turn';
