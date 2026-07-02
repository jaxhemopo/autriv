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

// =============================================================================
// T2 — Episode period helpers (design doc §5)
//
// Four new pure helpers for the `agent_episodes` lazy write path:
//   weekBoundsFor       — period bounds for a program-anchored week
//   monthBoundsFor      — calendar-month bounds for the month rollup
//   isFirstInteractionOfNewWeek  — should a weekly episode write fire?
//   isFirstInteractionOfNewMonth — should a monthly episode write fire?
//
// These are NEW (no inline copies in coach.ts yet); T3 packet-integration
// will mirror them, at which point they join the dual-source pattern.
// All math is UTC-day consistent with the four helpers above.
// =============================================================================

// -----------------------------------------------------------------------------
// PeriodBounds — shared return type for week/month bounds helpers
// -----------------------------------------------------------------------------

/**
 * A [start, end] YYYY-MM-DD date range, both inclusive.
 * Used for agent_episodes.period_start / period_end columns.
 */
export interface PeriodBounds {
  start: string;
  end: string;
}

// -----------------------------------------------------------------------------
// Internal date validators (local — mirrors exercise_state.ts pattern)
// -----------------------------------------------------------------------------

/**
 * Normalize a YYYY-MM-DD or full-ISO-timestamp to YYYY-MM-DD for comparison.
 * DB rows may come back with time components; we always compare date-parts only.
 */
function normalizeIsoDate(d: string): string {
  return d.length >= 10 ? d.slice(0, 10) : d;
}

/**
 * Defensive date validator. Accepts YYYY-MM-DD or YYYY-MM-DDTHH:... prefixes.
 * Rejects: missing, wrong type, out-of-range month/day, calendar overflow
 * (e.g. "2026-02-30" silently rolls to March 2 in naive Date parse — we
 * catch that via calendar round-trip check).
 */
function isValidIsoDate(d: unknown): d is string {
  if (typeof d !== "string" || d === "") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const dd = Number(m[3]);
  if (mo < 1 || mo > 12 || dd < 1 || dd > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, dd));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === dd;
}

/**
 * Format a UTC millis timestamp as YYYY-MM-DD.
 * Used to convert shifted weekStartMs back to DB column format.
 */
function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

// -----------------------------------------------------------------------------
// weekBoundsFor — episode-week bounds anchored to the user's program week
// -----------------------------------------------------------------------------

/**
 * Compute the 7-day period containing `date`, anchored to the user's program
 * week (week_anchor_date stored on agent_program_state).
 *
 * The user's "week" is the 7-day window starting at anchor + N×7 days,
 * where N is the integer chosen so the window contains `date`:
 *   N = floor((date − anchor) / 7 days)
 *
 * Math.floor is used so that negative days (date before anchor) round
 * TOWARD negative infinity — giving N = −1 for dates in the week before
 * anchor, which correctly shifts weekStart backward:
 *   anchor=Thu 2026-07-02, date=Tue 2026-06-30
 *   days = −2, N = floor(−2/7) = −1
 *   weekStart = anchor − 7 = 2026-06-25 (Thu)
 *   period = [2026-06-25, 2026-07-01] ← contains 2026-06-30 ✓
 *
 * Returns null when date or anchor is null/missing/invalid.
 * When anchor is null the caller falls back to the calendar-week path
 * in isFirstInteractionOfNewWeek — no episode should be written without
 * a program anchor.
 */
export function weekBoundsFor(
  date: string,
  anchor: string | null | undefined,
): PeriodBounds | null {
  if (!isValidIsoDate(date) || !anchor) return null;
  const anchorMs = Date.parse(anchor);
  const dateMs = Date.parse(date);
  if (Number.isNaN(anchorMs) || Number.isNaN(dateMs)) return null;
  const days = Math.floor((dateMs - anchorMs) / 86400000);
  const weekIndex = Math.floor(days / 7);
  const weekStartMs = anchorMs + weekIndex * 7 * 86400000;
  const weekEndMs = weekStartMs + 6 * 86400000;
  return {
    start: toIsoDate(weekStartMs),
    end: toIsoDate(weekEndMs),
  };
}

// -----------------------------------------------------------------------------
// monthBoundsFor — calendar-month bounds for the monthly rollup
// -----------------------------------------------------------------------------

