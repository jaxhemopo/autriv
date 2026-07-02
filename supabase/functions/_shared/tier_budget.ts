// Pure helpers for the per-tier budget decisions in `coach-chat` (design
// doc §9.2–9.3, Titan ticket T6).
//
// The actual budget enforcement wiring (read usage row, decide, write
// back the increment) lives in `coach-chat/index.ts` which is a reserved
// file (per hard constraint #4). This module is the unit-testable surface
// — the decision function and the accumulator/reset math — that the
// wiring will compose.
//
// Design rules (design §9.3 — the degradation ladder):
//   1. Under budget          → 'ok'         (normal model + full packet)
//   2. Daily turns hit       → 'daily_capped' (templated reply + upsell;
//                                       DB reads for cards/memory/list still
//                                       work because they're separate paths)
//   3. Monthly cost cap hit  → 'degrade'    (route to Flash-Lite with a
//                                       trimmed packet — tiers 0–2 only;
//                                       the coach stays USEFUL, not dead)
//   4. Provider outage       → out of scope here (existing fallback chain
//                                       in coach-chat handles it)
//
// THIS FILE MUST HAVE ZERO EXTERNAL IMPORTS.
// No `https://...`, no npm, no `@supabase/supabase-js`. Mirrors
// `_shared/exercise_state.ts` / `_shared/context_date_math.ts` /
// `_shared/cost.ts` pattern.

// =============================================================================
// Constants — design §9.2 ceilings (single source of truth; exported so
// the prompt_budget / regression suite and any caller can share the same
// numbers).
// =============================================================================

/** Default daily-turn ceiling used when a tier config row is missing. */
export const DEFAULT_DAILY_TURNS = 10;

/** Default monthly-cost cap in USD used when a tier config row is missing. */
export const DEFAULT_MONTHLY_COST_CAP_USD = 0.5;

/** Default model for "ok" + "daily_capped" paths (design §9.2 table). */
export const DEFAULT_MODEL = "deepseek";

/** Model used when degraded (design §9.3 step 3 — Flash-Lite is cheap and
 *  trims the packet to tiers 0–2 so we still ship a useful coach). */
export const DEGRADED_MODEL = "gemini-2.5-flash-lite";

/** Free-tier example ceiling (design §9.2). */
export const FREE_DAILY_TURNS = 10;
export const FREE_MONTHLY_COST_CAP_USD = 0.5;

/** Premium-tier example ceiling (design §9.2). */
export const PREMIUM_DAILY_TURNS = 60;
export const PREMIUM_MONTHLY_COST_CAP_USD = 5.0;

/** The decision the wiring should make for an incoming turn. */
export type BudgetAction = "ok" | "daily_capped" | "degrade";

// =============================================================================
// Types
// =============================================================================

/**
 * A row from the `coach_tier_config` table (design §9.2). Tunable without
 * a redeploy, so the model string and the ceilings can move independently
 * of this module. All fields except `tier` are forgiving — missing/garbage
 * fields fall back to defaults so a half-populated config row can never
 * brick the gate (a free user with a malformed row should not lose access).
 */
export interface CoachTierConfig {
  /** tier name, e.g. "free" | "premium" (free-form — used for telemetry). */
  tier: string;
  /** max coach-chat turns allowed per UTC calendar day. */
  daily_turns: number;
  /** max USD spend allowed per calendar month (numeric(8,4) at the DB). */
  monthly_cost_cap_usd: number;
  /** model id used on the "ok" path (design §9.2: deepseek for both). */
  model: string;
}

/**
 * A row from the `usage_limits` table after the additive migration lands
 * (design §9.2). Today the row may not have these columns — callers must
 * null-check / default. Pure functions here tolerate every field being
 * missing and synthesize a safe empty row, so the gate never makes a
 * decision on garbage data.
 */
export interface UsageLimitsRow {
  /** Today's coach-chat turn count. Reset to 0 when the UTC day rolls. */
  coach_turns_today?: number | null;
  /** This month's accumulated cost (USD, numeric(8,4)). Reset when the
   *  month rolls. */
  coach_cost_month_usd?: number | null;
  /** YYYY-MM-DD of the last day-reset. Null on a fresh row. */
  last_reset_date?: string | null;
  /** YYYY-MM-DD anchor for the current monthly accumulator. Null on a
   *  fresh row; updated to `today` when the calendar month rolls. */
  month_anchor?: string | null;
}

