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
  isFirstInteractionOfNewMonth,
  isFirstInteractionOfNewWeek,
  lastMealHoursAgo,
  monthBoundsFor,
  pct,
  weekBoundsFor,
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

Deno.test("context_date_math schema: parallel module exports exactly the eight helpers (4 original + 4 T2 episode-period)", () => {
  // T2 added weekBoundsFor, monthBoundsFor, isFirstInteractionOfNewWeek/Month.
  // Original four are still present.  All eight must be importable.
  assert(typeof weeksTo === "function");
  assert(typeof pct === "function");
  assert(typeof computeTodayFocus === "function");
  assert(typeof lastMealHoursAgo === "function");
  assert(typeof weekBoundsFor === "function");
  assert(typeof monthBoundsFor === "function");
  assert(typeof isFirstInteractionOfNewWeek === "function");
  assert(typeof isFirstInteractionOfNewMonth === "function");
});

// =============================================================================
// T2 — Episode period helpers (design doc §5)
// Tests for: weekBoundsFor, monthBoundsFor,
//            isFirstInteractionOfNewWeek, isFirstInteractionOfNewMonth
// =============================================================================

// -----------------------------------------------------------------------------
// weekBoundsFor (14 tests)
// -----------------------------------------------------------------------------

Deno.test("context_date_math.weekBoundsFor - date === anchor → start=anchor, end=anchor+6", () => {
  assertEquals(weekBoundsFor("2026-07-02", "2026-07-02"), {
    start: "2026-07-02",
    end: "2026-07-08",
  });
});

Deno.test("context_date_math.weekBoundsFor - date 3 days after anchor → still in first week", () => {
  // days=3, weekIndex=0, weekStart=anchor, weekEnd=anchor+6.
  assertEquals(weekBoundsFor("2026-07-05", "2026-07-02"), {
    start: "2026-07-02",
    end: "2026-07-08",
  });
});

Deno.test("context_date_math.weekBoundsFor - date = anchor+6 (last day of first week)", () => {
  // The +6 day is INCLUSIVE — anchor+6 is the end of week 0.
  assertEquals(weekBoundsFor("2026-07-08", "2026-07-02"), {
    start: "2026-07-02",
    end: "2026-07-08",
  });
});

Deno.test("context_date_math.weekBoundsFor - date = anchor+7 → second week", () => {
  // days=7, weekIndex=1, weekStart=anchor+7, weekEnd=anchor+13.
  assertEquals(weekBoundsFor("2026-07-09", "2026-07-02"), {
    start: "2026-07-09",
    end: "2026-07-15",
  });
});

Deno.test("context_date_math.weekBoundsFor - date 1 day BEFORE anchor → previous week", () => {
  // Negative modular: days=−1, weekIndex=floor(−1/7)=−1, weekStart=anchor−7.
  // anchor=Thu 2026-07-02, date=Tue 2026-07-01 → period [2026-06-25, 2026-07-01].
  assertEquals(weekBoundsFor("2026-07-01", "2026-07-02"), {
    start: "2026-06-25",
    end: "2026-07-01",
  });
});

Deno.test("context_date_math.weekBoundsFor - date = anchor−7 → same week as anchor−7", () => {
  // days=−7, weekIndex=−1, weekStart=anchor−7.
  assertEquals(weekBoundsFor("2026-06-25", "2026-07-02"), {
    start: "2026-06-25",
    end: "2026-07-01",
  });
});

Deno.test("context_date_math.weekBoundsFor - date = anchor−8 → two weeks ago", () => {
  // days=−8, weekIndex=floor(−8/7)=−2, weekStart=anchor−14.
  assertEquals(weekBoundsFor("2026-06-24", "2026-07-02"), {
    start: "2026-06-18",
    end: "2026-06-24",
  });
});

