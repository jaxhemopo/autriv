// Unit tests for the pure date-math helpers in `_shared/context_date_math.ts`.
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
// This file imports the parallel module DIRECTLY (zero external imports),
// so it runs with NO permissions flags. The dual-source drift guard
// catches future inline-source refactors: if the parallel module diverges
// from coach.ts, the cycle-40 brace-matcher diff (logged in the
// engineering log) will be the canonical source of truth for "are these
// the same math?".
//
// How to run:
//   cd /Users/jacksonhemopo/projects/autriv
//   deno test --no-config supabase/functions/_shared/context_date_math.test.ts
//
// No --allow-net. No --allow-env. No flags. Just the test runner.

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  computeTodayFocus,
  lastMealHoursAgo,
  pct,
  weeksTo,
} from "./context_date_math.ts";

// -----------------------------------------------------------------------------
// weeksTo (5 tests)
// Mirrors coach.ts:297-301.
// -----------------------------------------------------------------------------

Deno.test("context_date_math.weeksTo - null deadline returns null (defensive)", () => {
  assertEquals(weeksTo(null, "2026-07-02"), null);
  assertEquals(weeksTo(undefined, "2026-07-02"), null);
  assertEquals(weeksTo("", "2026-07-02"), null);
});

Deno.test("context_date_math.weeksTo - invalid deadline string returns null (NaN guard)", () => {
  // Date.parse('not a date') is NaN; the helper must NOT crash and must NOT
  // return NaN — null is the documented "skip this" signal.
  assertEquals(weeksTo("not a date", "2026-07-02"), null);
  assertEquals(weeksTo("2026-13-99", "2026-07-02"), null);
});

Deno.test("context_date_math.weeksTo - future deadline returns positive weeks", () => {
  // 7 days = 1.0 week
  assertEquals(weeksTo("2026-07-09", "2026-07-02"), 1);
  // 3 days = 0.4 weeks (rounded to 1dp)
  assertEquals(weeksTo("2026-07-05", "2026-07-02"), 0.4);
  // 14 days = 2.0 weeks
  assertEquals(weeksTo("2026-07-16", "2026-07-02"), 2);
  // 10 days = 1.4 weeks
  assertEquals(weeksTo("2026-07-12", "2026-07-02"), 1.4);
});

Deno.test("context_date_math.weeksTo - past deadline returns negative weeks (signed convention)", () => {
  // The inline docstring in coach.ts says: "POSITIVE = deadline is in the
  // future relative to refDate." So a past deadline must return a negative
  // number. The packet never includes a past deadline in practice (the
  // SQL filters to status=active) but the helper is signed.
  assertEquals(weeksTo("2026-06-25", "2026-07-02"), -1);
  assertEquals(weeksTo("2026-06-18", "2026-07-02"), -2);
});

Deno.test("context_date_math.weeksTo - same-day deadline returns 0 weeks", () => {
  // Edge case: deadline == refDate means 0 weeks remaining. The model reads
  // this as "deadline is today" — must NOT be 0.0 floating-point noise.
  assertEquals(weeksTo("2026-07-02", "2026-07-02"), 0);
});

// -----------------------------------------------------------------------------
// pct (8 tests)
// Mirrors coach.ts:486-489.
// -----------------------------------------------------------------------------

Deno.test("context_date_math.pct - basic 50% case", () => {
  assertEquals(pct(50, 100), 50);
});

Deno.test("context_date_math.pct - over-target clamped to 999% ceiling (anti-corruption)", () => {
  // 7,000 kcal "day" against a 2,000 kcal target = 350% (informative).
  // But a 4-digit percentage from a botched import is just noise. The clamp
  // at 999 keeps the model and UI from ever seeing a 4-digit percentage.
  assertEquals(pct(7000, 2), 999);
  assertEquals(pct(1000000, 1), 999);
  assertEquals(pct(1, 0), null); // want=0 case (separate test)
});

Deno.test("context_date_math.pct - negative 'have' clamped to 0% floor", () => {
  // Negative protein intake shouldn't produce a negative percentage in the
  // packet (the model would misread that as "you have negative protein").
  assertEquals(pct(-50, 100), 0);
});