/**
 * Result of a budget decision. Includes a `warning` flag the wiring can
 * log so a config-row miss / garbage row surfaces in the regression
 * harness without failing the turn.
 */
export interface BudgetDecision {
  action: BudgetAction;
  /** Model the wiring should use on this turn. "ok"/"daily_capped" use
   *  tierConfig.model; "degrade" uses DEGRADED_MODEL. */
  model: string;
  /** True when the decision was made with a missing/malformed config or
   *  usage row — caller should `console.warn` so it shows up in
   *  telemetry. */
  warning: boolean;
  /** Diagnostic reason string (free-form, for the warn message). */
  reason: string;
}

// =============================================================================
// Pure helpers — testable with zero deps
// =============================================================================

// -----------------------------------------------------------------------------
// isValidDateYmd — defensive date validator (local, mirrors context_date_math)
// -----------------------------------------------------------------------------

/**
 * YYYY-MM-DD sanity check with calendar-round-trip. Empty / garbage /
 * invalid calendar dates (e.g. "2026-13-99") fail. Full-ISO timestamps
 * are tolerated on input but only the YYYY-MM-DD prefix is inspected —
 * callers should pass a date string, not a timestamp.
 *
 * Duplicated from context_date_math.ts so this file has zero imports —
 * if the rules drift later, both modules' test suites will catch it.
 */
function isValidDateYmd(date: unknown): date is string {
  if (typeof date !== "string" || date === "") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  // JS Date constructor rolls overflow (Feb 30 → Mar 2); round-trip
  // catches the calendar-impossible dates.
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y
    && dt.getUTCMonth() === mo - 1
    && dt.getUTCDate() === d;
}

/**
 * Pull the YYYY-MM substring out of a date string. Used for the
 * month-rollover check (lexicographic on "YYYY-MM" matches calendar
 * month boundaries). Returns null on garbage input.
 */
function ymOf(date: unknown): string | null {
  if (!isValidDateYmd(date)) return null;
  return (date as string).slice(0, 7);
}

/**
 * Safely read a number field from the usage row, coercing strings and
 * null/undefined to 0. Non-finite values (NaN, Infinity, -Infinity) map
 * to 0 so a corrupted `coach_turns_today` cannot push the user over
 * the cap with a poisoned value.
 */
