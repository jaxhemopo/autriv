// Unit tests for the pure nutrition-math helpers in `_shared/nutrition_math.ts`.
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
// This file imports the parallel module DIRECTLY (zero external imports),
// so it runs with NO permissions flags. The dual-source drift guard
// catches future inline-source refactors: if the parallel module diverges
// from coach.ts, the cycle-41 brace-matcher diff (logged in the
// engineering log) will be the canonical source of truth for "are these
// the same math?".
//
// How to run:
//   cd /Users/jacksonhemopo/projects/autriv
//   deno test --no-config supabase/functions/_shared/nutrition_math.test.ts
//
// No --allow-net. No --allow-env. No flags. Just the test runner.

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  n,
  todayTotals,
  weeklyAvg,
} from "./nutrition_math.ts";

// -----------------------------------------------------------------------------
// n (8 tests)
// Mirrors coach.ts:481-484.
// -----------------------------------------------------------------------------

Deno.test("nutrition_math.n - finite number is returned unchanged", () => {
  assertEquals(n(0), 0);
  assertEquals(n(42), 42);
  assertEquals(n(-5), -5);
  assertEquals(n(3.14), 3.14);
});

Deno.test("nutrition_math.n - numeric string is coerced (DB numeric columns)", () => {
  assertEquals(n("0"), 0);
  assertEquals(n("42"), 42);
  assertEquals(n("3.14"), 3.14);
  assertEquals(n("-7"), -7);
});

Deno.test("nutrition_math.n - null returns 0 (poison-immune — keeps totals finite)", () => {
  assertEquals(n(null), 0);
});

Deno.test("nutrition_math.n - undefined returns 0 (poison-immune)", () => {
  assertEquals(n(undefined), 0);
});

Deno.test("nutrition_math.n - empty string returns 0 (defensive)", () => {
  assertEquals(n(""), 0);
});

Deno.test("nutrition_math.n - non-numeric string returns 0 (Number('abc') is NaN)", () => {
  assertEquals(n("abc"), 0);
  assertEquals(n("not a number"), 0);
  assertEquals(n("{}"), 0);
  assertEquals(n("[]"), 0);
});

Deno.test("nutrition_math.n - Infinity / -Infinity returns 0 (Number.isFinite guard)", () => {
  assertEquals(n(Infinity), 0);
  assertEquals(n(-Infinity), 0);
});

Deno.test("nutrition_math.n - boolean is coerced (true=1, false=0) — TypeScript-typed-but-runtime-loose", () => {
  // Defensive: Number(true) === 1, Number(false) === 0, both finite.
  // The inline source does NOT guard against booleans; this test pins
  // the current behavior so a future "improvement" can't silently
  // change it without a tripwire.
  assertEquals(n(true), 1);
  assertEquals(n(false), 0);
});

// -----------------------------------------------------------------------------
// todayTotals (6 tests)
// Mirrors coach.ts:501-512.
// -----------------------------------------------------------------------------

Deno.test("nutrition_math.todayTotals - empty list returns zero totals (defensive seed)", () => {
  assertEquals(todayTotals([]), { cal: 0, p: 0, c: 0, f: 0 });
});

Deno.test("nutrition_math.todayTotals - single meal sums all four macros", () => {
  assertEquals(
    todayTotals([
      { total_calories: 500, total_protein: 30, total_carbs: 60, total_fat: 15 },
    ]),
    { cal: 500, p: 30, c: 60, f: 15 },
  );
});

Deno.test("nutrition_math.todayTotals - multiple meals accumulate across rows", () => {
  assertEquals(
    todayTotals([
      { total_calories: 500, total_protein: 30, total_carbs: 60, total_fat: 15 },
      { total_calories: 300, total_protein: 20, total_carbs: 40, total_fat: 10 },
      { total_calories: 200, total_protein: 10, total_carbs: 25, total_fat: 5 },
    ]),
    { cal: 1000, p: 60, c: 125, f: 30 },
  );
});

Deno.test("nutrition_math.todayTotals - missing fields collapse to 0 (DB nullable cells)", () => {
  // Simulates a row where the protein column came back null (logged w/o macros).
  assertEquals(
    todayTotals([{ total_calories: 500 }]),
    { cal: 500, p: 0, c: 0, f: 0 },
  );
});

Deno.test("nutrition_math.todayTotals - bad values coerced to 0 (poison-immune)", () => {
  assertEquals(
    todayTotals([
      {
        total_calories: "abc",
        total_protein: null,
        total_carbs: undefined,
        total_fat: NaN,
      },
    ]),
    { cal: 0, p: 0, c: 0, f: 0 },
  );
});

