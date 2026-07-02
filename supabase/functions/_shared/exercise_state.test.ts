// Unit tests for the pure `foldLoggedIntoState` helper in
// `_shared/exercise_state.ts`.
//
// T1 (memory-map design doc §4): the fold takes one completed card's
// `logged` entry and produces the next `agent_exercise_state` row. This
// file exercises every shape variant the production path can emit and
// every idempotence / boundary case the brief calls out.
//
// How to run:
//   cd /Users/jacksonhemopo/projects/autriv
//   deno test --no-config supabase/functions/_shared/exercise_state.test.ts
//
// No --allow-net. No --allow-env. No flags. Just the test runner.
//
// What this file DOES NOT test (those live in the edge-function runtime):
//   - The full upsert path into agent_exercise_state (Supabase-coupled)
//   - The lazy backfill fold that walks agent_workout_cards history
//
// What this file DOES test:
//   - summaryFromLogged: scalar / object / array of 0/1/2/3+ sets / null /
//     garbage / mixed (heaviest set wins)
//   - weightOf: number, string with units, missing, nested, NaN guard
//   - isValidDate: empty, garbage, invalid calendar (Feb 30), YYYY-MM-DD,
//     ISO timestamp, null
//   - annotateWithDate: object / array / scalar / null
//   - foldLoggedIntoState: bootstrap, same-day idempotence, new-day shift,
//     best update on heavier, best preserve on lighter, weight-as-string,
//     garbage in (no shift), invalid date (no shift), display_name refresh
//     on rename, sessions_count increment, prev_logged shift

import {
  assert,
  assertEquals,
  assertNotStrictEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  annotateWithDate,
  compareExerciseState,
  foldLoggedIntoState,
  isValidDate,
  summaryFromLogged,
  weightOf,
  type ExerciseState,
} from "./exercise_state.ts";

// -----------------------------------------------------------------------------
// summaryFromLogged (8 tests)
// -----------------------------------------------------------------------------

Deno.test("exercise_state.summaryFromLogged - null returns null", () => {
  assertEquals(summaryFromLogged(null), null);
  assertEquals(summaryFromLogged(undefined), null);
});

Deno.test("exercise_state.summaryFromLogged - scalar non-array passes through unchanged", () => {
  // Object summary: the common case for older cards.
  const obj = { top_weight: 18, reps: 8, felt: "easy" };
  assertEquals(summaryFromLogged(obj), obj);
  // Scalar/primitive shapes (defensive — the field is jsonb).
  assertEquals(summaryFromLogged(42), 42);
  assertEquals(summaryFromLogged("warmup"), "warmup");
});

Deno.test("exercise_state.summaryFromLogged - empty array returns null (defensive)", () => {
  // Empty array = "logged was set but had no entries"; treat as no-op.
  assertEquals(summaryFromLogged([]), null);
});

Deno.test("exercise_state.summaryFromLogged - single-element array returns that entry", () => {
  const entry = { top_weight: 20, reps: 5 };
  assertEquals(summaryFromLogged([entry]), entry);
});

Deno.test("exercise_state.summaryFromLogged - two-element array is preserved as-is", () => {
  // Mirrors summarizeLogged: the [first, last] shape the packet uses.
  const first = { top_weight: 12, reps: 10 };
  const last = { top_weight: 18, reps: 8 };
  const result = summaryFromLogged([first, last]);
  assertEquals(result, [first, last]);
  // Critical: a 2-set session must NOT be reduced to a single heaviest — the
  // [first, last] pair carries the "you warmed up then pushed" signal that
  // matters for context, and the brief says use summarizeLogged's shape
  // variance as the reference.
});

Deno.test("exercise_state.summaryFromLogged - 3+ set array picks the heaviest set", () => {
  // The signature divergence from summarizeLogged: state wants the heaviest
  // set ("18kg up from 16kg" comes from the heaviest work, not the warmup).
  const sets = [
    { top_weight: 12, reps: 10 }, // warmup
    { top_weight: 16, reps: 8 },
    { top_weight: 18, reps: 6 },  // top set — winner
    { top_weight: 15, reps: 8 },  // backoff
  ];
  assertEquals(summaryFromLogged(sets), sets[2]);
});

