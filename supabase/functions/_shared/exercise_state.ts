// Pure fold helper for `agent_exercise_state` (design doc §4).
//
// One completed card's logged entry folds into per-exercise derived state:
//   {last_logged, prev_logged, best_logged, sessions_count, last_seen_date, display_name}
// This is the write-time maintainer for the table; the existing
// card-completion flow will call this and write the result. Pure in/out so
// it can be unit-tested without the Supabase client (mirrors `cost.ts`,
// `safety.ts`, `memory.ts`, `demo_match.ts`).
//
// THIS FILE MUST HAVE ZERO EXTERNAL IMPORTS.
// No `https://...`, no npm, no `@supabase/supabase-js`. If you find yourself
// reaching for one of those, you've crossed a module boundary — wrap it in
// the edge function, not here.

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

/**
 * Per-exercise progression state. Mirrors the `agent_exercise_state` table
 * columns (design doc §4, supabase/draft_migrations/draft_02_agent_exercise_state.sql).
 * All entries are jsonb at the DB level; we keep them `unknown` here so the
 * helper stays shape-tolerant (sets evolve — top_weight today, "load_tonnage"
 * tomorrow).
 */
export interface ExerciseState {
  last_logged: unknown;
  prev_logged: unknown;
  best_logged: unknown;
  sessions_count: number;
  last_seen_date: string | null;
  display_name: string;
}

/**
 * Canonical weight keys we scan to find the "top set" / "best" number. Order
 * matters: most specific first. Tolerates "weight", "top_weight", "load_kg",
 * "kg", "weight_kg" — whatever the workout-gen service has emitted over time.
 */
const WEIGHT_KEYS: readonly string[] = [
  "top_weight",
  "weight",
  "load_kg",
  "weight_kg",
  "kg",
  "load",
];

// -----------------------------------------------------------------------------
// weightOf — pull a numeric weight out of a logged entry
// -----------------------------------------------------------------------------

/**
 * Extract the strongest numeric weight from a logged set entry. Tolerant of:
 *   - number fields (the common case: `{top_weight: 18}`)
 *   - string fields with units: `"18kg"`, `"18 kg"`, `"18.5"`, `"~20kg"`
 *   - unknown / object / null → null
 *
 * Returns null when nothing parseable is found — the caller decides how to
 * handle "no weight" (best stays unchanged, etc).
 */