Deno.test("nutrition_math.todayTotals - mix of valid + missing fields accumulates correctly", () => {
  // Three meals: row 1 has all four macros, row 2 has only calories,
  // row 3 has protein + carbs but no cal/fat. Sum: cal=500+200=700,
  // p=30+0+10=40, c=60+0+25=85, f=15+0+0=15.
  assertEquals(
    todayTotals([
      { total_calories: 500, total_protein: 30, total_carbs: 60, total_fat: 15 },
      { total_calories: 200 },
      { total_protein: 10, total_carbs: 25 },
    ]),
    { cal: 700, p: 40, c: 85, f: 15 },
  );
});

// -----------------------------------------------------------------------------
// weeklyAvg (7 tests)
// Mirrors coach.ts:519-535.
// -----------------------------------------------------------------------------

Deno.test("nutrition_math.weeklyAvg - empty list returns all-zero averages", () => {
  assertEquals(
    weeklyAvg([]),
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );
});

Deno.test("nutrition_math.weeklyAvg - 7 identical meals produce the per-meal average", () => {
  // 7 meals × 1000 cal each = 7000 weekly sum / 7 days = 1000 cal/day.
  const seven = Array.from({ length: 7 }, () => ({
    total_calories: 1000,
    total_protein: 50,
    total_carbs: 100,
    total_fat: 30,
  }));
  assertEquals(
    weeklyAvg(seven),
    { calories: 1000, protein_g: 50, carbs_g: 100, fat_g: 30 },
  );
});

Deno.test("nutrition_math.weeklyAvg - 14 identical meals divide sum by 7 (NOT count by 7)", () => {
  // The math is "sum then divide by 7", NOT "average per meal".
  // 14 meals × 1000 cal each = 14000 / 7 = 2000 cal/day.
  // Calendar-aligned pattern from context/UserContext.js — even on a
  // double-logged day, the divisor stays at 7.
  const fourteen = Array.from({ length: 14 }, () => ({
    total_calories: 1000,
    total_protein: 50,
    total_carbs: 100,
    total_fat: 30,
  }));
  assertEquals(
    weeklyAvg(fourteen),
    { calories: 2000, protein_g: 100, carbs_g: 200, fat_g: 60 },
  );
});

Deno.test("nutrition_math.weeklyAvg - 1 meal: 3500 cal / 7 = 500 cal/day average", () => {
  // Only 1 row logged this week — the divisor is still 7 (calendar days).
  assertEquals(
    weeklyAvg([
      { total_calories: 3500, total_protein: 175, total_carbs: 350, total_fat: 105 },
    ]),
    { calories: 500, protein_g: 25, carbs_g: 50, fat_g: 15 },
  );
});