/**
 * Compute the calendar-month period containing `date`.
 * period_start is the 1st of the month; period_end is the last day
 * (28 / 29 / 30 / 31 — determined by the "day 0 of next month" trick).
 *
 * Handles leap years via JS Date's built-in leap-year rules:
 *   - 1900 is NOT a leap year (century exception)
 *   - 2000 IS a leap year (divisible by 400)
 *   - 2028 IS a leap year (divisible by 4, not a century)
 *
 * Year rollover works automatically: month=11 (Dec) → next call with
 * month=0 (Jan) of the following year produces the correct new bounds.
 */
export function monthBoundsFor(date: string): PeriodBounds | null {
  if (!isValidIsoDate(date)) return null;
  const ms = Date.parse(date);
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth(); // 0-indexed
  // Day 0 of next month = last day of this month.
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const ym = `${y}-${String(m + 1).padStart(2, "0")}`;
  return {
    start: `${ym}-01`,
    end: `${ym}-${String(lastDay).padStart(2, "0")}`,
  };
}

// -----------------------------------------------------------------------------
// isFirstInteractionOfNewWeek — lazy-write trigger for the weekly episode
// -----------------------------------------------------------------------------

/**
 * Should the lazy-write path fire for a weekly episode this turn?
 *
 * Returns true when the current interaction is the first one in a week
 * that does not yet have an agent_episodes row:
 *   - lastEpisodePeriodStart == null → no episode yet → TRUE
 *   - lastEpisodePeriodStart < weekStart(today) → last episode was in a
 *     prior week → TRUE
 *   - lastEpisodePeriodStart == weekStart(today) → same week → FALSE
 *   - lastEpisodePeriodStart > weekStart(today) → future-dated (data bug) → FALSE
 *
 * Anchor handling:
 *   - anchor provided → weekBoundsFor(today, anchor) — program-anchored week
 *   - anchor null → ISO calendar Monday-Sunday fallback (so users without
 *     a program still get calendar-week episode rows)
 *
 * Input normalisation: lastEpisodePeriodStart may carry a time component
 * from the DB; we normalise to YYYY-MM-DD before comparing strings so
 * "2026-07-02T10:00:00Z" and "2026-07-02" compare as equal.
 */
export function isFirstInteractionOfNewWeek(
  lastEpisodePeriodStart: string | null | undefined,
  today: string,
  anchor: string | null | undefined,
): boolean {
  let weekStart: string | null = null;
  if (anchor) {
    const bounds = weekBoundsFor(today, anchor);
    if (bounds) weekStart = bounds.start;
  }
  if (weekStart == null) {
    // Calendar Monday-Sunday fallback. ISO weekday: 0=Sun, 1=Mon, ..., 6=Sat.
    // Monday is day 1. For Sunday (0) we go back 6 days; for Mon-Sat
    // we go back (day − 1) days to reach the Monday of this week.
    if (!isValidIsoDate(today)) return false;
    const ms = Date.parse(today);
    const day = new Date(ms).getUTCDay();
    const mondayOffset = day === 0 ? -6 : 1 - day;
    weekStart = toIsoDate(ms + mondayOffset * 86400000);
  }
  if (!lastEpisodePeriodStart) return true;
  if (!isValidIsoDate(lastEpisodePeriodStart)) return false;
  return normalizeIsoDate(lastEpisodePeriodStart) < weekStart;
}

// -----------------------------------------------------------------------------
// isFirstInteractionOfNewMonth — lazy-write trigger for the monthly rollup
// -----------------------------------------------------------------------------

/**
 * Should the lazy-write path fire for a monthly episode this turn?
 *
 * Decision logic mirrors isFirstInteractionOfNewWeek but uses calendar
 * months (no anchor — months are always calendar-aligned, not
 * program-aligned). Year rollover works automatically via string comparison:
 *   lastEpisodePeriodStart="2026-12-01", today="2027-01-01"
 *   → monthStart="2027-01-01" → "2026-12-01" < "2027-01-01" → TRUE
 */
export function isFirstInteractionOfNewMonth(
  lastEpisodePeriodStart: string | null | undefined,
  today: string,
): boolean {
  const bounds = monthBoundsFor(today);
  if (!bounds) return false;
  if (!lastEpisodePeriodStart) return true;
  if (!isValidIsoDate(lastEpisodePeriodStart)) return false;
  return normalizeIsoDate(lastEpisodePeriodStart) < bounds.start;
}