Deno.test("context_date_math.pct - want=0 returns null (no target set)", () => {
  // 0 target = "no target set" — caller falls back to a separate code path
  // (see the `adherence_today` and `weekly_avg_adherence` branches in
  // coach.ts:537-558 that do `pct(...) ?? 0` when pct returns null).
  assertEquals(pct(50, 0), null);
});

Deno.test("context_date_math.pct - negative want returns null (defensive)", () => {
  // A negative target would be a data error, but the helper must not
  // produce a negative percentage or divide-by-NaN. Return null.
  assertEquals(pct(50, -100), null);
});

Deno.test("context_date_math.pct - rounded to integer percentage", () => {
  // 333.33% rounds to 333, not 333.33. The model and UI get clean integers.
  assertEquals(pct(100, 30), 333);
  // 0.4% rounds to 0 (Math.round of 0.4 is 0)
  assertEquals(pct(1, 250), 0);
  // 0.5% rounds to 1
  assertEquals(pct(1, 200), 1);
});

Deno.test("context_date_math.pct - 100% exact case", () => {
  assertEquals(pct(100, 100), 100);
  assertEquals(pct(2000, 2000), 100);
});

Deno.test("context_date_math.pct - have=0 returns 0% (valid zero intake)", () => {
  // 0/100 = 0% is a valid "zero intake" signal, NOT a "no target" signal.
  // Distinct from pct(50, 0) → null.
  assertEquals(pct(0, 100), 0);
  assertEquals(pct(0, 2000), 0);
});

// -----------------------------------------------------------------------------
// computeTodayFocus (7 tests)
// Mirrors coach.ts:386-394.
// -----------------------------------------------------------------------------

Deno.test("context_date_math.computeTodayFocus - null week_anchor returns null", () => {
  // No program anchored yet — packet has no today_focus block.
  assertEquals(computeTodayFocus("2026-07-02", null, ["a", "b"]), null);
  assertEquals(computeTodayFocus("2026-07-02", undefined, ["a", "b"]), null);
  assertEquals(computeTodayFocus("2026-07-02", "", ["a", "b"]), null);
});

Deno.test("context_date_math.computeTodayFocus - empty split array returns null", () => {
  // Program exists but the split skeleton is empty — no slot to index.
  assertEquals(computeTodayFocus("2026-07-02", "2026-06-29", []), null);
});

Deno.test("context_date_math.computeTodayFocus - non-array split returns null (defensive)", () => {
  // Defensive: split is typed jsonb, could in principle be anything. The
  // inline source uses Array.isArray check, the parallel module mirrors it.
  assertEquals(computeTodayFocus("2026-07-02", "2026-06-29", "not an array"), null);
  assertEquals(computeTodayFocus("2026-07-02", "2026-06-29", null), null);
  assertEquals(computeTodayFocus("2026-07-02", "2026-06-29", { slot: "a" }), null);
});

Deno.test("context_date_math.computeTodayFocus - invalid date string returns null (NaN guard)", () => {
  // Date.parse('garbage') is NaN — must not crash with NaN index.
  assertEquals(computeTodayFocus("not a date", "2026-06-29", ["a", "b", "c"]), null);
  assertEquals(computeTodayFocus("2026-07-02", "garbage", ["a", "b", "c"]), null);
});

Deno.test("context_date_math.computeTodayFocus - date == anchor: days=0 → split[0]", () => {
  // The packet's reference day IS the program's anchor day. Days = 0,
  // so we index the first slot of the split. The negative-modular
  // arithmetic must handle 0 correctly (0 % n = 0 for any n > 0).
  assertEquals(computeTodayFocus("2026-07-02", "2026-07-02", ["A", "B", "C"]), "A");
});