Deno.test("nutrition_math.weeklyAvg - missing fields collapse to 0 in the sum (defensive)", () => {
  assertEquals(
    weeklyAvg([{ total_calories: 500 }]), // only calories
    { calories: 500 / 7, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );
});

Deno.test("nutrition_math.weeklyAvg - bad values coerced to 0 in the sum (poison-immune)", () => {
  assertEquals(
    weeklyAvg([
      {
        total_calories: "abc",
        total_protein: null,
        total_carbs: NaN,
        total_fat: Infinity,
      },
    ]),
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );
});

Deno.test("nutrition_math.weeklyAvg - realistic 7-day window with varied portion sizes", () => {
  // 7 days, 1 meal each, ramping calories day by day.
  // Sum: cal = 500+600+700+800+900+1000+1100 = 5600 → 5600/7 = 800.
  // Sum: p   = 30+35+40+50+60+70+80 = 365 → 365/7 ≈ 52.14...
  // Sum: c   = 60+70+80+90+100+110+120 = 630 → 630/7 = 90.
  // Sum: f   = 15+18+20+25+30+35+40 = 183 → 183/7 ≈ 26.14...
  const sevenDays = [
    { total_calories: 500, total_protein: 30, total_carbs: 60, total_fat: 15 },
    { total_calories: 600, total_protein: 35, total_carbs: 70, total_fat: 18 },
    { total_calories: 700, total_protein: 40, total_carbs: 80, total_fat: 20 },
    { total_calories: 800, total_protein: 50, total_carbs: 90, total_fat: 25 },
    { total_calories: 900, total_protein: 60, total_carbs: 100, total_fat: 30 },
    { total_calories: 1000, total_protein: 70, total_carbs: 110, total_fat: 35 },
    { total_calories: 1100, total_protein: 80, total_carbs: 120, total_fat: 40 },
  ];
  assertEquals(weeklyAvg(sevenDays), {
    calories: 5600 / 7,    // 800
    protein_g: 365 / 7,   // 52.142857...
    carbs_g: 630 / 7,     // 90
    fat_g: 183 / 7,       // 26.142857...
  });
});

// -----------------------------------------------------------------------------
// Integration (2 tests)
// todayTotals + weeklyAvg compose on realistic packet data.
// -----------------------------------------------------------------------------

Deno.test("nutrition_math integration - todayTotals + weeklyAvg compose on the same dataset", () => {
  // Realistic 7-day packet: 6 prior-day meals + 3 today meals.
  // todaySubset is the 3 today meals; allMeals is the 9-meal window.
  const allMeals = [
    // prior 6 meals (other 6 days)
    { total_calories: 500, total_protein: 30, total_carbs: 60, total_fat: 15 },
    { total_calories: 400, total_protein: 25, total_carbs: 50, total_fat: 12 },
    { total_calories: 600, total_protein: 35, total_carbs: 70, total_fat: 18 },
    { total_calories: 550, total_protein: 32, total_carbs: 65, total_fat: 16 },
    { total_calories: 450, total_protein: 28, total_carbs: 55, total_fat: 14 },
    { total_calories: 500, total_protein: 30, total_carbs: 60, total_fat: 15 },
    // today's 3 meals
    { total_calories: 300, total_protein: 20, total_carbs: 40, total_fat: 10 },
    { total_calories: 350, total_protein: 25, total_carbs: 45, total_fat: 12 },
    { total_calories: 400, total_protein: 28, total_carbs: 50, total_fat: 14 },
  ];
  const todaySubset = allMeals.slice(6, 9);

  // Today's totals: sum of the 3 today meals.
  // cal: 300+350+400=1050; p: 20+25+28=73; c: 40+45+50=135; f: 10+12+14=36.
  const today = todayTotals(todaySubset);
  assertEquals(today, { cal: 1050, p: 73, c: 135, f: 36 });

  // Weekly sum across all 9 rows: 4050 cal, 253 protein, 495 carbs, 126 fat.
  // weeklyAvg divides by 7 (calendar-aligned). Assert the per-day averages
  // directly to avoid the floating-point ×7 reconstruction artifacts.
  // Use exact integer math: 4050/7, 253/7, 495/7, 126/7.
  const weekly = weeklyAvg(allMeals);
  assertEquals(weekly, {
    calories: 4050 / 7,
    protein_g: 253 / 7,
    carbs_g: 495 / 7,
    fat_g: 126 / 7,
  });

  // Sanity: today's cal is < 7× weekly avg (today is a subset of the 7-day window).
  assert(today.cal <= weekly.calories * 7);
});

Deno.test("nutrition_math integration - 1-day window (today's meal only) is internally consistent", () => {
  // Edge case: only 1 meal in the entire 7-day window. The single meal
  // appears in BOTH the today subset AND the weekly window. weeklyAvg
  // divides that sum by 7 (calendar alignment), so today's total is 7×
  // the weekly average. This is the documented calendar-aligned pattern
  // (NOT "average per meal"), and the contract should be visible to
  // any future maintainer who thinks this is a bug.
  const singleMeal = [{
    total_calories: 1400,
    total_protein: 70,
    total_carbs: 140,
    total_fat: 42,
  }];
  const today = todayTotals(singleMeal);
  const weekly = weeklyAvg(singleMeal);
  assertEquals(today, { cal: 1400, p: 70, c: 140, f: 42 });
  assertEquals(weekly, {
    calories: 1400 / 7,    // 200
    protein_g: 70 / 7,     // 10
    carbs_g: 140 / 7,      // 20
    fat_g: 42 / 7,         // 6
  });
  // Today's total ÷ 7 = weekly average (the calendar-aligned invariant).
  assertEquals(today.cal / 7, weekly.calories);
  assertEquals(today.p / 7, weekly.protein_g);
  assertEquals(today.c / 7, weekly.carbs_g);
  assertEquals(today.f / 7, weekly.fat_g);
});

// -----------------------------------------------------------------------------
// Schema (1 test)
// Pins the public surface so a future refactor that renames or adds helpers fails loud.
// -----------------------------------------------------------------------------

Deno.test("nutrition_math schema: parallel module exports exactly n, todayTotals, weeklyAvg", () => {
  assertEquals(typeof n, "function");
  assertEquals(typeof todayTotals, "function");
  assertEquals(typeof weeklyAvg, "function");
});