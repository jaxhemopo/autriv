// Nutrition tracking coverage — pure classification for the coach packet.
//
// Why this exists (Jax, 2026-07-05): some athletes use the coach and never
// touch the food diary. The coach must KNOW that instead of citing nutrition
// stats that don't exist or nagging about logging. The coaching philosophy it
// serves: ~2 weeks of tracking is enough to calibrate and eyeball where you're
// at; another 2-week block only after a deliberate change. Tracking is a
// periodic calibration tool, not a daily obligation.
//
// This module only classifies — the judgement (when to suggest a calibration
// block) lives in the coach prompt (docs/coach-prompt-additions.md §6).
//
// Zero external imports. Same UTC day semantics as context_date_math.ts.

// ── Types ────────────────────────────────────────────────────────────────────

export type NutritionCoverageState = "active" | "lapsed" | "never";

export interface NutritionCoverage {
  state: NutritionCoverageState;
  // Distinct UTC days with ≥1 meal log in the trailing 14 days (today inclusive).
  // 14 is the calibration-block length — the prompt reads this to judge whether
  // a current block is complete (≥12 of 14 ≈ complete enough).
  days_logged_last_14: number;
  // Most recent log date (YYYY-MM-DD), null when the user has never logged.
  last_logged_date: string | null;
  // Whole days since the last log (0 = logged today), null when never.
  days_since_last_log: number | null;
}

// ── Constants ────────────────────────────────────────────────────────────────

export const COVERAGE_WINDOW_DAYS = 14; // calibration-block length
export const ACTIVE_MAX_GAP_DAYS = 3;   // logged within 3 days → still "active"

// ── Date primitives (UTC, mirror context_date_math conventions) ──────────────

const DAY_MS = 86_400_000;

/** Parse YYYY-MM-DD (or ISO timestamp) to a UTC day number, or null. */
function toUtcDay(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed.length === 10 ? `${trimmed}T00:00:00Z` : trimmed);
  if (Number.isNaN(ms)) return null;
  return Math.floor(ms / DAY_MS);
}

/** UTC day number back to YYYY-MM-DD. */
function dayToIso(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

// ── Classification ───────────────────────────────────────────────────────────

/**
 * Classify a user's nutrition-tracking coverage from raw meal-log dates.
 *
 * @param logDates  Dates (YYYY-MM-DD or ISO timestamps) of the user's meal
 *                  logs — any order, duplicates fine, garbage entries skipped.
 *                  Callers should pass the trailing ~90 days; only the most
 *                  recent date + the 14-day window are used.
 * @param today     Reference date (YYYY-MM-DD).
 *
 * Rules:
 *   never  — no valid log dates at all
 *   active — most recent log within ACTIVE_MAX_GAP_DAYS of today
 *   lapsed — has history, but the most recent log is older than that
 *
 * Future dates (clock skew, timezone drift) are clamped to today rather than
 * discarded — a log "from tomorrow" still proves the user is actively logging.
 */
export function classifyNutritionCoverage(
  logDates: readonly unknown[],
  today: string,
): NutritionCoverage {
  const todayDay = toUtcDay(today);
  const never: NutritionCoverage = {
    state: "never",
    days_logged_last_14: 0,
    last_logged_date: null,
    days_since_last_log: null,
  };
  if (todayDay === null || !Array.isArray(logDates)) return never;

  const days = new Set<number>();
  for (const raw of logDates) {
    const d = toUtcDay(raw);
    if (d === null) continue;
    days.add(Math.min(d, todayDay)); // clamp future dates to today
  }
  if (days.size === 0) return never;

  const lastDay = Math.max(...days);
  const gap = todayDay - lastDay;

  const windowStart = todayDay - (COVERAGE_WINDOW_DAYS - 1);
  let inWindow = 0;
  for (const d of days) if (d >= windowStart && d <= todayDay) inWindow++;

  return {
    state: gap <= ACTIVE_MAX_GAP_DAYS ? "active" : "lapsed",
    days_logged_last_14: inWindow,
    last_logged_date: dayToIso(lastDay),
    days_since_last_log: gap,
  };
}