Deno.test("exercise_state.summaryFromLogged - ties go to the earlier index (stable)", () => {
  // Three sets, the heaviest at index 1 with the same weight as another
  // later set: the EARLIER index wins (deterministic for the regression
  // harness). Note: length-2 arrays are preserved as-is (separate test);
  // this exercises the 3+ heaviest-pick branch.
  const sets = [
    { top_weight: 18, reps: 8 }, // earlier — winner on tie
    { top_weight: 18, reps: 6 },
    { top_weight: 18, reps: 5 },
  ];
  assertEquals(summaryFromLogged(sets), sets[0]);
});

Deno.test("exercise_state.summaryFromLogged - array with no weight fields falls back to last entry", () => {
  // All bodyweight / no weight field — pick the last (most recent work).
  const sets = [
    { reps: 12, felt: "warm" },
    { reps: 10, felt: "ok" },
    { reps: 8, felt: "tired" },
  ];
  assertEquals(summaryFromLogged(sets), sets[2]);
});

// -----------------------------------------------------------------------------
// weightOf (8 tests)
// -----------------------------------------------------------------------------

Deno.test("exercise_state.weightOf - plain number returns the number", () => {
  assertEquals(weightOf(18), 18);
  assertEquals(weightOf(0), 0); // 0 is a valid "no added weight" signal
  assertEquals(weightOf(18.5), 18.5);
});

Deno.test("exercise_state.weightOf - non-finite number returns null", () => {
  assertEquals(weightOf(NaN), null);
  assertEquals(weightOf(Infinity), null);
  assertEquals(weightOf(-Infinity), null);
});

Deno.test("exercise_state.weightOf - string with units parses the leading number", () => {
  assertEquals(weightOf("18kg"), 18);
  assertEquals(weightOf("18 kg"), 18);
  assertEquals(weightOf("18.5kg"), 18.5);
  assertEquals(weightOf("~20kg"), 20); // "approximately" prefix
  assertEquals(weightOf("100 lb"), 100); // unit-agnostic
});

Deno.test("exercise_state.weightOf - string with no digits returns null", () => {
  assertEquals(weightOf("bodyweight"), null);
  assertEquals(weightOf(""), null);
  assertEquals(weightOf("kg"), null);
});

Deno.test("exercise_state.weightOf - object scans canonical keys in priority order", () => {
  // top_weight wins when present (most specific).
  assertEquals(weightOf({ top_weight: 20, weight: 10, kg: 5 }), 20);
  // weight wins when top_weight is absent.
  assertEquals(weightOf({ weight: 15, kg: 5 }), 15);
  // load_kg as fallback.
  assertEquals(weightOf({ load_kg: 12 }), 12);
  // weight_kg fallback.
  assertEquals(weightOf({ weight_kg: 8 }), 8);
  // kg as final fallback.
  assertEquals(weightOf({ kg: 6 }), 6);
});

Deno.test("exercise_state.weightOf - object with no recognized keys returns null", () => {
  assertEquals(weightOf({ reps: 10, felt: "easy" }), null);
  assertEquals(weightOf({}), null);
});

Deno.test("exercise_state.weightOf - null/undefined/non-object returns null", () => {
  assertEquals(weightOf(null), null);
  assertEquals(weightOf(undefined), null);
  assertEquals(weightOf(true), null);
  // Arrays are objects but aren't entries — treat as non-entries.
  assertEquals(weightOf([{ top_weight: 18 }]), null);
});

Deno.test("exercise_state.weightOf - nested object with weight key", () => {
  // Defensive: a future logged shape might wrap the weight in a sub-object.
  // For now we don't recurse — weightOf is intentionally shallow, matching
  // the flat-entry convention.
  assertEquals(weightOf({ top_weight: { value: 20 } }), null);
});

// -----------------------------------------------------------------------------
// isValidDate (6 tests)
// -----------------------------------------------------------------------------