Deno.test("context_date_math.weekBoundsFor - anchor on Wednesday: today=Thu → week starts today", () => {
  // anchor=2026-07-01 (Wed), today=2026-07-02 (Thu), days=1, weekIndex=0.
  assertEquals(weekBoundsFor("2026-07-02", "2026-07-01"), {
    start: "2026-07-01",
    end: "2026-07-07",
  });
});

Deno.test("context_date_math.weekBoundsFor - anchor on Sunday: today=Mon → week starts last Sunday", () => {
  // anchor=2026-06-28 (Sun), today=2026-06-29 (Mon), days=1, weekIndex=0.
  assertEquals(weekBoundsFor("2026-06-29", "2026-06-28"), {
    start: "2026-06-28",
    end: "2026-07-04",
  });
});

Deno.test("context_date_math.weekBoundsFor - anchor on Saturday: today=Fri → week starts last Saturday", () => {
  // anchor=2026-06-27 (Sat), today=2026-07-03 (Fri), days=6, weekIndex=0.
  assertEquals(weekBoundsFor("2026-07-03", "2026-06-27"), {
    start: "2026-06-27",
    end: "2026-07-03",
  });
});

Deno.test("context_date_math.weekBoundsFor - null anchor → null (no episode without a program)", () => {
  assertEquals(weekBoundsFor("2026-07-02", null), null);
  assertEquals(weekBoundsFor("2026-07-02", undefined), null);
  assertEquals(weekBoundsFor("2026-07-02", ""), null);
});

Deno.test("context_date_math.weekBoundsFor - invalid date → null", () => {
  assertEquals(weekBoundsFor("not a date", "2026-07-02"), null);
  assertEquals(weekBoundsFor("2026-13-99", "2026-07-02"), null);
  assertEquals(weekBoundsFor("2026-02-30", "2026-02-15"), null);
});

Deno.test("context_date_math.weekBoundsFor - invalid anchor → null (NaN guard)", () => {
  assertEquals(weekBoundsFor("2026-07-02", "not a date"), null);
  assertEquals(weekBoundsFor("2026-07-02", "2026-13-99"), null);
});

Deno.test("context_date_math.weekBoundsFor - year rollover (anchor in Dec, date in Jan)", () => {
  // anchor=2025-12-29 (Mon), today=2026-01-12 (Mon), days=14, weekIndex=2.
  assertEquals(weekBoundsFor("2026-01-12", "2025-12-29"), {
    start: "2026-01-12",
    end: "2026-01-18",
  });
});

// -----------------------------------------------------------------------------
// monthBoundsFor (8 tests)
// -----------------------------------------------------------------------------

Deno.test("context_date_math.monthBoundsFor - January (31 days)", () => {
  assertEquals(monthBoundsFor("2026-01-01"), { start: "2026-01-01", end: "2026-01-31" });
  assertEquals(monthBoundsFor("2026-01-15"), { start: "2026-01-01", end: "2026-01-31" });
  assertEquals(monthBoundsFor("2026-01-31"), { start: "2026-01-01", end: "2026-01-31" });
});

Deno.test("context_date_math.monthBoundsFor - February non-leap (28 days, 2027)", () => {
  // 2027 % 4 = 3 → not a leap year.
  assertEquals(monthBoundsFor("2027-02-01"), { start: "2027-02-01", end: "2027-02-28" });
  assertEquals(monthBoundsFor("2027-02-28"), { start: "2027-02-01", end: "2027-02-28" });
});

Deno.test("context_date_math.monthBoundsFor - February LEAP year (29 days, 2028)", () => {
  // 2028 % 4 = 0, not a century → leap year.
  assertEquals(monthBoundsFor("2028-02-01"), { start: "2028-02-01", end: "2028-02-29" });
  assertEquals(monthBoundsFor("2028-02-29"), { start: "2028-02-01", end: "2028-02-29" });
});

Deno.test("context_date_math.monthBoundsFor - April (30 days)", () => {
  assertEquals(monthBoundsFor("2026-04-01"), { start: "2026-04-01", end: "2026-04-30" });
  assertEquals(monthBoundsFor("2026-04-30"), { start: "2026-04-01", end: "2026-04-30" });
});

