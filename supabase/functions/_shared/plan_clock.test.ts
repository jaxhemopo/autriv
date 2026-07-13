// Tests for _shared/plan_clock.ts.
// Run: deno test --no-config supabase/functions/_shared/plan_clock.test.ts
// No network, no Supabase, no env — pure logic only.

import {
  assert,
  assertEquals,
  assertStrictEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { clockDrift, deriveCurrentWeek, derivePhaseFor } from "./plan_clock.ts";

const TODAY = "2026-07-10T09:00:00.000Z"; // date part: 2026-07-10

// ── deriveCurrentWeek ─────────────────────────────────────────────────────────

Deno.test("deriveCurrentWeek - anchor today ⇒ week 1", () => {
  assertStrictEquals(deriveCurrentWeek("2026-07-10", TODAY, 8), 1);
});

Deno.test("deriveCurrentWeek - days 1..6 after anchor ⇒ still week 1", () => {
  assertStrictEquals(deriveCurrentWeek("2026-07-09", TODAY, 8), 1); // 1 day
  assertStrictEquals(deriveCurrentWeek("2026-07-04", TODAY, 8), 1); // 6 days
});

Deno.test("deriveCurrentWeek - day 7 rolls to week 2, day 13 stays week 2", () => {
  assertStrictEquals(deriveCurrentWeek("2026-07-03", TODAY, 8), 2); // 7 days
  assertStrictEquals(deriveCurrentWeek("2026-06-27", TODAY, 8), 2); // 13 days
});

Deno.test("deriveCurrentWeek - day 14 rolls to week 3", () => {
  assertStrictEquals(deriveCurrentWeek("2026-06-26", TODAY, 8), 3);
});

Deno.test("deriveCurrentWeek - the mission's rot case: 18 days in is week 3, not 1", () => {
  assertStrictEquals(deriveCurrentWeek("2026-06-22", TODAY, 8), 3);
});

Deno.test("deriveCurrentWeek - future anchor clamps to week 1, never 0/negative", () => {
  assertStrictEquals(deriveCurrentWeek("2026-07-11", TODAY, 8), 1);
  assertStrictEquals(deriveCurrentWeek("2026-12-25", TODAY, 8), 1);
});

Deno.test("deriveCurrentWeek - clamps to program length when over-run", () => {
  // 10 weeks past the anchor of an 8-week plan ⇒ held at week 8.
  assertStrictEquals(deriveCurrentWeek("2026-05-01", TODAY, 8), 8);
});

Deno.test("deriveCurrentWeek - null length ⇒ no upper clamp", () => {
  assertStrictEquals(deriveCurrentWeek("2025-12-11", TODAY, null), 31); // 211 days
});

Deno.test("deriveCurrentWeek - garbage length (0, negative, NaN) ⇒ no upper clamp", () => {
  assertStrictEquals(deriveCurrentWeek("2026-05-01", TODAY, 0), 11);
  assertStrictEquals(deriveCurrentWeek("2026-05-01", TODAY, -4), 11);
  assertStrictEquals(deriveCurrentWeek("2026-05-01", TODAY, NaN), 11);
});

Deno.test("deriveCurrentWeek - fractional length truncates before clamping", () => {
  assertStrictEquals(deriveCurrentWeek("2026-05-01", TODAY, 8.9), 8);
});

Deno.test("deriveCurrentWeek - invalid anchor ⇒ null", () => {
  assertStrictEquals(deriveCurrentWeek(null, TODAY, 8), null);
  assertStrictEquals(deriveCurrentWeek("", TODAY, 8), null);
  assertStrictEquals(deriveCurrentWeek("garbage", TODAY, 8), null);
  assertStrictEquals(deriveCurrentWeek("2026-7-1", TODAY, 8), null); // not YYYY-MM-DD
  assertStrictEquals(deriveCurrentWeek("2026-02-30", TODAY, 8), null); // unparseable day
});

Deno.test("deriveCurrentWeek - invalid today ⇒ null", () => {
  assertStrictEquals(deriveCurrentWeek("2026-07-01", "not-a-date", 8), null);
  assertStrictEquals(deriveCurrentWeek("2026-07-01", "", 8), null);
});

Deno.test("deriveCurrentWeek - full ISO timestamps accepted for both dates", () => {
  assertStrictEquals(
    deriveCurrentWeek("2026-07-03T23:59:59.000Z", TODAY, 8),
    2,
  );
});

// ── derivePhaseFor: range mode ────────────────────────────────────────────────

const RANGED = [
  { phase_index: 1, phase_name: "Base", block_intent: "Build capacity", week_start: 1, week_end: 3 },
  { phase_index: 2, phase_name: "Build", block_intent: "Add load", week_start: 4, week_end: 6 },
  { phase_index: 3, phase_name: "Peak", block_intent: "Sharpen", week_start: 7, week_end: 8 },
];

Deno.test("derivePhaseFor - range mode resolves each band", () => {
  assertEquals(derivePhaseFor(1, RANGED), {
    phase_index: 1,
    phase_name: "Base",
    block_intent: "Build capacity",
  });
  assertEquals(derivePhaseFor(3, RANGED)?.phase_name, "Base");
  assertEquals(derivePhaseFor(4, RANGED)?.phase_name, "Build");
  assertEquals(derivePhaseFor(8, RANGED)?.phase_name, "Peak");
});

Deno.test("derivePhaseFor - week past the last range ⇒ last phase (over-run tolerance)", () => {
  assertEquals(derivePhaseFor(12, RANGED)?.phase_name, "Peak");
});

Deno.test("derivePhaseFor - week before the first range ⇒ first phase", () => {
  const late = [
    { phase_name: "Build", week_start: 2, week_end: 5 },
    { phase_name: "Peak", week_start: 6, week_end: 8 },
  ];
  assertEquals(derivePhaseFor(1, late)?.phase_name, "Build");
});

Deno.test("derivePhaseFor - stored phase_index is ignored; result is re-indexed by position", () => {
  const garbageIdx = [
    { phase_index: 99, phase_name: "Base", week_start: 1, week_end: 4 },
    { phase_index: -3, phase_name: "Peak", week_start: 5, week_end: 8 },
  ];
  assertStrictEquals(derivePhaseFor(6, garbageIdx)?.phase_index, 2);
});

Deno.test("derivePhaseFor - range gap resolves to the phase whose start was last passed", () => {
  const gapped = [
    { phase_name: "Base", week_start: 1, week_end: 2 },
    { phase_name: "Peak", week_start: 5, week_end: 8 },
  ];
  assertEquals(derivePhaseFor(3, gapped)?.phase_name, "Base");
});

// ── derivePhaseFor: duration mode (onboarding-plan fallback `weeks` shape) ────

const DURATIONS = [
  { phase_index: 1, phase_name: "Base", block_intent: "", weeks: 3 },
  { phase_index: 2, phase_name: "Build", block_intent: "Add load", weeks: 3 },
  { phase_index: 3, phase_name: "Peak", block_intent: "Sharpen", weeks: 2 },
];

Deno.test("derivePhaseFor - duration mode: cumulative boundaries", () => {
  assertEquals(derivePhaseFor(1, DURATIONS)?.phase_name, "Base");
  assertEquals(derivePhaseFor(3, DURATIONS)?.phase_name, "Base");
  assertEquals(derivePhaseFor(4, DURATIONS)?.phase_name, "Build");
  assertEquals(derivePhaseFor(7, DURATIONS)?.phase_name, "Peak");
});

Deno.test("derivePhaseFor - duration mode: past the total ⇒ last phase", () => {
  assertEquals(derivePhaseFor(9, DURATIONS)?.phase_name, "Peak");
});

Deno.test("derivePhaseFor - empty-string block_intent normalizes to null", () => {
  assertStrictEquals(derivePhaseFor(1, DURATIONS)?.block_intent, null);
});

// ── derivePhaseFor: equal-division fallback ───────────────────────────────────

const BARE = [
  { phase_index: 1, phase_name: "Base", block_intent: "Build capacity" },
  { phase_index: 2, phase_name: "Build" },
  { phase_index: 3, phase_name: "Peak" },
];

Deno.test("derivePhaseFor - equal division: 3 phases over 9 weeks ⇒ 3-week bands", () => {
  assertEquals(derivePhaseFor(1, BARE, 9)?.phase_name, "Base");
  assertEquals(derivePhaseFor(3, BARE, 9)?.phase_name, "Base");
  assertEquals(derivePhaseFor(4, BARE, 9)?.phase_name, "Build");
  assertEquals(derivePhaseFor(9, BARE, 9)?.phase_name, "Peak");
});

Deno.test("derivePhaseFor - equal division handles non-divisible lengths", () => {
  // 8 / 3 = 2.67-week bands: weeks 1-3 Base, 4-6 Build, 7-8 Peak.
  assertEquals(derivePhaseFor(3, BARE, 8)?.phase_name, "Base");
  assertEquals(derivePhaseFor(4, BARE, 8)?.phase_name, "Build");
  assertEquals(derivePhaseFor(6, BARE, 8)?.phase_name, "Build");
  assertEquals(derivePhaseFor(7, BARE, 8)?.phase_name, "Peak");
});

Deno.test("derivePhaseFor - equal division: week past the length ⇒ last phase", () => {
  assertEquals(derivePhaseFor(20, BARE, 9)?.phase_name, "Peak");
});

Deno.test("derivePhaseFor - equal division without a usable length ⇒ null (never guess)", () => {
  assertStrictEquals(derivePhaseFor(2, BARE), null);
  assertStrictEquals(derivePhaseFor(2, BARE, null), null);
  assertStrictEquals(derivePhaseFor(2, BARE, 0), null);
  assertStrictEquals(derivePhaseFor(2, BARE, NaN), null);
});

Deno.test("derivePhaseFor - mixed shapes (only some phases ranged) fall back to equal division", () => {
  const mixed = [
    { phase_name: "Base", week_start: 1, week_end: 4 },
    { phase_name: "Peak" }, // no range ⇒ range mode unavailable
  ];
  assertEquals(derivePhaseFor(6, mixed, 8)?.phase_name, "Peak");
  assertStrictEquals(derivePhaseFor(6, mixed), null); // and no length ⇒ null
});

// ── derivePhaseFor: garbage tolerance ─────────────────────────────────────────

Deno.test("derivePhaseFor - null/invalid week ⇒ null", () => {
  assertStrictEquals(derivePhaseFor(null, RANGED), null);
  assertStrictEquals(derivePhaseFor(NaN, RANGED), null);
  assertStrictEquals(derivePhaseFor(0, RANGED), null);
  assertStrictEquals(derivePhaseFor(-2, RANGED), null);
});

Deno.test("derivePhaseFor - non-array / empty / all-invalid phases ⇒ null", () => {
  assertStrictEquals(derivePhaseFor(1, null), null);
  assertStrictEquals(derivePhaseFor(1, "phases"), null);
  assertStrictEquals(derivePhaseFor(1, { phase_name: "Base" }), null);
  assertStrictEquals(derivePhaseFor(1, []), null);
  assertStrictEquals(derivePhaseFor(1, [null, 42, "x", { block_intent: "no name" }, { phase_name: "   " }]), null);
});

Deno.test("derivePhaseFor - invalid entries are skipped, valid ones still resolve", () => {
  const messy = [
    "garbage",
    { phase_name: "  Base  ", weeks: 4 },
    { phase_name: "", weeks: 99 },
    { phase_name: "Peak", weeks: 4 },
  ];
  const d = derivePhaseFor(6, messy);
  assertEquals(d, { phase_index: 2, phase_name: "Peak", block_intent: null });
});

Deno.test("derivePhaseFor - non-numeric range/weeks values are treated as absent", () => {
  const stringy = [
    { phase_name: "Base", week_start: "1", week_end: "4", weeks: "4" },
    { phase_name: "Peak", week_start: "5", week_end: "8", weeks: "4" },
  ];
  // Neither range nor duration mode qualifies ⇒ equal division over the length.
  assertEquals(derivePhaseFor(7, stringy, 8)?.phase_name, "Peak");
});

Deno.test("derivePhaseFor - fractional currentWeek truncates", () => {
  assertEquals(derivePhaseFor(4.9, RANGED)?.phase_name, "Build");
});

// ── clockDrift ────────────────────────────────────────────────────────────────

Deno.test("clockDrift - stored matches derived ⇒ no write-back", () => {
  assertStrictEquals(clockDrift(3, 2, 3, 2), false);
});

Deno.test("clockDrift - week disagreement ⇒ write-back", () => {
  assert(clockDrift(1, 2, 3, 2));
});

Deno.test("clockDrift - phase disagreement ⇒ write-back", () => {
  assert(clockDrift(3, 1, 3, 2));
});

Deno.test("clockDrift - null derived values never trigger a write", () => {
  assertStrictEquals(clockDrift(1, 1, null, null), false);
  assertStrictEquals(clockDrift(null, null, null, null), false);
  assertStrictEquals(clockDrift(1, 1, 1, null), false); // week agrees, phase underivable
});

Deno.test("clockDrift - null stored + derivable truth ⇒ write-back", () => {
  assert(clockDrift(null, null, 1, 1));
  assert(clockDrift(undefined, 1, 1, 1));
});

Deno.test("clockDrift - mistyped stored values count as drift (write-back normalizes)", () => {
  assert(clockDrift("3", 2, 3, 2));
  assert(clockDrift(3, "2", 3, 2));
});