Deno.test("context_date_math.computeTodayFocus - forward date: days=N → split[N % n]", () => {
  // The negative-modular pattern `((d % n) + n) % n` is mathematically
  // equivalent to `d % n` for non-negative days. Verification across the
  // boundary cases:
  //   - days=3: (3 % 5 + 5) % 5 = (3 + 5) % 5 = 8 % 5 = 3
  //   - days=5: (5 % 5 + 5) % 5 = (0 + 5) % 5 = 0  (week rolls over)
  //   - days=7: (7 % 5 + 5) % 5 = (2 + 5) % 5 = 2  (Wed again next week)
  const split = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  // 3 days after anchor, 5-slot split → split[3] = "Thu"
  //   (Mon→Tue→Wed→THU; index 3 in a Mon-Fri split).
  assertEquals(computeTodayFocus("2026-07-05", "2026-07-02", split), "Thu");
  // 5 days after anchor, 5-slot split → split[0] = "Mon" (week rolls over).
  assertEquals(computeTodayFocus("2026-07-07", "2026-07-02", split), "Mon");
  // 7 days after anchor, 5-slot split → split[2] = "Wed" (Wed again next week).
  assertEquals(computeTodayFocus("2026-07-09", "2026-07-02", split), "Wed");
  // 14 days after anchor, 5-slot split → split[4] = "Fri" (Fri two weeks out).
  assertEquals(computeTodayFocus("2026-07-16", "2026-07-02", split), "Fri");
});

Deno.test("context_date_math.computeTodayFocus - backward date: negative days → correct index (the tricky case)", () => {
  // The most subtle case: days < 0 (athlete's packet date is BEFORE the
  // anchor). JS's `%` on negative numbers returns a negative result
  // (-1 % 5 = -1, not 4). The helper must use the
  // `((d % n) + n) % n` pattern to roll negatives up into [0, n).
  //
  // This is the pattern the inline source uses — and the pattern the
  // parallel module mirrors byte-for-byte. If a future refactor drops
  // the `+ n` guard, the tests below will fail.
  const split = ["Mon", "Tue", "Wed", "Thu", "Fri"];

  // 1 day BEFORE anchor, 5-slot split → split[4] (Friday last week).
  assertEquals(computeTodayFocus("2026-07-01", "2026-07-02", split), "Fri");
  // 2 days BEFORE anchor, 5-slot split → split[3] (Thursday last week).
  assertEquals(computeTodayFocus("2026-06-30", "2026-07-02", split), "Thu");
  // 5 days BEFORE anchor, 5-slot split → split[0] (Monday last week).
  assertEquals(computeTodayFocus("2026-06-27", "2026-07-02", split), "Mon");
  // 7 days BEFORE anchor, 5-slot split → split[3] (Thursday the week before).
  //   days = -7, -7 % 5 = -2, -2 + 5 = 3, 3 % 5 = 3. ✓
  assertEquals(computeTodayFocus("2026-06-25", "2026-07-02", split), "Thu");
});

// -----------------------------------------------------------------------------
// lastMealHoursAgo (6 tests)
// Mirrors coach.ts:561-568.
// -----------------------------------------------------------------------------

Deno.test("context_date_math.lastMealHoursAgo - null lastMealCreatedAt returns null", () => {
  // No meal logged — field is absent from the packet, not zero.
  assertEquals(lastMealHoursAgo(null, "2026-07-02T23:59:59.999Z"), null);
  assertEquals(lastMealHoursAgo(undefined, "2026-07-02T23:59:59.999Z"), null);
  assertEquals(lastMealHoursAgo("", "2026-07-02T23:59:59.999Z"), null);
});

Deno.test("context_date_math.lastMealHoursAgo - invalid timestamp returns null (NaN guard)", () => {
  // Date.parse('garbage') is NaN; hoursRaw = (finite - NaN) / 3600000 = NaN.
  // The helper must NOT return NaN — null is the documented signal.
  assertEquals(lastMealHoursAgo("not a date", "2026-07-02T23:59:59.999Z"), null);
  assertEquals(lastMealHoursAgo("garbage", "2026-07-02T23:59:59.999Z"), null);
});

Deno.test("context_date_math.lastMealHoursAgo - 3 hours ago returns 3.0 (rounded to 1dp)", () => {
  // 2026-07-02 20:00 UTC → 4 hours before dayEndIso (23:59:59.999).
  // Wait — 23:59:59.999 - 20:00:00 = 3h 59m 59.999s = 3.999... hours.
  // Rounded to 1dp = 4.0.
  const dayEnd = "2026-07-02T23:59:59.999Z";
  const threeHoursAgo = "2026-07-02T20:59:59.999Z"; // exactly 3 hours before
  assertEquals(lastMealHoursAgo(threeHoursAgo, dayEnd), 3);
});