export function weightOf(entry: unknown): number | null {
  if (entry == null) return null;
  if (typeof entry === "number") {
    return Number.isFinite(entry) ? entry : null;
  }
  if (typeof entry === "string") {
    const n = parseFloat(entry.replace(/[^\d.\-]/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  if (typeof entry !== "object") return null;
  // Scan keys in priority order so `top_weight` wins over a stray `weight`
  // that might be the athlete's bodyweight (a common bug source).
  const obj = entry as Record<string, unknown>;
  for (const k of WEIGHT_KEYS) {
    if (!(k in obj)) continue;
    const w = weightOf(obj[k]);
    if (w != null) return w;
  }
  return null;
}

// -----------------------------------------------------------------------------
// summaryFromLogged — pick a representative session entry from a logged field
// -----------------------------------------------------------------------------

/**
 * Reduce a `logged` field to a single "this session's summary" entry:
 *   - null/undefined → null (caller should NOT shift state)
 *   - non-array (scalar, object, string) → pass through unchanged
 *   - array, length 0 → null
 *   - array, length 1 → that entry
 *   - array, length 2 → the array as-is (preserves the [first, last] shape
 *     that `summarizeLogged` uses elsewhere in coach.ts)
 *   - array, length > 2 → the HEAVIEST set (best signal of "what did the
 *     athlete actually do"); falls back to the last set when no weight
 *     field is found in any entry
 *
 * Why "heaviest set" rather than "last set" like summarizeLogged:
 * summarizeLogged trims for the packet (first + last tells the model the
 * opening and closing work). For STATE, the heaviest set is the meaningful
 * number — "18kg up from 16kg" comes from the strongest working set, not
 * the warmup. Different jobs, different picks.
 */
export function summaryFromLogged(logged: unknown): unknown {
  if (logged == null) return null;
  if (!Array.isArray(logged)) return logged;
  if (logged.length === 0) return null;
  if (logged.length === 1) return logged[0];
  if (logged.length === 2) return logged;
  // Multi-set: pick the heaviest, fall back to last if no weights found.
  // Scan in order and only update on STRICTLY greater weight — ties go to
  // the earlier index (deterministic for the regression harness).
  let bestIdx: number | null = null;
  let bestW: number | null = null;
  for (let i = 0; i < logged.length; i++) {
    const w = weightOf(logged[i]);
    if (w != null && (bestW == null || w > bestW)) {
      bestW = w;
      bestIdx = i;
    }
  }
  return logged[bestIdx ?? logged.length - 1];
}

// -----------------------------------------------------------------------------
// isValidDate — defensive guard
// -----------------------------------------------------------------------------

/**
 * YYYY-MM-DD sanity check + Date.parse round-trip. Empty string, garbage,
 * and invalid calendar dates (e.g. "2026-13-99") all fail.
 *
 * Returns false when the date is missing or unparseable — caller should
 * refuse to shift state on bad data (avoids corrupting the chain with
 * NaN timestamps).
 */
export function isValidDate(date: unknown): date is string {
  if (typeof date !== "string" || date === "") return false;
  const t = Date.parse(date);
  if (Number.isNaN(t)) return false;
  // Round-trip the calendar to reject "2026-13-99" (Date.parse is permissive).
  // Take YYYY-MM-DD prefix only so we don't fail ISO timestamps with time.
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  // JS Date constructor rolls overflow (e.g. Feb 30 → Mar 2) so check round-trip.
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

// -----------------------------------------------------------------------------
// annotateWithDate — tag a logged entry with the date it was folded on
// -----------------------------------------------------------------------------

/**
 * Add a `date` field to an entry (used for `best_logged` so the packet line
 * "best 20kg (2026-06-15)" is one render away). Returns the entry unchanged
 * for non-objects (null, scalars, strings) — `best_logged` for a non-object
 * is the original logged value, no annotation possible.
 */
export function annotateWithDate(entry: unknown, date: string): unknown {
  if (entry == null) return entry;
  if (typeof entry !== "object" || Array.isArray(entry)) return entry;
  return { ...(entry as Record<string, unknown>), date };
}

// -----------------------------------------------------------------------------
// foldLoggedIntoState — the main fold
// -----------------------------------------------------------------------------

/**
 * Fold one completed card's `logged` entry into per-exercise derived state.
 *
 * @param prev   Current state row, or null if this is the first fold for
 *               (user, canonical_id). Caller is responsible for the row
 *               lookup; this helper just decides what the new state should be.
 * @param logged The raw `logged` field from a completed workout card. Shape
 *               varies (scalar / object / array of sets / null / garbage).
 * @param name   The display name as recorded on this card. Refreshes
 *               `display_name` on every fold (athletes rename things).
 * @param date   The session date (YYYY-MM-DD) used for same-day idempotence
 *               and `last_seen_date`.
 *
 * Three branches:
 *   1. prev is null           → bootstrap from this fold
 *   2. prev.last_seen_date ==
 *      date (same day)        → idempotent refresh (display_name + last_logged
 *                               only; sessions_count, prev_logged, best_logged
 *                               preserved — re-completion of the same day
 *                               is the same physiological session)
 *   3. otherwise              → shift: last → prev, this → last,
 *                               sessions_count++, best updated if heavier
 *
 * Defensive: null/garbage `logged` and invalid `date` return prev unchanged
 * (or a minimal bootstrap) — never mutate state on bad data.
 */
export function foldLoggedIntoState(
  prev: ExerciseState | null,
  logged: unknown,
  name: string,
  date: string,
): ExerciseState {
  // Defensive: invalid date on an existing row → return prev unchanged.
  // We'd rather miss one fold than corrupt the chain with a bad date.
  if (prev != null && !isValidDate(date)) {
    return {
      ...prev,
      display_name: typeof name === "string" && name !== "" ? name : prev.display_name,
    };
  }

  const summary = summaryFromLogged(logged);

  // -------------------------------------------------------------------
  // Branch 1: bootstrap (no prev row yet)
  // -------------------------------------------------------------------
  if (prev == null) {
    const hasSummary = summary != null;
    const hasDate = isValidDate(date);
    return {
      last_logged: hasSummary ? summary : null,
      prev_logged: null,
      // best gets a date annotation so the packet line can render it.
      best_logged: hasSummary && hasDate ? annotateWithDate(summary, date) : null,
      // sessions_count starts at 1 only when we actually have a summary
      // AND a usable date. A summary without a date can't anchor a session
      // in the timeline — better to count it as 0 than to claim a session
      // happened at an unparseable time.
      sessions_count: hasSummary && hasDate ? 1 : 0,
      last_seen_date: hasSummary && hasDate ? date : null,
      display_name: typeof name === "string" ? name : "",
    };
  }

  // -------------------------------------------------------------------
  // Branch 2: same-day re-completion → idempotent refresh
  // -------------------------------------------------------------------
  // The athlete (or a card edit) may emit a second fold for the same
  // (user, canonical_id, date) — same physiological session. We refresh
  // `display_name` (renamed on the new card) and `last_logged` (the new
  // logged might differ if the card was edited) but DO NOT shift the
  // chain, DO NOT bump sessions_count, DO NOT re-evaluate best.
  //
  // Edge case: if prev was bootstrapped with a valid date but garbage
  // logged (sessions_count = 0, last_seen_date = date), a real fold on
  // the same date is a FIRST completion, not a re-completion — bump
  // sessions_count to 1 instead of treating it as idempotent.
  if (
    isValidDate(date) &&
    prev.last_seen_date === date &&
    prev.sessions_count > 0
  ) {
    return {
      ...prev,
      last_logged: summary != null ? summary : prev.last_logged,
      display_name: typeof name === "string" && name !== "" ? name : prev.display_name,
    };
  }

  // -------------------------------------------------------------------
  // Branch 3: new session day → shift the chain
  // -------------------------------------------------------------------
  // If the new `logged` is null/garbage, refuse to shift — we don't know
  // what happened and would rather keep the chain intact. (The bootstrap
  // branch already accepts null at count=0; here, with a real prev, the
  // safe move is "no change".)
  if (summary == null) {
    return {
      ...prev,
      display_name: typeof name === "string" && name !== "" ? name : prev.display_name,
    };
  }

  // Best update: only when the new weight is parseable AND strictly beats
  // the existing best (or the existing best is missing/garbage). Strings
  // like "18kg" are parsed by weightOf; ties don't bump (a tie is not a PR).
  const newW = weightOf(summary);
  const bestW = weightOf(prev.best_logged);
  const beatsBest = newW != null && (bestW == null || newW > bestW);
  const newBest = beatsBest ? annotateWithDate(summary, date) : prev.best_logged;

  return {
    last_logged: summary,
    prev_logged: prev.last_logged,
    best_logged: newBest,
    sessions_count: prev.sessions_count + 1,
    last_seen_date: isValidDate(date) ? date : prev.last_seen_date,
    display_name: typeof name === "string" && name !== "" ? name : prev.display_name,
  };
}

// -----------------------------------------------------------------------------
// compareExerciseState — deep equality for tests
// -----------------------------------------------------------------------------

/**
 * Test-only helper: structural equality on ExerciseState, ignoring key order.
 * Field-by-field compare because the row shape is flat and we want clear
 * failure messages in the test suite.
 */
export function compareExerciseState(a: ExerciseState, b: ExerciseState): boolean {
  return a.last_logged === b.last_logged
    && a.prev_logged === b.prev_logged
    && a.best_logged === b.best_logged
    && a.sessions_count === b.sessions_count
    && a.last_seen_date === b.last_seen_date
    && a.display_name === b.display_name;
}