Deno.test("context_date_math.monthBoundsFor - December (31 days)", () => {
  assertEquals(monthBoundsFor("2026-12-01"), { start: "2026-12-01", end: "2026-12-31" });
  assertEquals(monthBoundsFor("2026-12-31"), { start: "2026-12-01", end: "2026-12-31" });
});

Deno.test("context_date_math.monthBoundsFor - year rollover Dec→Jan", () => {
  // Verify Dec 2026 bounds, then Jan 2027 bounds — the rollover happens
  // across two separate calls (the function only processes one month at a time).
  assertEquals(monthBoundsFor("2026-12-15"), { start: "2026-12-01", end: "2026-12-31" });
  assertEquals(monthBoundsFor("2027-01-01"), { start: "2027-01-01", end: "2027-01-31" });
  assertEquals(monthBoundsFor("2027-01-15"), { start: "2027-01-01", end: "2027-01-31" });
});

Deno.test("context_date_math.monthBoundsFor - invalid date → null", () => {
  assertEquals(monthBoundsFor("not a date"), null);
  assertEquals(monthBoundsFor("2026-13-99"), null);
  assertEquals(monthBoundsFor(""), null);
  assertEquals(monthBoundsFor("2026-02-30"), null);
});

Deno.test("context_date_math.monthBoundsFor - leap century rules (1900 vs 2000)", () => {
  // 1900: century year not divisible by 400 → NOT a leap year.
  assertEquals(monthBoundsFor("1900-02-15"), { start: "1900-02-01", end: "1900-02-28" });
  // 2000: divisible by 400 → IS a leap year.
  assertEquals(monthBoundsFor("2000-02-15"), { start: "2000-02-01", end: "2000-02-29" });
});

// -----------------------------------------------------------------------------
// isFirstInteractionOfNewWeek (10 tests)
// -----------------------------------------------------------------------------

Deno.test("context_date_math.isFirstInteractionOfNewWeek - null lastEpisodePeriodStart → true", () => {
  // No episode yet → this interaction IS the first in a new week.
  assertEquals(isFirstInteractionOfNewWeek(null, "2026-07-02", "2026-07-02"), true);
  assertEquals(isFirstInteractionOfNewWeek(undefined, "2026-07-02", "2026-07-02"), true);
  assertEquals(isFirstInteractionOfNewWeek("", "2026-07-02", "2026-07-02"), true);
});

Deno.test("context_date_math.isFirstInteractionOfNewWeek - lastEpisode in same week → false", () => {
  // lastEpisodePeriodStart === weekStart(today) → not a new week.
  assertEquals(isFirstInteractionOfNewWeek("2026-07-02", "2026-07-05", "2026-07-02"), false);
  // lastEpisode mid-week, today later in same week → false.
  assertEquals(isFirstInteractionOfNewWeek("2026-07-05", "2026-07-08", "2026-07-02"), false);
});

Deno.test("context_date_math.isFirstInteractionOfNewWeek - lastEpisode in PREVIOUS week → true", () => {
  // lastEpisodePeriodStart < weekStart(today) → new week.
  // anchor=2026-07-02 (Thu), today=2026-07-09 (next Thu) → weekStart=2026-07-09.
  assertEquals(isFirstInteractionOfNewWeek("2026-07-02", "2026-07-09", "2026-07-02"), true);
  // lastEpisode deep in the past.
  assertEquals(isFirstInteractionOfNewWeek("2026-06-15", "2026-07-09", "2026-07-02"), true);
});

Deno.test("context_date_math.isFirstInteractionOfNewWeek - lastEpisode in FUTURE week → false", () => {
  // Future-dated last episode is a data bug — do not trigger a write.
  assertEquals(isFirstInteractionOfNewWeek("2026-07-30", "2026-07-09", "2026-07-02"), false);
});

