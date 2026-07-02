// Parallel module: pure nutrition-math helpers embedded in `assembleContextPacket`
// in `_shared/coach.ts`.
//
// Why this file exists (cycle 41):
// Four pure helpers are defined inline (as closures) inside
// `assembleContextPacket` in `_shared/coach.ts`. They run on every
// coach-chat call that reaches the packet-assembly path:
//   - `n(v)` — null-safe numeric coercion (8× in the nutrition block)
//   - `todayTotals(todayMeals)` — sums {cal, p, c, f} for today's meals
//   - `weeklySum(mealsRows)` — sums {cal, p, c, f} for the 7-day window
//   - `weeklyAvg = weeklySum / 7` — per-day averages keyed for the packet
//
// None had automated test coverage before this cycle. A regression in `n`
// (e.g. swapping Number.isFinite for typeof === 'number') would silently
// turn corrupt values into NaN that propagates through totals + averages.
// A regression in the totals reduction (e.g. using `r.calories` instead of
// `r.total_calories`) would silently under-report every meal.
//
// The dual-source pattern (mirror B-012 / B-015 / B-020 / B-022 / B-023 / B-024):
// this file is a PARALLEL module — the inline copies in coach.ts stay
// byte-for-byte identical to the math here, and the test suite acts
// as the regression guard. A future refactor cycle (with Jackson's
// sign-off per the additive-only constraint) can collapse to a single
// source by importing from this module.
//
// Pure offline module. No Supabase, no network, no Deno-specific imports.
// Run: deno test --no-config supabase/functions/_shared/nutrition_math.test.ts

// -----------------------------------------------------------------------------
// n — null-safe numeric coercion. Mirrors coach.ts:481-484.
// -----------------------------------------------------------------------------

/**
 * Coerce an unknown value to a finite number. Returns 0 when the
 * value is null/undefined, when Number() produces NaN, or when the
 * result is non-finite (Infinity / -Infinity). Used on DB numeric
 * columns (`total_calories`, `total_protein`, etc.) where bad inputs
 * (null, "abc", undefined) should silently collapse to 0 rather than
 * poison the totals.
 *
 * Why "0" not "null": the totals reduction sums over a list; treating
 * a bad value as null would require the caller to handle a nullable
 * sum (more code paths, more bugs). The 0-collapse is the principled
 * choice for an additive math pipeline.
 */
export function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

// -----------------------------------------------------------------------------
// MealRow — minimal shape contract for meal rows. Mirrors the inline
// `Record<string, unknown>` cast at coach.ts:501-512 + 519-528.
// -----------------------------------------------------------------------------

export interface MealRow {
  total_calories?: unknown;
  total_protein?: unknown;
  total_carbs?: unknown;
  total_fat?: unknown;
  created_at?: unknown;
}

// -----------------------------------------------------------------------------
// MacroTotals — {cal, p, c, f} sum shape. Mirrors coach.ts:507 + 525.
// -----------------------------------------------------------------------------

export interface MacroTotals {
  cal: number;
  p: number;
  c: number;
  f: number;
}

// -----------------------------------------------------------------------------
// todayTotals — sum today's meal macros. Mirrors coach.ts:501-512.
// -----------------------------------------------------------------------------

/**
 * Reduce a filtered list of today's meal rows to {cal, p, c, f}.
 * Identical math to coach.ts:501-512; the parallel module takes the
 * filtered list as an explicit parameter (inline version uses the
 * closure variable `todayMeals`).
 *
 * Defaults: empty input → {cal: 0, p: 0, c: 0, f: 0}.
 * Bad cell values: coerced to 0 via `n()` (e.g. null calories, NaN
 * protein from a botched import). The seed values are also finite
 * numbers so the accumulation can never produce a non-finite sum
 * from a finite input list.
 */
export function todayTotals(todayMeals: MealRow[]): MacroTotals {
  return todayMeals.reduce(
    (acc, r) => ({
      cal: acc.cal + n(r.total_calories),
      p: acc.p + n(r.total_protein),
      c: acc.c + n(r.total_carbs),
      f: acc.f + n(r.total_fat),
    }),
    { cal: 0, p: 0, c: 0, f: 0 },
  );
}

// -----------------------------------------------------------------------------
// weeklyAvg — sum 7-day window + divide by 7, keyed for the packet.
// Mirrors coach.ts:519-535 (weeklySum + weeklyAvg combined).
// -----------------------------------------------------------------------------

/**
 * Reduce the full 7-day meal-row window to per-day averages keyed for
 * the packet (`calories`, `protein_g`, `carbs_g`, `fat_g`).
 *
 * Math: sum {cal, p, c, f} across the rows, divide by 7. A partial
 * first day is still counted in the sum (matches `context/UserContext.js`
 * weekly-average pattern — calendar alignment, not "exactly 7 days").
 *
 * Empty input → all averages are 0 (not null — caller checks `hasMeals`
 * separately to decide whether to surface the `weekly_adherence` block).
 */
export function weeklyAvg(mealsRows: MealRow[]): {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
} {
  const weeklySum = mealsRows.reduce(
    (acc, r) => ({
      cal: acc.cal + n(r.total_calories),
      p: acc.p + n(r.total_protein),
      c: acc.c + n(r.total_carbs),
      f: acc.f + n(r.total_fat),
    }),
    { cal: 0, p: 0, c: 0, f: 0 },
  );
  return {
    calories: weeklySum.cal / 7,
    protein_g: weeklySum.p / 7,
    carbs_g: weeklySum.c / 7,
    fat_g: weeklySum.f / 7,
  };
}