Deno.test("exercise_state.isValidDate - YYYY-MM-DD passes", () => {
  assertEquals(isValidDate("2026-07-02"), true);
  assertEquals(isValidDate("2025-12-31"), true);
  assertEquals(isValidDate("2024-02-29"), true); // leap year
});

Deno.test("exercise_state.isValidDate - invalid calendar dates fail (Feb 30 → false)", () => {
  // JS Date constructor rolls overflow silently — isValidDate must catch.
  assertEquals(isValidDate("2026-02-30"), false);
  assertEquals(isValidDate("2026-13-01"), false);
  assertEquals(isValidDate("2026-04-31"), false);
});

Deno.test("exercise_state.isValidDate - empty/null/garbage fails", () => {
  assertEquals(isValidDate(""), false);
  assertEquals(isValidDate(null), false);
  assertEquals(isValidDate(undefined), false);
  assertEquals(isValidDate(20260702), false);
  assertEquals(isValidDate("not a date"), false);
  assertEquals(isValidDate({}), false);
});

Deno.test("exercise_state.isValidDate - non-leap-year Feb 29 fails", () => {
  assertEquals(isValidDate("2025-02-29"), false);
  assertEquals(isValidDate("2026-02-29"), false);
});

Deno.test("exercise_state.isValidDate - ISO timestamp with time passes (prefix matches)", () => {
  // ISO with time is acceptable for same-day idempotence — Date.parse
  // returns midnight UTC of that day for the YYYY-MM-DD prefix.
  assertEquals(isValidDate("2026-07-02T00:00:00Z"), true);
  assertEquals(isValidDate("2026-07-02T23:59:59.999Z"), true);
});

Deno.test("exercise_state.isValidDate - malformed but parseable string fails prefix check", () => {
  // Date.parse is permissive — "Sat Jul 02 2026" parses to a valid time.
  // Our prefix regex requires YYYY-MM-DD at the start, so non-ISO formats
  // fail even when Date.parse would accept them.
  assertEquals(isValidDate("Sat Jul 02 2026"), false);
});

// -----------------------------------------------------------------------------
// annotateWithDate (3 tests)
// -----------------------------------------------------------------------------

Deno.test("exercise_state.annotateWithDate - object entry gets a date field", () => {
  const entry = { top_weight: 20, reps: 5 };
  const result = annotateWithDate(entry, "2026-06-15") as Record<string, unknown>;
  assertEquals(result.top_weight, 20);
  assertEquals(result.reps, 5);
  assertEquals(result.date, "2026-06-15");
  // Returns a NEW object — never mutates the input.
  assertNotStrictEquals(result, entry);
});

Deno.test("exercise_state.annotateWithDate - non-object entries pass through unchanged", () => {
  // null → null, scalar → scalar, array → array. No annotation possible.
  assertEquals(annotateWithDate(null, "2026-07-02"), null);
  assertEquals(annotateWithDate(42, "2026-07-02"), 42);
  assertEquals(annotateWithDate("warmup", "2026-07-02"), "warmup");
  const arr = [{ top_weight: 18 }];
  assertEquals(annotateWithDate(arr, "2026-07-02"), arr);
});

Deno.test("exercise_state.annotateWithDate - overwrites any existing date field", () => {
  // The brief doesn't promise that entries come without a date; be defensive.
  const entry = { top_weight: 20, date: "wrong" };
  const result = annotateWithDate(entry, "2026-06-15") as Record<string, unknown>;
  assertEquals(result.date, "2026-06-15");
});

// -----------------------------------------------------------------------------
// foldLoggedIntoState — bootstrap (4 tests)
// -----------------------------------------------------------------------------