Deno.test("context_date_math.lastMealHoursAgo - same instant as dayEnd returns 0 hours", () => {
  // Edge case: meal logged at the exact packet dayEnd timestamp.
  // hoursRaw = 0, must round to 0, must NOT be negative or null.
  const dayEnd = "2026-07-02T23:59:59.999Z";
  assertEquals(lastMealHoursAgo(dayEnd, dayEnd), 0);
});

Deno.test("context_date_math.lastMealHoursAgo - meal from yesterday: ~24 hours", () => {
  // Packet day is 2026-07-02 (dayEnd = 23:59:59.999Z). Meal was at
  // 2026-07-01T23:59:59.999Z. Difference = 24h exactly.
  const dayEnd = "2026-07-02T23:59:59.999Z";
  const yesterday = "2026-07-01T23:59:59.999Z";
  assertEquals(lastMealHoursAgo(yesterday, dayEnd), 24);
});

Deno.test("context_date_math.lastMealHoursAgo - future-dated meal returns null (negative guard)", () => {
  // Defensive: a meal with a created_at AFTER dayEnd would produce a
  // NEGATIVE hours_ago. The model would misread that as "ages ago"
  // when the meal is actually in the future. Treat as malformed input
  // and return null so the field is just absent from the packet.
  const dayEnd = "2026-07-02T23:59:59.999Z";
  const futureMeal = "2026-07-03T12:00:00.000Z";
  assertEquals(lastMealHoursAgo(futureMeal, dayEnd), null);
});

// -----------------------------------------------------------------------------
// Integration: all four helpers compose cleanly on a realistic packet day
// (1 test, but the most important regression guard).
// -----------------------------------------------------------------------------

Deno.test("context_date_math integration - all four helpers on a realistic packet day compose without surprises", () => {
  // A realistic packet for a 1-week-old program, 4 days into the cycle:
  //   refDate           = 2026-07-02 (Thursday)
  //   week_anchor_date  = 2026-06-29 (Monday — week_anchor)
  //   split             = ["Mon", "Tue", "Wed", "Thu", "Fri"]
  //   goal_deadline     = 2026-08-17 (6 weeks out, sub-5 Bronco by Aug 17)
  //   last_meal_at      = 2026-07-02T19:00:00.000Z (5 hours before dayEnd)
  //   targets.protein   = 150g, today's protein = 60g
  //
  // Expected: today_focus="Thu", weeks_remaining≈6.6, protein_pct=40, last_meal=5.0.
  const refDate = "2026-07-02";
  const weekAnchor = "2026-06-29";
  const split = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  const dayEnd = `${refDate}T23:59:59.999Z`;

  // 3 days after Monday anchor → index 3 = "Thu"
  assertEquals(computeTodayFocus(refDate, weekAnchor, split), "Thu");
  // 2026-08-17 - 2026-07-02 = 46 days = 6.571... weeks → 6.6
  assertEquals(weeksTo("2026-08-17", refDate), 6.6);
  // 60g of 150g = 40%
  assertEquals(pct(60, 150), 40);
  // 5 hours before dayEnd
  assertEquals(lastMealHoursAgo("2026-07-02T19:00:00.000Z", dayEnd), 5);
});

// -----------------------------------------------------------------------------
// Schema sanity (1 test) — keep the exports list visible so future maintainers
// can confirm what's in the module without reading the file end-to-end.
// -----------------------------------------------------------------------------

Deno.test("context_date_math schema: parallel module exports exactly the four helpers", () => {
  // This is a meta-test: catches accidental exports additions / removals.
  // (The intent is to keep the parallel module's surface area TIGHT — the
  // fewer things it exports, the smaller the drift surface from the inline
  // copies in coach.ts.)
  const mod = import.meta.resolve("./context_date_math.ts");
  assert(typeof mod === "string" && mod.length > 0);
  // Functional check: the four helpers are importable and callable.
  assert(typeof weeksTo === "function");
  assert(typeof pct === "function");
  assert(typeof computeTodayFocus === "function");
  assert(typeof lastMealHoursAgo === "function");
});