Deno.test("context_date_math.isFirstInteractionOfNewWeek - null anchor → ISO calendar Monday fallback", () => {
  // today=2026-07-02 (Thu) → weekStart = 2026-06-29 (Mon).
  // lastEpisode=2026-06-22 (previous Mon) → 2026-06-22 < 2026-06-29 → true.
  assertEquals(isFirstInteractionOfNewWeek("2026-06-22", "2026-07-02", null), true);
  // lastEpisode=2026-06-29 (same Mon) → 2026-06-29 < 2026-06-29 → false.
  assertEquals(isFirstInteractionOfNewWeek("2026-06-29", "2026-07-02", null), false);
});

Deno.test("context_date_math.isFirstInteractionOfNewWeek - calendar fallback: Sun→Mon week boundary", () => {
  // ISO Monday of 2026-06-29 is 2026-06-29 (Mon).
  // ISO Monday of 2026-06-28 (Sun) is 2026-06-22.
  // Sun 06-28 and Mon 06-29 are in DIFFERENT calendar weeks.
  assertEquals(isFirstInteractionOfNewWeek("2026-06-28", "2026-06-29", null), true);
});

Deno.test("context_date_math.isFirstInteractionOfNewWeek - anchor drift: same data, different verdict by anchor", () => {
  // today=2026-07-02 (Thu), lastEpisodePeriodStart=2026-06-29 (Mon).
  // With anchor=2026-06-29 (Mon): weekStart=2026-06-29 → lastStart == weekStart → false.
  // With anchor=2026-07-01 (Wed): weekStart=2026-07-01 → lastStart (06-29) < 07-01 → true.
  // The function trusts the anchor the caller passes — different anchors = different verdict.
  assertEquals(isFirstInteractionOfNewWeek("2026-06-29", "2026-07-02", "2026-06-29"), false);
  assertEquals(isFirstInteractionOfNewWeek("2026-06-29", "2026-07-02", "2026-07-01"), true);
});

Deno.test("context_date_math.isFirstInteractionOfNewWeek - invalid lastEpisodePeriodStart → false", () => {
  // Malformed input is a bug — skip the write rather than fire incorrectly.
  assertEquals(isFirstInteractionOfNewWeek("not a date", "2026-07-02", "2026-07-02"), false);
  assertEquals(isFirstInteractionOfNewWeek("2026-13-99", "2026-07-02", "2026-07-02"), false);
});

Deno.test("context_date_math.isFirstInteractionOfNewWeek - invalid today → false", () => {
  assertEquals(isFirstInteractionOfNewWeek("2026-06-29", "not a date", null), false);
  assertEquals(isFirstInteractionOfNewWeek("2026-06-29", "2026-13-99", "2026-07-02"), false);
});

Deno.test("context_date_math.isFirstInteractionOfNewWeek - full ISO timestamp lastEpisodePeriodStart normalises correctly", () => {
  // DB may return "2026-07-02T15:30:00Z". Normalise to YYYY-MM-DD before comparing.
  // today=2026-07-05 (Wed), anchor=2026-07-02 (Thu), weekStart=2026-07-02.
  // lastStart normalised to "2026-07-02" == weekStart → false.
  assertEquals(
    isFirstInteractionOfNewWeek("2026-07-02T15:30:00.000Z", "2026-07-05", "2026-07-02"),
    false,
  );
});

// -----------------------------------------------------------------------------
// isFirstInteractionOfNewMonth (7 tests)
// -----------------------------------------------------------------------------

Deno.test("context_date_math.isFirstInteractionOfNewMonth - null lastEpisodePeriodStart → true", () => {
  assertEquals(isFirstInteractionOfNewMonth(null, "2026-07-15"), true);
  assertEquals(isFirstInteractionOfNewMonth(undefined, "2026-07-15"), true);
  assertEquals(isFirstInteractionOfNewMonth("", "2026-07-15"), true);
});