Deno.test("exercise_state.foldLoggedIntoState - bootstrap from null with object summary", () => {
  const logged = { top_weight: 18, reps: 8, felt: "easy" };
  const result = foldLoggedIntoState(null, logged, "Incline DB Press", "2026-07-02");

  assertEquals(result.last_logged, logged);
  assertEquals(result.prev_logged, null);
  // best gets the entry annotated with the date (so packet can render "best 18kg (2026-07-02)").
  const best = result.best_logged as Record<string, unknown>;
  assertEquals(best.top_weight, 18);
  assertEquals(best.date, "2026-07-02");
  assertEquals(result.sessions_count, 1);
  assertEquals(result.last_seen_date, "2026-07-02");
  assertEquals(result.display_name, "Incline DB Press");
});

Deno.test("exercise_state.foldLoggedIntoState - bootstrap from null with array summary picks heaviest", () => {
  const sets = [
    { top_weight: 12, reps: 10 },
    { top_weight: 18, reps: 6 },
    { top_weight: 16, reps: 8 },
  ];
  const result = foldLoggedIntoState(null, sets, "Incline DB Press", "2026-07-02");
  assertEquals(result.last_logged, sets[1]); // the 18kg set
  assertEquals(result.sessions_count, 1);
});

Deno.test("exercise_state.foldLoggedIntoState - bootstrap with null logged = empty state", () => {
  // Garbage/null logged shouldn't claim a session happened.
  const result = foldLoggedIntoState(null, null, "Some Exercise", "2026-07-02");
  assertEquals(result.last_logged, null);
  assertEquals(result.prev_logged, null);
  assertEquals(result.best_logged, null);
  assertEquals(result.sessions_count, 0);
  assertEquals(result.last_seen_date, null);
  assertEquals(result.display_name, "Some Exercise");
});

Deno.test("exercise_state.foldLoggedIntoState - bootstrap with invalid date = empty state", () => {
  // Invalid date AND null logged → empty state. Best stays null because we
  // can't annotate a non-existent best with a date that won't parse.
  const result = foldLoggedIntoState(null, { top_weight: 18 }, "X", "garbage");
  assertEquals(result.best_logged, null);
  assertEquals(result.last_seen_date, null);
  assertEquals(result.sessions_count, 0);
  // last_logged is still the summary itself — only best/date/count are guarded.
  assertEquals(result.last_logged, { top_weight: 18 });
});

// -----------------------------------------------------------------------------
// foldLoggedIntoState — same-day idempotence (5 tests)
// -----------------------------------------------------------------------------

Deno.test("exercise_state.foldLoggedIntoState - same-day re-completion does NOT bump sessions_count", () => {
  // Start with a real session, re-fold on the same date with different logged.
  const prev: ExerciseState = {
    last_logged: { top_weight: 18, reps: 8 },
    prev_logged: { top_weight: 16, reps: 8 },
    best_logged: { top_weight: 18, reps: 8, date: "2026-06-30" },
    sessions_count: 14,
    last_seen_date: "2026-06-30",
    display_name: "Incline DB Press",
  };
  const newLogged = { top_weight: 18, reps: 9 }; // edited post-completion
  const result = foldLoggedIntoState(prev, newLogged, "Incline DB Press", "2026-06-30");

  assertEquals(result.sessions_count, 14); // UNCHANGED — idempotent
  assertEquals(result.last_logged, newLogged); // refreshed
  assertEquals(result.prev_logged, { top_weight: 16, reps: 8 }); // UNCHANGED
  assertEquals(result.best_logged, { top_weight: 18, reps: 8, date: "2026-06-30" }); // UNCHANGED
  assertEquals(result.last_seen_date, "2026-06-30");
});

Deno.test("exercise_state.foldLoggedIntoState - same-day refresh updates display_name on rename", () => {
  const prev: ExerciseState = {
    last_logged: { top_weight: 18, reps: 8 },
    prev_logged: null,
    best_logged: { top_weight: 18, date: "2026-06-30" },
    sessions_count: 1,
    last_seen_date: "2026-06-30",
    display_name: "Incline DB",
  };
  const result = foldLoggedIntoState(prev, { top_weight: 18 }, "Incline DB Press", "2026-06-30");
  assertEquals(result.display_name, "Incline DB Press");
  assertEquals(result.sessions_count, 1); // unchanged
});