function num(row: UsageLimitsRow, key: keyof UsageLimitsRow): number {
  const v = row[key];
  if (v == null) return 0;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

// -----------------------------------------------------------------------------
// shouldResetDay — day-rollover gate
// -----------------------------------------------------------------------------

/**
 * True when the usage row's `last_reset_date` is missing or differs from
 * `today`. The caller applies the reset by zeroing `coach_turns_today`
 * and writing `today` into `last_reset_date`.
 *
 * Invalid `today` → false (caller should not reset on a bad clock; the
 * wiring is responsible for not calling this with garbage). A null
 * `last_reset_date` ALWAYS triggers a reset (fresh row case).
 *
 * Full-ISO timestamps on `last_reset_date` are normalised to YYYY-MM-DD
 * before comparing — DB rows may come back with a time component
 * (e.g. "2026-07-02T23:59:59.000Z") and the compare must still hold
 * for the same calendar day.
 */
export function shouldResetDay(row: UsageLimitsRow, today: string): boolean {
  if (!isValidDateYmd(today)) return false;
  if (row.last_reset_date == null) return true;
  if (!isValidDateYmd(row.last_reset_date)) return true;
  // Both validated as YYYY-MM-DD prefixes — slice to date part only so
  // a full-ISO last_reset_date doesn't compare unequal to a YYYY-MM-DD
  // today (same calendar day, different string shapes).
  return (row.last_reset_date as string).slice(0, 10) !== today;
}

/**
 * True when the usage row's `month_anchor` is missing or in a previous
 * calendar month relative to `today`. Calendar-month rollover is what
 * resets the cost accumulator; the day counter does NOT affect it
 * (a long-running user could be at day 30 of one month and day 2 of
 * the next — the cost should reset independently).
 *
 * `month_anchor` follows the same YYYY-MM-DD format as `last_reset_date`.
 * We compare on the YYYY-MM prefix (lexicographic == chronological for
 * ISO-format dates).
 */
export function shouldResetMonth(row: UsageLimitsRow, today: string): boolean {
  const todayYm = ymOf(today);
  if (todayYm == null) return false;
  if (row.month_anchor == null) return true;
  const anchorYm = ymOf(row.month_anchor);
  if (anchorYm == null) return true;
  return anchorYm !== todayYm;
}

/**
 * Apply the day + month rollovers to a usage row, returning the row that
 * the wiring should write back BEFORE incrementing this turn's counters.
 * Pure: no side effects on `row`.
 *
 *   - Day rollover  → coach_turns_today becomes 0, last_reset_date becomes today
 *   - Month rollover → coach_cost_month_usd becomes 0, month_anchor becomes today
 *
 * The caller increments AFTER the decision is made (so the decision is
 * "can this turn proceed?"); the writer writes the post-rollover row
 * with the increment applied as a second step.
 */
export function applyUsageRollover(row: UsageLimitsRow, today: string): UsageLimitsRow {
  const out: UsageLimitsRow = { ...row };
  if (shouldResetDay(row, today)) {
    out.coach_turns_today = 0;
    out.last_reset_date = today;
  }
  if (shouldResetMonth(row, today)) {
    out.coach_cost_month_usd = 0;
    out.month_anchor = today;
  }
  return out;
}

// -----------------------------------------------------------------------------
// normalizeConfig — defensive coercion of a possibly-partial tier row
// -----------------------------------------------------------------------------

/**
 * Coerce a tier-config row to a fully-populated shape with safe defaults
 * for every missing/garbage field. A malformed row never bricks the gate
 * — a free user with a half-empty config row falls back to the free-tier
 * defaults so they don't lose access. `warning=true` is returned so the
 * caller can log the config drift.
 *
 * Defaults: free tier (10 turns/day, $0.50/mo, deepseek) — the design §9.2
 * table makes free the default tier because premium is opt-in.
 */
export function normalizeConfig(row: Partial<CoachTierConfig> | null | undefined): { config: CoachTierConfig; warning: boolean } {
  if (row == null) {
    return {
      config: {
        tier: "free",
        daily_turns: DEFAULT_DAILY_TURNS,
        monthly_cost_cap_usd: DEFAULT_MONTHLY_COST_CAP_USD,
        model: DEFAULT_MODEL,
      },
      warning: true,
    };
  }

  const tier = typeof row.tier === "string" && row.tier !== "" ? row.tier : "free";

  const dailyRaw = Number(row.daily_turns);
  const daily_turns = Number.isFinite(dailyRaw) && dailyRaw > 0
    ? Math.floor(dailyRaw)
    : DEFAULT_DAILY_TURNS;

  const costRaw = Number(row.monthly_cost_cap_usd);
  const monthly_cost_cap_usd = Number.isFinite(costRaw) && costRaw > 0
    ? costRaw
    : DEFAULT_MONTHLY_COST_CAP_USD;

  const model = typeof row.model === "string" && row.model !== ""
    ? row.model
    : DEFAULT_MODEL;

  const warning = (
    typeof row.tier !== "string" || row.tier === ""
    || !Number.isFinite(Number(row.daily_turns)) || Number(row.daily_turns) <= 0
    || !Number.isFinite(Number(row.monthly_cost_cap_usd)) || Number(row.monthly_cost_cap_usd) <= 0
    || typeof row.model !== "string" || row.model === ""
  );

  return {
    config: { tier, daily_turns, monthly_cost_cap_usd, model },
    warning,
  };
}

// -----------------------------------------------------------------------------
// decideBudgetAction — the main decision
// -----------------------------------------------------------------------------

/**
 * Decide what the coach-chat wiring should do for an incoming turn:
 *   - 'ok'          → proceed normally (tierConfig.model, full packet)
 *   - 'daily_capped' → template reply + upsell; DB reads still work
 *   - 'degrade'     → route to DEGRADED_MODEL with tiers 0–2 only
 *
 * The order matters: daily cap is checked first because it's the
 * cheaper-to-detect condition (an integer compare vs a floating-point
 * USD compare), and a user who's already capped today doesn't need
 * a cost check — they're not spending more today either way. Cost is
 * checked second against the post-rollover row, so a user who spent
 * $0.40 last month and $0.00 today at the start of a new month gets
 * 'ok' on day 1 of the month even though `coach_cost_month_usd` was
 * $0.40 at month-end (the row's month_anchor rolls forward, the cost
 * resets).
 *
 * `today` is the packet reference day (YYYY-MM-DD). Garbage `today`
 * returns 'ok' with warning=true so the wiring logs and proceeds —
 * refusing the turn because of a bad clock would be a much worse
 * failure mode than letting the user through.
 *
 * Garbage config / usage rows return 'ok' with warning=true. See the
 * rationale in `normalizeConfig` — never block on bad data, but log it.
 */
export function decideBudgetAction(
  tierConfig: Partial<CoachTierConfig> | null | undefined,
  usageRow: UsageLimitsRow | null | undefined,
  today: string,
): BudgetDecision {
  // ---- 1. Date sanity (garbage clock → ok with warning) ----
  if (!isValidDateYmd(today)) {
    return {
      action: "ok",
      model: DEFAULT_MODEL,
      warning: true,
      reason: "invalid_today_falling_back_to_ok",
    };
  }

  // ---- 2. Config coercion (null / malformed → free defaults) ----
  const { config, warning: configWarning } = normalizeConfig(tierConfig);
  const usageWarning = usageRow == null;

  // ---- 3. Apply rollovers BEFORE comparing (design §9.3 ladder) ----
  // Safe even when usageRow is null (we synthesize an empty row).
  const row = applyUsageRollover(usageRow ?? {}, today);
  const turnsToday = num(row, "coach_turns_today");
  const costMonth = num(row, "coach_cost_month_usd");

  // ---- 4. Daily cap check (first: cheap, common-case, the bigger lever) ----
  // The cap is INCLUSIVE: at-cap counts as capped (turn N would push to
  // N+1 which is over). The "cap+1" case is also capped (the row already
  // holds N+1, no further turns are allowed).
  if (turnsToday >= config.daily_turns) {
    return {
      action: "daily_capped",
      model: config.model,
      warning: configWarning || usageWarning,
      reason: `daily_capped:${turnsToday}/${config.daily_turns}`,
    };
  }

  // ---- 5. Monthly cost cap check (second: dollar amount, post-rollover) ----
  // Same inclusive rule: equal-to-cap counts as degraded (this turn would
  // push over). The degrade path is intentional — design §9.3 says a
  // capped premium user still gets a coach, just cheaper.
  if (costMonth >= config.monthly_cost_cap_usd) {
    return {
      action: "degrade",
      model: DEGRADED_MODEL,
      warning: configWarning || usageWarning,
      reason: `degrade:${costMonth.toFixed(4)}/${config.monthly_cost_cap_usd.toFixed(4)}`,
    };
  }

  // ---- 6. Under budget → normal path ----
  return {
    action: "ok",
    model: config.model,
    warning: configWarning || usageWarning,
    reason: "under_budget",
  };
}

// -----------------------------------------------------------------------------
// incrementUsage — the post-decision math for the writer
// -----------------------------------------------------------------------------

/**
 * Increment the post-rollover usage row by one turn + this turn's cost.
 * Returns the row the wiring should write back to `usage_limits`. Pure —
 * does not mutate the input.
 *
 * Math:
 *   coach_turns_today   += 1
 *   coach_cost_month_usd += costUsd
 *
 * Cost is clamped to non-negative (a negative cost from a misbehaving
 * upstream estimator cannot drag the accumulator backwards). NaN /
 * Infinity map to 0 — a garbage cost estimate does NOT silently grant
 * the user extra turns.
 *
 * The rollovers should already have been applied via applyUsageRollover
 * before calling this — the wiring does:
 *
 *   const row  = applyUsageRollover(usageRow, today);
 *   const dec  = decideBudgetAction(tierConfig, row, today);
 *   if (dec.action === "ok") {
 *     const { reply, cost } = await callModel(...);
 *     const next = incrementUsage(row, cost);
 *     await supabase.from("usage_limits").update(next).eq("user_id", userId);
 *   }
 */
export function incrementUsage(row: UsageLimitsRow, costUsd: number): UsageLimitsRow {
  const safeCost = Number.isFinite(costUsd) && costUsd > 0 ? costUsd : 0;
  // `num` clamps to non-negative finite — same defensive shape as the
  // decision function above so a poisoned row can't grant extra turns.
  const baseTurns = num(row, "coach_turns_today");
  const baseCost = num(row, "coach_cost_month_usd");
  // 8-decimal rounding mirrors `_shared/cost.ts` so the DB column
  // (numeric(8,4) per the additive migration) stays exact. Round the
  // SUM, not just the input — float addition can drift (0.10 + 0.0123
  // = 0.11230000000000001) and we'd rather truncate the drift than
  // let it accumulate across hundreds of calls.
  const sumRounded = Math.round((baseCost + safeCost) * 1e8) / 1e8;
  return {
    ...row,
    coach_turns_today: baseTurns + 1,
    coach_cost_month_usd: sumRounded,
  };
}