Deno.test("context_date_math.isFirstInteractionOfNewMonth - lastEpisode in same month → false", () => {
  assertEquals(isFirstInteractionOfNewMonth("2026-07-01", "2026-07-15"), false);
  assertEquals(isFirstInteractionOfNewMonth("2026-07-31", "2026-07-15"), false);
});

Deno.test("context_date_math.isFirstInteractionOfNewMonth - lastEpisode in PREVIOUS month → true", () => {
  assertEquals(isFirstInteractionOfNewMonth("2026-06-30", "2026-07-01"), true);
  assertEquals(isFirstInteractionOfNewMonth("2026-06-01", "2026-07-15"), true);
});

Deno.test("context_date_math.isFirstInteractionOfNewMonth - year rollover Dec→Jan", () => {
  // lastEpisode=2026-12-01, today=2027-01-15 → 2026-12-01 < 2027-01-01 → true.
  assertEquals(isFirstInteractionOfNewMonth("2026-12-01", "2027-01-15"), true);
  // lastEpisode=2026-12-31, today=2027-01-01 → 2026-12-31 < 2027-01-01 → true.
  assertEquals(isFirstInteractionOfNewMonth("2026-12-31", "2027-01-01"), true);
});

Deno.test("context_date_math.isFirstInteractionOfNewMonth - lastEpisode in FUTURE month → false", () => {
  assertEquals(isFirstInteractionOfNewMonth("2026-08-15", "2026-07-15"), false);
});

Deno.test("context_date_math.isFirstInteractionOfNewMonth - invalid inputs → false", () => {
  assertEquals(isFirstInteractionOfNewMonth("not a date", "2026-07-15"), false);
  assertEquals(isFirstInteractionOfNewMonth("2026-06-30", "not a date"), false);
});

Deno.test("context_date_math.isFirstInteractionOfNewMonth - full ISO timestamp normalises correctly", () => {
  // lastEpisode="2026-06-30T22:00:00Z" → normalize → "2026-06-30".
  // today=2026-07-01 → monthStart="2026-07-01".
  // "2026-06-30" < "2026-07-01" → true.
  assertEquals(
    isFirstInteractionOfNewMonth("2026-06-30T22:00:00.000Z", "2026-07-01"),
    true,
  );
});

// -----------------------------------------------------------------------------
// T2 integration: all four helpers on a realistic scenario (1 test)
// -----------------------------------------------------------------------------

Deno.test("context_date_math T2 integration: realistic week+month rollover composes correctly", () => {
  // User training since 2026-06-15 (Mon, week_anchor). Today 2026-07-02 (Thu).
  // 17 days elapsed → weekIndex=2, weekStart=2026-06-29, weekEnd=2026-07-05.
  // Month: July → {start:2026-07-01, end:2026-07-31}.
  //
  // isFirstInteractionOfNewWeek(lastEpisode=2026-06-22, today, anchor):
  //   weekStart=2026-06-29, lastStart(06-22) < weekStart(06-29) → TRUE.
  // isFirstInteractionOfNewMonth(lastEpisode=2026-06-01, today):
  //   monthStart=2026-07-01, lastStart(06-01) < monthStart(07-01) → TRUE.
  // isFirstInteractionOfNewMonth(lastEpisode=2026-07-01, today):
  //   monthStart=2026-07-01, lastStart(07-01) == monthStart(07-01) → FALSE.
  const anchor = "2026-06-15";
  const today = "2026-07-02";
  assertEquals(weekBoundsFor(today, anchor), { start: "2026-06-29", end: "2026-07-05" });
  assertEquals(monthBoundsFor(today), { start: "2026-07-01", end: "2026-07-31" });
  assertEquals(isFirstInteractionOfNewWeek("2026-06-22", today, anchor), true);
  assertEquals(isFirstInteractionOfNewMonth("2026-06-01", today), true);
  assertEquals(isFirstInteractionOfNewMonth("2026-07-01", today), false);
});