Deno.test("exercise_state.foldLoggedIntoState - same-day refresh with null logged preserves last_logged", () => {
  // The new fold had garbage logged but the prev day was real. Refresh the
  // display_name (if changed) but don't blank out last_logged.
  const prev: ExerciseState = {
    last_logged: { top_weight: 18, reps: 8 },
    prev_logged: null,
    best_logged: { top_weight: 18, date: "2026-06-30" },
    sessions_count: 14,
    last_seen_date: "2026-06-30",
    display_name: "Incline DB Press",
  };
  const result = foldLoggedIntoState(prev, null, "Incline DB Press", "2026-06-30");
  assertEquals(result.last_logged, { top_weight: 18, reps: 8 }); // preserved
  assertEquals(result.sessions_count, 14);
});

Deno.test("exercise_state.foldLoggedIntoState - same-day refresh with HEAVIER logged does NOT bump best", () => {
  // Per the brief: "idempotence by date" — same physiological session, no
  // PR bump even if the new logged reads higher. (A real PR is a different day.)
  const prev: ExerciseState = {
    last_logged: { top_weight: 18, reps: 8 },
    prev_logged: null,
    best_logged: { top_weight: 18, reps: 8, date: "2026-06-30" },
    sessions_count: 14,
    last_seen_date: "2026-06-30",
    display_name: "Incline DB Press",
  };
  const result = foldLoggedIntoState(
    prev,
    { top_weight: 22, reps: 3 },
    "Incline DB Press",
    "2026-06-30",
  );
  assertEquals(result.last_logged, { top_weight: 22, reps: 3 }); // refreshed
  // best stays the original 18kg — this is the same day, not a new PR.
  assertEquals(result.best_logged, { top_weight: 18, reps: 8, date: "2026-06-30" });
});

Deno.test("exercise_state.foldLoggedIntoState - same-day refresh when prev was bootstrapped empty bumps sessions_count to 1", () => {
  // Edge: prev was bootstrapped with garbage logged (count=0, last_seen_date set).
  // A real fold on the same date should claim that session (count: 0 → 1),
  // not be treated as idempotent re-completion (which would leave it at 0).
  const prev: ExerciseState = {
    last_logged: null,
    prev_logged: null,
    best_logged: null,
    sessions_count: 0,
    last_seen_date: "2026-06-30",
    display_name: "Incline DB Press",
  };
  const result = foldLoggedIntoState(
    prev,
    { top_weight: 18, reps: 8 },
    "Incline DB Press",
    "2026-06-30",
  );
  assertEquals(result.sessions_count, 1);
  assertEquals(result.last_logged, { top_weight: 18, reps: 8 });
});

// -----------------------------------------------------------------------------
// foldLoggedIntoState — new-day shift (8 tests)
// -----------------------------------------------------------------------------

Deno.test("exercise_state.foldLoggedIntoState - new day shifts last → prev and increments count", () => {
  const prev: ExerciseState = {
    last_logged: { top_weight: 16, reps: 8 },
    prev_logged: { top_weight: 14, reps: 8 },
    best_logged: { top_weight: 16, reps: 8, date: "2026-06-25" },
    sessions_count: 13,
    last_seen_date: "2026-06-25",
    display_name: "Incline DB Press",
  };
  const result = foldLoggedIntoState(prev, { top_weight: 18, reps: 8 }, "Incline DB Press", "2026-06-30");
  assertEquals(result.last_logged, { top_weight: 18, reps: 8 });
  assertEquals(result.prev_logged, { top_weight: 16, reps: 8 }); // shifted
  assertEquals(result.sessions_count, 14);
  assertEquals(result.last_seen_date, "2026-06-30");
  assertEquals(result.display_name, "Incline DB Press");
});

