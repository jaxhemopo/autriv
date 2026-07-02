// Parallel module: pure date-math helpers embedded in `assembleContextPacket`
// in `_shared/coach.ts`.
//
// Why this file exists (cycle 40):
// Four pure helpers are defined inline (as closures) inside
// `assembleContextPacket` in `_shared/coach.ts`. They run on every
// coach-chat call that reaches the packet-assembly path. None had
// automated test coverage before this cycle. The math is subtle in places:
//   - `weeksTo` returns null on invalid date strings and rounds to 1dp.
//   - `pct` clamps to [0, 999] and returns null when `want <= 0`.
//   - `computeTodayFocus` uses NEGATIVE modular arithmetic to handle
//     `date < week_anchor_date` (the `((d % n) + n) % n` pattern).
//   - `lastMealHoursAgo` returns null on negative/NaN differences and
//     rounds to 1dp.
//
// A regression in any of these would surface only as a subtle
// "context packet looks weird" complaint from a coach or athlete — not
// as a test failure, not as a metric, not as an alert.
//
// The dual-source pattern (mirror B-012 / B-015 / B-020 / B-022 / B-023):
// this file is a PARALLEL module — the inline copies in coach.ts stay
// byte-for-byte identical to the math here, and the test suite acts
// as the regression guard. A future refactor cycle (with Jackson's
// sign-off per the additive-only constraint) can collapse to a single
// source by importing from this module.
//
// Pure offline module. No Supabase, no network, no Deno-specific imports.
// Run: deno test --no-config supabase/functions/_shared/context_date_math.test.ts

// -----------------------------------------------------------------------------
// weeksTo — backend-computed runway so the coach reasons about urgency without
// doing date math inline. Mirrors coach.ts:297-301.
// -----------------------------------------------------------------------------

/**
 * Compute the number of weeks from `refDate` (the packet's reference day,
 * YYYY-MM-DD treated as UTC midnight) to `deadline` (any ISO-8601
 * parseable string). Returns null when the deadline is missing or invalid.
 *
 * Sign convention: POSITIVE = deadline is in the future relative to refDate.
 * Precision: 1 decimal place. Examples:
 *   - refDate=2026-07-02, deadline=2026-07-09 → 1.0  (exactly 1 week)
 *   - refDate=2026-07-02, deadline=2026-07-05 → 0.4  (3 days)
 *   - refDate=2026-07-02, deadline=2026-07-02 → 0    (same day)
 *   - refDate=2026-07-02, deadline=2026-06-25 → -1   (past, signed)
 */
export function weeksTo(deadline: string | null | undefined, refDate: string): number | null {
  if (!deadline) return null;
  const ms = Date.parse(deadline) - Date.parse(refDate);
  return Number.isNaN(ms) ? null : Math.round((ms / 604800000) * 10) / 10;
}

// -----------------------------------------------------------------------------
// pct — percentage helper used 8+ times in the nutrition_summary block.
// Mirrors coach.ts:486-489.
// -----------------------------------------------------------------------------

/**
 * Compute the percentage of `want` that `have` represents, clamped to
 * [0, 999] and rounded to an integer. Returns null when `want <= 0`
 * (the "no target set" case — caller falls back to 0 in that branch).
 *
 * Why the [0, 999] clamp: prevents display corruption when a single
 * 7,000 kcal "day" comes back from a botched import (7000/2000 = 350%
 * is informative; 7000/2 = 350000% is just noise). The 999 ceiling
 * keeps the model and UI from ever seeing a 4-digit percentage.
 */
export function pct(have: number, want: number): number | null {
  if (!want || want <= 0) return null;
  return Math.max(0, Math.min(999, Math.round((have / want) * 100)));
}

// -----------------------------------------------------------------------------
// computeTodayFocus — selects the split slot for the packet's reference day.
// Mirrors coach.ts:386-394.
// -----------------------------------------------------------------------------

/**
 * Pick the split slot whose position in the 7-day rotation matches the
 * packet's reference day, relative to the program's week_anchor_date.
 *
 * Returns null when:
 *   - week_anchor_date is null/empty (no program anchored yet)
 *   - split is empty
 *   - Date.parse produces NaN for either date (defensive — DB columns
 *     are typed text and we never want a NaN index to crash the read)
 *
 * The negative-modular pattern `((d % n) + n) % n` ensures that dates
 * BEFORE the anchor still index correctly: days=-1 mod 7 = 6, which is
 * the same slot a "this time last week" athlete would have trained.
 */
export function computeTodayFocus(
  date: string,
  weekAnchor: string | null | undefined,
  split: unknown,
): unknown {
  if (!weekAnchor) return null;
  if (!Array.isArray(split) || split.length === 0) return null;
  const days = Math.floor((Date.parse(date) - Date.parse(weekAnchor)) / 86400000);
  if (Number.isNaN(days)) return null;
  return split[((days % split.length) + split.length) % split.length] ?? null;
}

// -----------------------------------------------------------------------------
// lastMealHoursAgo — the nutrition_summary.last_meal.hours_ago field.
// Mirrors coach.ts:561-568.
// -----------------------------------------------------------------------------

/**
 * Compute hours between the packet's day-end (typically
 * `${date}T23:59:59.999Z`) and the last meal's `created_at` timestamp.
 *
 * Returns null when:
 *   - lastMealCreatedAt is null/empty (no meal logged)
 *   - either date fails to parse (NaN)
 *   - the result is negative (defensive: future-dated timestamps would
 *     produce a negative hours_ago, which the model would misread as
 *     "ages ago"; we treat that as malformed input and return null so
 *     the field is just absent from the packet)
 *
 * Rounded to 1 decimal place (e.g. 3.4 hours ago, not 3.428571...).
 */
export function lastMealHoursAgo(
  lastMealCreatedAt: string | null | undefined,
  dayEndIso: string,
): number | null {
  if (!lastMealCreatedAt) return null;
  const hoursRaw = (Date.parse(dayEndIso) - Date.parse(lastMealCreatedAt)) / 3600000;
  if (!Number.isFinite(hoursRaw) || hoursRaw < 0) return null;
  return Math.round(hoursRaw * 10) / 10;
}