Deno.test("exercise_state.foldLoggedIntoState - new day updates best when heavier", () => {
  const prev: ExerciseState = {
    last_logged: { top_weight: 16, reps: 8 },
    prev_logged: null,
    best_logged: { top_weight: 16, reps: 8, date: "2026-06-25" },
    sessions_count: 1,
    last_seen_date: "2026-06-25",
    display_name: "Incline DB Press",
  };
  const result = foldLoggedIntoState(prev, { top_weight: 18, reps: 6 }, "Incline DB Press", "2026-06-30");
  const best = result.best_logged as Record<string, unknown>;
  assertEquals(best.top_weight, 18);
  assertEquals(best.date, "2026-06-30"); // annotation updated
});

Deno.test("exercise_state.foldLoggedIntoState - new day does NOT update best when lighter", () => {
  const prev: ExerciseState = {
    last_logged: { top_weight: 20, reps: 5 },
    prev_logged: null,
    best_logged: { top_weight: 20, reps: 5, date: "2026-06-25" },
    sessions_count: 1,
    last_seen_date: "2026-06-25",
    display_name: "Incline DB Press",
  };
  const result = foldLoggedIntoState(prev, { top_weight: 16, reps: 8 }, "Incline DB Press", "2026-06-30");
  // Best stays the original — lighter doesn't bump.
  assertEquals(result.best_logged, { top_weight: 20, reps: 5, date: "2026-06-25" });
});

Deno.test("exercise_state.foldLoggedIntoState - new day does NOT update best on a tie", () => {
  // Tie is not a PR — preserve the original (with its original date).
  const prev: ExerciseState = {
    last_logged: { top_weight: 18, reps: 8 },
    prev_logged: null,
    best_logged: { top_weight: 18, reps: 8, date: "2026-06-25" },
    sessions_count: 1,
    last_seen_date: "2026-06-25",
    display_name: "Incline DB Press",
  };
  const result = foldLoggedIntoState(prev, { top_weight: 18, reps: 6 }, "Incline DB Press", "2026-06-30");
  assertEquals(result.best_logged, { top_weight: 18, reps: 8, date: "2026-06-25" });
});

Deno.test("exercise_state.foldLoggedIntoState - new day updates best when previous best is missing", () => {
  // Best was null (e.g. only bodyweight movement so far) — a weighted fold
  // now establishes best.
  const prev: ExerciseState = {
    last_logged: { reps: 12, felt: "easy" },
    prev_logged: null,
    best_logged: null,
    sessions_count: 1,
    last_seen_date: "2026-06-25",
    display_name: "Goblet Squat",
  };
  const result = foldLoggedIntoState(prev, { top_weight: 16, reps: 10 }, "Goblet Squat", "2026-06-30");
  const best = result.best_logged as Record<string, unknown>;
  assertEquals(best.top_weight, 16);
  assertEquals(best.date, "2026-06-30");
});

Deno.test("exercise_state.foldLoggedIntoState - new day with weight-as-string parses for best", () => {
  // Defensive against units: "18kg" should parse just like the number 18.
  const prev: ExerciseState = {
    last_logged: { top_weight: 16, reps: 8 },
    prev_logged: null,
    best_logged: { top_weight: 16, reps: 8, date: "2026-06-25" },
    sessions_count: 1,
    last_seen_date: "2026-06-25",
    display_name: "Back Squat",
  };
  const result = foldLoggedIntoState(prev, { top_weight: "18kg", reps: 8 }, "Back Squat", "2026-06-30");
  const best = result.best_logged as Record<string, unknown>;
  assertEquals(best.top_weight, "18kg"); // original value preserved
  assertEquals(best.date, "2026-06-30"); // annotation updated
});

Deno.test("exercise_state.foldLoggedIntoState - new day with array summary picks heaviest", () => {
  const sets = [
    { top_weight: 14, reps: 10 },
    { top_weight: 20, reps: 5 }, // heaviest
    { top_weight: 18, reps: 6 },
  ];
  const prev: ExerciseState = {
    last_logged: { top_weight: 16, reps: 8 },
    prev_logged: null,
    best_logged: { top_weight: 16, reps: 8, date: "2026-06-25" },
    sessions_count: 1,
    last_seen_date: "2026-06-25",
    display_name: "Back Squat",
  };
  const result = foldLoggedIntoState(prev, sets, "Back Squat", "2026-06-30");
  assertEquals(result.last_logged, sets[1]); // heaviest set
  assertEquals(result.prev_logged, { top_weight: 16, reps: 8 });
  const best = result.best_logged as Record<string, unknown>;
  assertEquals(best.top_weight, 20); // bumped
});

Deno.test("exercise_state.foldLoggedIntoState - new day with null logged returns prev unchanged (no shift)", () => {
  // Critical defensive case: don't shift on garbage. The chain (prev_logged,
  // sessions_count, last_seen_date, best) must stay intact.
  const prev: ExerciseState = {
    last_logged: { top_weight: 16, reps: 8 },
    prev_logged: { top_weight: 14, reps: 8 },
    best_logged: { top_weight: 16, reps: 8, date: "2026-06-25" },
    sessions_count: 13,
    last_seen_date: "2026-06-25",
    display_name: "Incline DB Press",
  };
  const result = foldLoggedIntoState(prev, null, "Incline DB Press", "2026-06-30");
  assertEquals(compareExerciseState(result, prev), true);
});

Deno.test("exercise_state.foldLoggedIntoState - new day with invalid date returns prev unchanged", () => {
  // Invalid date on a real prev → refuse to shift. (Same protection as
  // bootstrap, applied to existing rows.)
  const prev: ExerciseState = {
    last_logged: { top_weight: 16, reps: 8 },
    prev_logged: null,
    best_logged: { top_weight: 16, reps: 8, date: "2026-06-25" },
    sessions_count: 13,
    last_seen_date: "2026-06-25",
    display_name: "Incline DB Press",
  };
  const result = foldLoggedIntoState(prev, { top_weight: 18 }, "Incline DB Press", "garbage");
  assertEquals(compareExerciseState(result, prev), true);
});

Deno.test("exercise_state.foldLoggedIntoState - new day with empty name preserves display_name", () => {
  // Empty name (defensive) on a new-day shift: keep the existing display_name.
  const prev: ExerciseState = {
    last_logged: { top_weight: 16, reps: 8 },
    prev_logged: null,
    best_logged: { top_weight: 16, reps: 8, date: "2026-06-25" },
    sessions_count: 13,
    last_seen_date: "2026-06-25",
    display_name: "Incline DB Press",
  };
  const result = foldLoggedIntoState(prev, { top_weight: 18, reps: 8 }, "", "2026-06-30");
  assertEquals(result.display_name, "Incline DB Press"); // preserved
});

// -----------------------------------------------------------------------------
// compareExerciseState (1 test)
// -----------------------------------------------------------------------------

Deno.test("exercise_state.compareExerciseState - field-by-field equality (test helper)", () => {
  const a: ExerciseState = {
    last_logged: { top_weight: 18 },
    prev_logged: null,
    best_logged: { top_weight: 18, date: "2026-07-02" },
    sessions_count: 1,
    last_seen_date: "2026-07-02",
    display_name: "X",
  };
  const b: ExerciseState = { ...a };
  assertEquals(compareExerciseState(a, b), true);

  const diff: ExerciseState = { ...a, sessions_count: 2 };
  assertEquals(compareExerciseState(a, diff), false);

  const diffName: ExerciseState = { ...a, display_name: "Y" };
  assertEquals(compareExerciseState(a, diffName), false);
});

// -----------------------------------------------------------------------------
// Schema sanity (1 test)
// -----------------------------------------------------------------------------

Deno.test("exercise_state.schema: module exports the documented surface", () => {
  // Meta-test: catches accidental exports additions / removals. The brief
  // calls for `foldLoggedIntoState` plus zero-imports; this pins the
  // helper exports that the integration paths and tests will rely on.
  assert(typeof foldLoggedIntoState === "function");
  assert(typeof summaryFromLogged === "function");
  assert(typeof weightOf === "function");
  assert(typeof isValidDate === "function");
  assert(typeof annotateWithDate === "function");
  assert(typeof compareExerciseState === "function");
});