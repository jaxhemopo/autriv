// Unit tests for the deterministic safety backstop and its pure helpers.
// Runs offline with `deno test --no-config supabase/functions/_shared/coach.test.ts`.
// No Supabase env required - the three functions under test are pure.
//
// Coverage targets:
//   - checkViolations: the catastrophic-only backstop that blocks unsafe
//     exercises from ever reaching the DB. This is the last line of defense
//     for athletes with severe injuries, so it must be exhaustively tested.
//   - computeSafetyHints: the proactive hint builder that mirrors checkViolations
//     so the model can avoid the rejection-replan cycle entirely.
//   - normalizeName: the resolver's name normalizer (subtle whitespace handling).
//
// What this file is NOT testing:
//   - loadSevereRestrictions / saveCardWithSafety (require Supabase client).
//   - buildCanonicalMap / resolveExercises (require Supabase + exercise_catalog).
//   These need a different test harness; out of scope for the pure offline suite.

import {
  assert,
  assertEquals,
  assertStringIncludes,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  assembleTrainingProfile,
  checkViolations,
  computeSafetyHints,
  levelIntToText,
  normalizeName,
  SEVERE_BODYPART_BANS,
  SEVERE_RESTRICTIONS,
  summarizeLogged,
} from "./coach.ts";
import type { TrainingProfile, Violation } from "./coach.ts";

// -----------------------------------------------------------------------------
// normalizeName
// -----------------------------------------------------------------------------

Deno.test("normalizeName - lowercase + collapse whitespace + trim", () => {
  assertEquals(normalizeName("  Bench  Press  "), "bench press");
  assertEquals(normalizeName("ROMANIAN  DEADLIFT"), "romanian deadlift");
  assertEquals(normalizeName("Single Set Squat"), "single set squat");
});

Deno.test("normalizeName - null and undefined are safe (coerced to empty string)", () => {
  // The parameter type is `string` but the implementation has a runtime guard
  // via `String(s ?? "")`. These casts verify the guard works in practice
  // even when callers pass nullish values (the resolver path can hit this
  // if a model emits a malformed name).
  // deno-lint-ignore no-explicit-any
  assertEquals(normalizeName(null as any), "");
  // deno-lint-ignore no-explicit-any
  assertEquals(normalizeName(undefined as any), "");
  // Note: non-nullish non-strings (e.g. numbers) are stringified rather than
  // dropped. That's by design - the resolver only ever passes strings, and
  // String(x ?? "") only kicks in for nullish.
});

Deno.test("normalizeName - preserves implement/angle words (resolver bias is split-not-merge)", () => {
  // The docstring says "deliberately does NOT strip implement/angle words"
  assertEquals(normalizeName("Barbell Incline Bench Press"), "barbell incline bench press");
  assertEquals(normalizeName("Dumbbell Romanian Deadlift"), "dumbbell romanian deadlift");
});

// -----------------------------------------------------------------------------
// checkViolations - empty input cases
// -----------------------------------------------------------------------------

Deno.test("checkViolations - no severe rows => no violations (athlete is clear)", () => {
  const result = checkViolations(
    [{ name: "Back Squat" }, { name: "Deadlift" }],
    [],
  );
  assertEquals(result, []);
});

Deno.test("checkViolations - no exercises => no violations", () => {
  const result = checkViolations([], [
    { restriction_type: "spinal_compression", body_part: "lower back" },
  ]);
  assertEquals(result, []);
});

Deno.test("checkViolations - empty exercise names are skipped (no crash)", () => {
  const result = checkViolations(
    [{ name: "" }, { name: undefined }, {}, { name: "Deadlift" }],
    [{ restriction_type: "spinal_compression", body_part: null }],
  );
  assertEquals(result.length, 1);
  assertEquals(result[0].exercise, "Deadlift");
  assertEquals(result[0].restriction, "spinal_compression");
});

// -----------------------------------------------------------------------------
// checkViolations - restriction_type keyword matching
// -----------------------------------------------------------------------------

Deno.test("checkViolations - spinal_compression bans all the big axial lifts", () => {
  const exercises = [
    { name: "Back Squat" },
    { name: "Barbell Squat" },
    { name: "Front Squat" },
    { name: "Deadlift" },
    { name: "Good Morning" },
    { name: "Overhead Press" },
    { name: "Military Press" },
    { name: "Barbell Row" },
    { name: "Power Clean" },
    { name: "Snatch" },
    { name: "Push Jerk" },
  ];
  // body_part null: only the restriction_type floor fires, giving exactly one
  // violation per banned exercise. (With body_part set, some exercises also
  // trip the second floor and produce a second violation - that's a separate
  // test below.)
  const result = checkViolations(exercises, [
    { restriction_type: "spinal_compression", body_part: null },
  ]);
  assertEquals(result.length, exercises.length);
  for (const v of result) assertEquals(v.restriction, "spinal_compression");
});

Deno.test("checkViolations - substring match catches compound exercise names", () => {
  // "Romanian Deadlift" contains "deadlift" - must be caught by spinal_compression.
  // body_part null: only one floor, so exactly 2 violations for 2 exercises.
  const result = checkViolations(
    [{ name: "Romanian Deadlift" }, { name: "Trap Bar Deadlift" }],
    [{ restriction_type: "spinal_compression", body_part: null }],
  );
  assertEquals(result.length, 2);
  assertStringIncludes(result[0].exercise, "Romanian");
  assertStringIncludes(result[1].exercise, "Trap Bar");
});

Deno.test("checkViolations - case-insensitive match (input name is lowercased before matching)", () => {
  // Three distinct exercise names that share no keyword, so dedup won't collapse them.
  // All three contain "deadlift" as a substring.
  const result = checkViolations(
    [
      { name: "Conventional DEADLIFT" },
      { name: "Sumo deadlift" },
      { name: "Stiff-Legged Deadlift" },
    ],
    [{ restriction_type: "spinal_compression", body_part: null }],
  );
  assertEquals(result.length, 3);
  // All flagged under the same restriction
  for (const v of result) assertEquals(v.restriction, "spinal_compression");
});

Deno.test("checkViolations - dedup collapses case variants of the same exercise to one violation", () => {
  // The flag() seen-Set keys on lowercase(name)|restriction. Three spellings
  // of the same exercise therefore produce ONE violation, not three. This is
  // intentional - the model only needs to know the exercise is banned, not
  // how many times we saw it.
  const result = checkViolations(
    [{ name: "DEADLIFT" }, { name: "deadlift" }, { name: "Deadlift" }],
    [{ restriction_type: "spinal_compression", body_part: null }],
  );
  assertEquals(result.length, 1);
  assertEquals(result[0].exercise, "DEADLIFT"); // first occurrence wins
});

Deno.test("checkViolations - safe exercises are not flagged (false-negative guard)", () => {
  const result = checkViolations(
    [
      { name: "Goblet Squat" }, // safe under spinal_compression
      { name: "Romanian Deadlift" }, // also safe (not in spinal list)
      { name: "Bulgarian Split Squat" },
    ],
    [{ restriction_type: "spinal_compression", body_part: null }],
  );
  // Romanian Deadlift IS caught because "deadlift" is in SEVERE_RESTRICTIONS.spinal_compression.
  // Goblet Squat and Bulgarian Split Squat are safe.
  assertEquals(result.length, 1);
  assertStringIncludes(result[0].exercise, "Romanian");
});

Deno.test("checkViolations - high_impact bans running + jumps (independent floor)", () => {
  const result = checkViolations(
    [
      { name: "Box Jumps" },
      { name: "Sprint Intervals" },
      { name: "Goblet Squat" }, // safe
    ],
    [{ restriction_type: "high_impact", body_part: null }],
  );
  assertEquals(result.length, 2);
  const flagged = result.map((v) => v.exercise).sort();
  assertEquals(flagged, ["Box Jumps", "Sprint Intervals"]);
});

// -----------------------------------------------------------------------------
// checkViolations - body-region matching (the second deterministic floor)
// -----------------------------------------------------------------------------

Deno.test("checkViolations - body_part region bans apply even without restriction_type", () => {
  // The most important property: a severe injury on "Left Hamstring" with
  // restriction_type=null must STILL block deadlifts. This is the whole point
  // of the second floor (covers the gap where restriction_type isn't set).
  const result = checkViolations(
    [{ name: "Deadlift" }, { name: "Leg Curl" }, { name: "Goblet Squat" }],
    [{ restriction_type: null, body_part: "Left Hamstring" }],
  );
  // Deadlift + Leg Curl are both in SEVERE_BODYPART_BANS.hamstring. Goblet Squat is not.
  assertEquals(result.length, 2);
  for (const v of result) {
    assertEquals(v.restriction, "severe:hamstring");
  }
});

Deno.test("checkViolations - body_part substring match (Left Hamstring contains 'hamstring')", () => {
  const result = checkViolations(
    [{ name: "Sprint" }],
    [{ restriction_type: null, body_part: "Right Hamstring" }],
  );
  assertEquals(result.length, 1);
  assertEquals(result[0].restriction, "severe:hamstring");
});

Deno.test("checkViolations - hyphen variation in body_part: 'Lower Back' vs 'Lower-Back'", () => {
  // The bans table has BOTH keys to cover the most common spellings.
  // Either spelling must trigger the spinal bans.
  const exercises = [{ name: "Deadlift" }];
  const r1 = checkViolations(exercises, [{ restriction_type: null, body_part: "Lower Back" }]);
  const r2 = checkViolations(exercises, [{ restriction_type: null, body_part: "Lower-Back" }]);
  assert(r1.length === 1, "Lower Back must match");
  assert(r2.length === 1, "Lower-Back must match");
  assertEquals(r1[0].restriction, "severe:lower back");
  assertEquals(r2[0].restriction, "severe:lower-back");
});

Deno.test("checkViolations - body_part region match + restriction_type both apply (union, not intersection)", () => {
  // spinal_compression restriction_type AND lower-back body_part. The exercise
  // should be flagged by BOTH paths and deduped to one entry per (exercise, restriction).
  const result = checkViolations(
    [{ name: "Deadlift" }],
    [{ restriction_type: "spinal_compression", body_part: "Lower Back" }],
  );
  // Two distinct restriction keys: "spinal_compression" (from the type) and
  // "severe:lower back" (from the body_part). Both should appear.
  const restrictions = new Set(result.map((v) => v.restriction));
  assert(restrictions.has("spinal_compression"));
  assert(restrictions.has("severe:lower back"));
  assertEquals(result.length, 2);
});

Deno.test("checkViolations - body_part not in SEVERE_BODYPART_BANS does not crash", () => {
  // "Brain" or "Liver" or other non-movement body parts - silently no-op.
  const result = checkViolations(
    [{ name: "Deadlift" }],
    [{ restriction_type: null, body_part: "Concussion History" }],
  );
  // No restriction_type, no matching body region => no violations.
  assertEquals(result, []);
});

Deno.test("checkViolations - null body_part + valid restriction_type still works", () => {
  const result = checkViolations(
    [{ name: "Deadlift" }],
    [{ restriction_type: "spinal_compression", body_part: null }],
  );
  assertEquals(result.length, 1);
  assertEquals(result[0].restriction, "spinal_compression");
});

Deno.test("checkViolations - multiple severe rows (knee + shoulder): union of all bans", () => {
  const result = checkViolations(
    [
      { name: "Back Squat" },     // knee ban + axial ban
      { name: "Overhead Press" }, // shoulder ban + overhead ban
      { name: "Bicep Curl" },     // elbow-ish (no ban)
    ],
    [
      { restriction_type: null, body_part: "Right Knee" },
      { restriction_type: null, body_part: "Left Shoulder" },
    ],
  );
  // Back Squat matches knee ban. Overhead Press matches shoulder ban.
  // Bicep Curl is not in any ban list.
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Back Squat"));
  assert(flagged.has("Overhead Press"));
  assert(!flagged.has("Bicep Curl"));
});

// -----------------------------------------------------------------------------
// checkViolations - dedup
// -----------------------------------------------------------------------------

Deno.test("checkViolations - dedup: same exercise+restriction only flagged once", () => {
  // The flag() function uses a `seen` Set keyed on `${exercise}|${restriction}`.
  const result = checkViolations(
    [{ name: "Deadlift" }],
    [
      { restriction_type: "spinal_compression", body_part: "Lower Back" },
      { restriction_type: "spinal_compression", body_part: "Spine" },
    ],
  );
  // Two distinct restriction keys, so two violations - not a duplicate issue.
  // The dedup matters more within a single restriction_type.
  const restrictions = result.map((v) => v.restriction);
  assertEquals(new Set(restrictions).size, restrictions.length);
});

Deno.test("checkViolations - dedup within a single restriction (multiple matching keywords)", () => {
  // SEVERE_RESTRICTIONS.spinal_compression contains "deadlift" once but the
  // substring matcher checks every kw in a .some(). If the name happened to
  // contain two keywords from the same list, we still only flag once.
  // "Overhead Deadlift" contains both "deadlift" and is in the spinal list.
  // (The list also has "overhead press" but not "overhead" as a standalone kw.)
  const result = checkViolations(
    [{ name: "Overhead Press" }],
    [{ restriction_type: "spinal_compression", body_part: null }],
  );
  // Even though "overhead press" appears as a single kw, this verifies the
  // dedup invariant: the same exercise+restriction pair appears at most once.
  assertEquals(result.length, 1);
});

// -----------------------------------------------------------------------------
// checkViolations - missing/invalid restriction_type
// -----------------------------------------------------------------------------

Deno.test("checkViolations - unknown restriction_type is silently ignored (no crash)", () => {
  // Defensive: if the DB ever stores a new restriction_type that this
  // function doesn't know about, it must not throw - it just falls through
  // to the body_part floor.
  const result = checkViolations(
    [{ name: "Deadlift" }],
    [{ restriction_type: "unknown_future_type", body_part: "Lower Back" }],
  );
  // No match in the keyword list, but body_part floor catches it.
  assertEquals(result.length, 1);
  assertEquals(result[0].restriction, "severe:lower back");
});

Deno.test("checkViolations - restriction_type in the DB but NOT in SEVERE_RESTRICTIONS is filtered out", () => {
  // The `active` filter requires `t in SEVERE_RESTRICTIONS`. A typo in the DB
  // ("spinal_compresion" missing the 's') should be silently dropped, not crash.
  const result = checkViolations(
    [{ name: "Deadlift" }],
    [{ restriction_type: "spinal_compresion", body_part: null }],
  );
  // Filtered out, no body_part either => no violation.
  assertEquals(result, []);
});

// -----------------------------------------------------------------------------
// checkViolations - real-world cases (regression guards)
// -----------------------------------------------------------------------------

Deno.test("checkViolations - Achilles tendinopathy case: no calf raises, no jumps, no sprint", () => {
  const result = checkViolations(
    [
      { name: "Standing Calf Raise" },
      { name: "Box Jumps" },
      { name: "Sprint Intervals" },
      { name: "Goblet Squat" }, // safe
      { name: "Bench Press" },   // safe
    ],
    [{ restriction_type: null, body_part: "Right Achilles" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Standing Calf Raise"));
  assert(flagged.has("Box Jumps"));
  assert(flagged.has("Sprint Intervals"));
  assert(!flagged.has("Goblet Squat"));
  assert(!flagged.has("Bench Press"));
});

Deno.test("checkViolations - severe shoulder injury: blocks all pressing and pull-ups", () => {
  // The shoulder region kws include: overhead press, ohp, military press,
  // push press, snatch, jerk, lateral raise, pull-up, pullup, dip,
  // bench press, incline press, db press, dumbbell press, db bench,
  // dumbbell bench, flat bench, flat press, upright row, front raise,
  // rear delt. The "Incline Press" form below uses the literal "incline press"
  // substring; for the DB-prefixed form, see the dedicated M-007 tests below.
  const result = checkViolations(
    [
      { name: "Overhead Press" },
      { name: "Bench Press" },
      { name: "Incline Press" },
      { name: "Lateral Raise" },
      { name: "Pull-Ups" },
      { name: "Bicep Curl" }, // safe (no shoulder kw is a substring)
      { name: "Goblet Squat" }, // safe
    ],
    [{ restriction_type: null, body_part: "Left Shoulder" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Overhead Press"));
  assert(flagged.has("Bench Press"));
  assert(flagged.has("Incline Press"));
  assert(flagged.has("Lateral Raise"));
  assert(flagged.has("Pull-Ups"));
  assert(!flagged.has("Bicep Curl"));
  assert(!flagged.has("Goblet Squat"));
});

Deno.test("checkViolations - 'Incline DB Press' IS caught by 'db press' keyword (M-007 partial mitigation)", () => {
  // M-007 partial mitigation: the shoulder region now lists "db press",
  // "dumbbell press", "db bench", "dumbbell bench", "flat bench", "flat press"
  // as banned keywords. This closes the substring gap for the most common
  // DB / dumbbell bench-press variants. "Incline DB Press" lowercased contains
  // the substring "db press" at position 8, so it IS flagged.
  const result = checkViolations(
    [{ name: "Incline DB Press" }],
    [{ restriction_type: null, body_part: "Left Shoulder" }],
  );
  assertEquals(result.length, 1);
  assertEquals(result[0].restriction, "severe:shoulder");
  assertEquals(result[0].exercise, "Incline DB Press");
});

Deno.test("checkViolations - 'Incline Barbell Press' IS caught by 'barbell press' keyword (M-007 part 2 mitigation)", () => {
  // M-007 part 2 mitigation: the shoulder region now lists "barbell press",
  // "arnold press", "cable press", "machine press". "Incline Barbell Press"
  // lowercased contains "barbell press" as a substring and is therefore flagged.
  const result = checkViolations(
    [{ name: "Incline Barbell Press" }],
    [{ restriction_type: null, body_part: "Left Shoulder" }],
  );
  assertEquals(result.length, 1);
  assertEquals(result[0].restriction, "severe:shoulder");
  assertEquals(result[0].exercise, "Incline Barbell Press");
});

Deno.test("checkViolations - 'Landmine Press' IS caught by 'landmine press' keyword (M-007 part 3)", () => {
  // M-007 part 3 mitigation: cycle 21 closed the substring gap that cycle 17/18
  // documented as remaining. "landmine press" is now a banned shoulder keyword,
  // mirroring safety.test.ts's parallel test (dual-source drift guard per M-016).
  // Landmine Row stays unblocked (not shoulder-loading).
  const result = checkViolations(
    [
      { name: "Landmine Press" },
      { name: "Single-Arm Landmine Press" },
      { name: "Half-Kneeling Landmine Press" },
      { name: "Standing Landmine Press" },
    ],
    [{ restriction_type: null, body_part: "Left Shoulder" }],
  );
  assertEquals(result.length, 4);
  assert(result.every((v) => v.restriction === "severe:shoulder"));

  const rowResult = checkViolations(
    [{ name: "Landmine Row" }],
    [{ restriction_type: null, body_part: "Left Shoulder" }],
  );
  assertEquals(rowResult, []);
});

// -----------------------------------------------------------------------------
// checkViolations - M-007 partial mitigation: positive coverage for new keywords
// -----------------------------------------------------------------------------

Deno.test("checkViolations - severe knee injury: now blocks goblet/bulgarian/pistol", () => {
  // M-007 partial mitigation: the knee region now lists "goblet squat",
  // "goblet", "bulgarian", "pistol" as banned keywords. These are all
  // significant knee-loading movements that previously slipped through.
  const result = checkViolations(
    [
      { name: "Goblet Squat" },
      { name: "Bulgarian Split Squat" },
      { name: "Pistol Squat" },
      { name: "Bodyweight Squat" }, // caught by existing "squat" kw
    ],
    [{ restriction_type: null, body_part: "Right Knee" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Goblet Squat"));
  assert(flagged.has("Bulgarian Split Squat"));
  assert(flagged.has("Pistol Squat"));
  assert(flagged.has("Bodyweight Squat"));
  assertEquals(result.length, 4);
});

Deno.test("checkViolations - severe shoulder injury: now blocks DB / flat / upright / front raise / rear delt", () => {
  // M-007 partial mitigation: the shoulder region now lists "db press",
  // "dumbbell press", "db bench", "dumbbell bench", "flat bench", "flat press",
  // "upright row", "front raise", "rear delt" as banned keywords.
  const result = checkViolations(
    [
      { name: "DB Bench Press" },
      { name: "Seated Dumbbell Press" },
      { name: "Flat Bench Press" },
      { name: "Standing DB Press" },
      { name: "Upright Row" },
      { name: "Front Raise" },
      { name: "Rear Delt Fly" },
      { name: "Bicep Curl" }, // safe
    ],
    [{ restriction_type: null, body_part: "Left Shoulder" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("DB Bench Press"));
  assert(flagged.has("Seated Dumbbell Press"));
  assert(flagged.has("Flat Bench Press"));
  assert(flagged.has("Standing DB Press"));
  assert(flagged.has("Upright Row"));
  assert(flagged.has("Front Raise"));
  assert(flagged.has("Rear Delt Fly"));
  assert(!flagged.has("Bicep Curl"));
  assertEquals(result.length, 7);
});

Deno.test("checkViolations - new knee keywords don't fire on shoulder injury (no cross-region leakage)", () => {
  // The "goblet" / "bulgarian" / "pistol" keywords live ONLY on the knee row.
  // A shoulder injury should not be flagged for these movements.
  const result = checkViolations(
    [{ name: "Goblet Squat" }, { name: "Bulgarian Split Squat" }, { name: "Pistol Squat" }],
    [{ restriction_type: null, body_part: "Right Shoulder" }],
  );
  // Goblet Squat is shoulder-suggested in the prompt for tight shoulders
  // (line 195/236 of coach-chat prompt) so it MUST stay safe under shoulder ban.
  assertEquals(result, []);
});

// -----------------------------------------------------------------------------

// M-007 part 2 mitigation: positive coverage for implement-prefix keywords

Deno.test("checkViolations - severe shoulder injury: now blocks barbell / arnold / cable / machine / chest / smith-machine press", () => {
  // M-007 part 2 mitigation: the five new implement-prefix synonyms close
  // the substring gaps cycle 17 documented as remaining. "barbell press"
  // catches Incline / Standing / Decline Barbell Press variants. "arnold
  // press" catches Arnold Press. "cable press" catches Cable Press and
  // Cable Shoulder Press. "machine press" catches Machine Press, Machine
  // Shoulder Press, AND Smith Machine Press (because "smith machine press"
  // lowercased contains "machine press" as a substring at position 6).
  // "chest press" catches Machine Chest Press, Dumbbell Chest Press, Cable
  // Chest Press, Incline Chest Press, etc. (horizontal chest presses load
  // the shoulders via adduction/internal rotation, so banning them under
  // a severe shoulder injury is correct).
  //
  // Bicep Curl is a safe control - no shoulder load. Pec Deck and Chest
  // Fly are safe controls - chest isolation that doesn't load the
  // shoulders via the banned keyword patterns.
  const result = checkViolations(
    [
      { name: "Incline Barbell Press" },
      { name: "Arnold Press" },
      { name: "Cable Press" },
      { name: "Standing Barbell Press" },
      { name: "Machine Press" },
      { name: "Smith Machine Press" },
      { name: "Machine Chest Press" },
      { name: "Dumbbell Chest Press" },
      { name: "Cable Chest Press" },
      { name: "Incline Chest Press" },
      { name: "Bicep Curl" },
      { name: "Pec Deck" },
      { name: "Chest Fly" },
    ],
    [{ restriction_type: null, body_part: "Left Shoulder" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Incline Barbell Press"));
  assert(flagged.has("Arnold Press"));
  assert(flagged.has("Cable Press"));
  assert(flagged.has("Standing Barbell Press"));
  assert(flagged.has("Machine Press"));
  assert(flagged.has("Smith Machine Press"));
  assert(flagged.has("Machine Chest Press"));
  assert(flagged.has("Dumbbell Chest Press"));
  assert(flagged.has("Cable Chest Press"));
  assert(flagged.has("Incline Chest Press"));
  assert(!flagged.has("Bicep Curl"));
  assert(!flagged.has("Pec Deck"));
  assert(!flagged.has("Chest Fly"));
  assertEquals(result.length, 10);
});

Deno.test("checkViolations - new shoulder keywords don't fire on knee injury (no cross-region leakage)", () => {
  // The four new shoulder implement-prefix keywords must NOT leak onto a knee
  // injury - a knee-injured athlete should still be able to do Incline Barbell
  // Press if their shoulder is healthy. Structural invariant: the substring
  // matcher only fires when both body_part contains the region AND exercise
  // contains a banned keyword; the regression guard documents this for future.
  const result = checkViolations(
    [
      { name: "Incline Barbell Press" },
      { name: "Arnold Press" },
      { name: "Smith Machine Press" },
      { name: "Cable Press" },
    ],
    [{ restriction_type: null, body_part: "Right Knee" }],
  );
  assertEquals(result, []);
});

// -----------------------------------------------------------------------------
// M-007 part 4 mitigation: standing/seated/z/cuban compound-prefix press family
// -----------------------------------------------------------------------------

Deno.test("checkViolations - severe shoulder injury: now blocks standing / seated / z / cuban press (M-007 part 4)", () => {
  // M-007 part 4 mitigation: cycle 28 closes the remaining realistic
  // compound-prefix press gaps (mirrors safety.test.ts, dual-source drift
  // guard per M-016). The four new keywords catch the most-trafficked
  // shoulder-loading press variants that previously slipped past the substring
  // matcher. Negative controls confirm no false-positives on cross-region
  // exercises.
  const result = checkViolations(
    [
      { name: "Standing Press" },
      { name: "Seated Press" },
      { name: "Z Press" },
      { name: "Cuban Press" },
      { name: "Standing Leg Press" }, // safe
      { name: "Seated Calf Raise" }, // safe
      { name: "Calf Raise" }, // safe
      { name: "Zercher Squat" }, // safe
      { name: "Bicep Curl" }, // safe
    ],
    [{ restriction_type: null, body_part: "Left Shoulder" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Standing Press"));
  assert(flagged.has("Seated Press"));
  assert(flagged.has("Z Press"));
  assert(flagged.has("Cuban Press"));
  assert(!flagged.has("Standing Leg Press"));
  assert(!flagged.has("Seated Calf Raise"));
  assert(!flagged.has("Calf Raise"));
  assert(!flagged.has("Zercher Squat"));
  assert(!flagged.has("Bicep Curl"));
  assertEquals(result.length, 4);
});

Deno.test("checkViolations - new M-007 part 4 shoulder keywords don't fire on knee injury (no cross-region leakage)", () => {
  // Companion leakage guard for the cycle 28 additions (mirrors safety.test.ts).
  const result = checkViolations(
    [
      { name: "Standing Press" },
      { name: "Seated Press" },
      { name: "Z Press" },
      { name: "Cuban Press" },
    ],
    [{ restriction_type: null, body_part: "Right Knee" }],
  );
  assertEquals(result, []);
});

// -----------------------------------------------------------------------------
// M-007 cycle 33 mirror: knee / lower-back / elbow keyword expansion
// Mirrors safety.test.ts cycle 33 additions (dual-source drift guard per M-016).
// Added: knee (wall sit, sled push, sled drag)
//        lower-back (rack pull, back extension, reverse hyper, jefferson curl)
//        elbow (skullcrusher, skull crushers, pushdown)
// -----------------------------------------------------------------------------

Deno.test("checkViolations - severe knee: now blocks wall sit / sled push / sled drag (M-007 cycle 33)", () => {
  // M-007 cycle 33 mirror: three new compound keywords close knee backstop gaps.
  // (Mirrors safety.test.ts, dual-source drift guard per M-016.)
  const result = checkViolations(
    [
      { name: "Wall Sit" },
      { name: "Sled Push" },
      { name: "Sled Drag" },
      // Negative controls: existing knee keywords still work
      { name: "Goblet Squat" },
      { name: "Bulgarian Split Squat" },
      { name: "Bodyweight Squat" },
      // Negative control: non-knee exercise should not be flagged
      { name: "Bicep Curl" },
    ],
    [{ restriction_type: null, body_part: "Right Knee" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Wall Sit"));
  assert(flagged.has("Sled Push"));
  assert(flagged.has("Sled Drag"));
  assert(flagged.has("Goblet Squat"));
  assert(flagged.has("Bulgarian Split Squat"));
  assert(flagged.has("Bodyweight Squat"));
  assert(!flagged.has("Bicep Curl"));
  // total: 6 flagged (3 new + 3 existing), 1 safe
  assertEquals(result.length, 6);
});

Deno.test("checkViolations - new knee keywords don't fire on shoulder or lower-back injury (no cross-region leakage)", () => {
  // Cycle 33 mirror leakage guard for wall sit / sled push / sled drag.
  // (Mirrors safety.test.ts, dual-source drift guard per M-016.)
  const shoulder = [{ restriction_type: null, body_part: "Left Shoulder" }];
  const lowerBack = [{ restriction_type: null, body_part: "Lower Back" }];
  const exercises = [
    { name: "Wall Sit" },
    { name: "Sled Push" },
    { name: "Sled Drag" },
  ];
  const shoulderResult = checkViolations(exercises, shoulder);
  const lowerBackResult = checkViolations(exercises, lowerBack);
  assertEquals(shoulderResult, [], "wall sit / sled push / sled drag must not fire on shoulder injury");
  assertEquals(lowerBackResult, [], "wall sit / sled push / sled drag must not fire on lower-back injury");
});

Deno.test("checkViolations - severe lower-back: now blocks rack pull / back extension / reverse hyper / jefferson curl (M-007 cycle 33)", () => {
  // M-007 cycle 33 mirror: four new compound keywords close lower-back backstop gaps.
  // (Mirrors safety.test.ts, dual-source drift guard per M-016.)
  const result = checkViolations(
    [
      { name: "Rack Pull" },
      { name: "Back Extension" },
      { name: "Reverse Hyper" },
      { name: "Jefferson Curl" },
      // Existing lower-back keywords still work
      { name: "Deadlift" },
      { name: "Romanian Deadlift" },
      { name: "Good Morning" },
      // Negative controls: unrelated exercises not in lower-back keyword list
      { name: "Lat Pulldown" },
      { name: "Hip Thrust" },
    ],
    [{ restriction_type: null, body_part: "Lower Back" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Rack Pull"));
  assert(flagged.has("Back Extension"));
  assert(flagged.has("Reverse Hyper"));
  assert(flagged.has("Jefferson Curl"));
  assert(flagged.has("Deadlift"));
  assert(flagged.has("Romanian Deadlift"));
  assert(flagged.has("Good Morning"));
  assert(!flagged.has("Lat Pulldown"));
  assert(!flagged.has("Hip Thrust"));
  // total: 7 flagged (4 new + 3 existing), 2 safe
  assertEquals(result.length, 7);
});

Deno.test("checkViolations - new lower-back keywords: zero new leakage to knee, only pre-existing cross-region overlap to elbow (M-007 cycle 33)", () => {
  // Cycle 33 mirror leakage guard for the four new lower-back keywords.
  // KNEE: zero new leakage (no substring overlap with knee list).
  // ELBOW: 'Back Extension' and 'Jefferson Curl' contain pre-existing elbow
  // substrings 'extension' and 'curl' — correct cross-region overlap, not a
  // leak. Rack Pull and Reverse Hyper (truly lower-back-specific) do NOT fire.
  // (Mirrors safety.test.ts, dual-source drift guard per M-016.)
  const knee = [{ restriction_type: null, body_part: "Right Knee" }];
  const elbow = [{ restriction_type: null, body_part: "Left Elbow" }];
  const exercises = [
    { name: "Rack Pull" },
    { name: "Back Extension" },
    { name: "Reverse Hyper" },
    { name: "Jefferson Curl" },
  ];
  const kneeResult = checkViolations(exercises, knee);
  const elbowResult = checkViolations(exercises, elbow);
  assertEquals(kneeResult, [], "no new lower-back keyword should fire on knee injury (zero substring overlap with knee list)");
  const elbowFlagged = new Set(elbowResult.map((v) => v.exercise));
  assert(!elbowFlagged.has("Rack Pull"), "rack pull must not fire on elbow (no substring overlap with elbow list)");
  assert(!elbowFlagged.has("Reverse Hyper"), "reverse hyper must not fire on elbow (no substring overlap with elbow list)");
  assert(elbowFlagged.has("Back Extension"), "back extension legitimately fires on elbow via pre-existing 'extension' keyword");
  assert(elbowFlagged.has("Jefferson Curl"), "jefferson curl legitimately fires on elbow via pre-existing 'curl' keyword");
  assertEquals(elbowResult.length, 2, "only the 2 pre-existing cross-region triggers should fire on elbow, no new leaks from cycle 33 lower-back additions");
});

Deno.test("checkViolations - severe elbow: now blocks skullcrusher / pushdown (M-007 cycle 33)", () => {
  // M-007 cycle 33 mirror: two new compound keywords close elbow backstop gaps.
  // (Mirrors safety.test.ts, dual-source drift guard per M-016.)
  const result = checkViolations(
    [
      { name: "Skullcrusher" },
      { name: "Skull Crushers" },       // plural form
      { name: "Tricep Pushdown" },
      { name: "Rope Pushdown" },
      { name: "Cable Pushdown" },
      { name: "V-Bar Pushdown" },
      // Existing elbow keywords still work
      { name: "Bicep Curl" },
      { name: "Tricep Extension" },
      // Negative controls: unrelated exercises not in elbow keyword list
      { name: "Lat Pulldown" },
      { name: "Rear Delt Fly" },
    ],
    [{ restriction_type: null, body_part: "Left Elbow" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Skullcrusher"));
  assert(flagged.has("Skull Crushers"));
  assert(flagged.has("Tricep Pushdown"));
  assert(flagged.has("Rope Pushdown"));
  assert(flagged.has("Cable Pushdown"));
  assert(flagged.has("V-Bar Pushdown"));
  assert(flagged.has("Bicep Curl"));
  assert(flagged.has("Tricep Extension"));
  assert(!flagged.has("Lat Pulldown"));
  assert(!flagged.has("Rear Delt Fly"));
  // total: 8 flagged (6 new + 2 existing), 2 safe
  assertEquals(result.length, 8);
});

Deno.test("checkViolations - new elbow keywords don't fire on knee or lower-back injury (no cross-region leakage)", () => {
  // Cycle 33 mirror leakage guard for skullcrusher / pushdown.
  // (Mirrors safety.test.ts, dual-source drift guard per M-016.)
  const knee = [{ restriction_type: null, body_part: "Right Knee" }];
  const lowerBack = [{ restriction_type: null, body_part: "Lower Back" }];
  const exercises = [
    { name: "Skullcrusher" },
    { name: "Tricep Pushdown" },
    { name: "Rope Pushdown" },
  ];
  const kneeResult = checkViolations(exercises, knee);
  const lowerBackResult = checkViolations(exercises, lowerBack);
  assertEquals(kneeResult, [], "skullcrusher / pushdown must not fire on knee injury");
  assertEquals(lowerBackResult, [], "skullcrusher / pushdown must not fire on lower-back injury");
});

// -----------------------------------------------------------------------------
// M-007 cycle 34 (mirror): hip / groin keyword expansion.
// (Mirrors safety.test.ts, dual-source drift guard per M-016.)
// -----------------------------------------------------------------------------

Deno.test("checkViolations - severe hip: now blocks glute bridge / hip abduction / clamshell (M-007 cycle 34)", () => {
  // M-007 cycle 34 mirror: three new compound keywords close hip backstop gaps.
  // (Mirrors safety.test.ts, dual-source drift guard per M-016.)
  const result = checkViolations(
    [
      { name: "Glute Bridge" },            // new keyword: glute bridge
      { name: "Single Leg Glute Bridge" }, // new keyword: glute bridge (substring)
      { name: "Cable Hip Abduction" },     // new keyword: hip abduction
      { name: "Banded Clamshell" },        // new keyword: clamshell
      // Existing hip keywords still work
      { name: "Hip Thrust" },
      { name: "Goblet Squat" },
      // Negative controls
      { name: "Lat Pulldown" },
      { name: "Bicep Curl" },
    ],
    [{ restriction_type: null, body_part: "Right Hip" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Glute Bridge"));
  assert(flagged.has("Single Leg Glute Bridge"));
  assert(flagged.has("Cable Hip Abduction"));
  assert(flagged.has("Banded Clamshell"));
  assert(flagged.has("Hip Thrust"));
  assert(flagged.has("Goblet Squat"));
  assert(!flagged.has("Lat Pulldown"));
  assert(!flagged.has("Bicep Curl"));
  // total: 6 flagged (4 new + 2 existing), 2 safe
  assertEquals(result.length, 6);
});

Deno.test("checkViolations - severe groin: now blocks adductor (adductor machine family) (M-007 cycle 34)", () => {
  // M-007 cycle 34 mirror: one new compound keyword closes groin backstop gap.
  // (Mirrors safety.test.ts, dual-source drift guard per M-016.)
  const result = checkViolations(
    [
      { name: "Adductor Machine" },     // new keyword: adductor
      { name: "Hip Adductor Machine" }, // new keyword: adductor
      // Existing groin keywords still work
      { name: "Standing Hip Adduction" },
      { name: "Seated Hip Adduction" },
      // Negative controls
      { name: "Deadlift" },
      { name: "Lat Pulldown" },
    ],
    [{ restriction_type: null, body_part: "Right Groin" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Adductor Machine"));
  assert(flagged.has("Hip Adductor Machine"));
  assert(flagged.has("Standing Hip Adduction"));
  assert(flagged.has("Seated Hip Adduction"));
  assert(!flagged.has("Deadlift"));
  assert(!flagged.has("Lat Pulldown"));
  // total: 4 flagged (2 new + 2 existing), 2 safe
  assertEquals(result.length, 4);
});

Deno.test("checkViolations - new hip keywords don't fire on knee / shoulder / lower-back / elbow / groin / hamstring injury (no cross-region leakage)", () => {
  // Cycle 34 mirror leakage guard for glute bridge / hip abduction / clamshell.
  // (Mirrors safety.test.ts, dual-source drift guard per M-016.)
  const newHipExercises = [
    { name: "Glute Bridge" },
    { name: "Single Leg Glute Bridge" },
    { name: "Cable Hip Abduction" },
    { name: "Banded Clamshell" },
  ];
  const otherRegions = [
    { body_part: "Right Knee", label: "knee" },
    { body_part: "Right Shoulder", label: "shoulder" },
    { body_part: "Lower Back", label: "lower-back" },
    { body_part: "Left Elbow", label: "elbow" },
    { body_part: "Right Groin", label: "groin" },
    { body_part: "Right Hamstring", label: "hamstring" },
  ];
  for (const { body_part, label } of otherRegions) {
    const result = checkViolations(newHipExercises, [{ restriction_type: null, body_part }]);
    assertEquals(
      result,
      [],
      `glute bridge / hip abduction / clamshell must not fire on ${label} injury (body_part="${body_part}")`,
    );
  }
});

Deno.test("checkViolations - new groin keyword doesn't fire on knee / shoulder / lower-back / elbow / hip / hamstring injury (no cross-region leakage)", () => {
  // Cycle 34 mirror leakage guard for adductor.
  // (Mirrors safety.test.ts, dual-source drift guard per M-016.)
  const adductorExercises = [
    { name: "Adductor Machine" },
    { name: "Hip Adductor Machine" },
  ];
  const otherRegions = [
    { body_part: "Right Knee", label: "knee" },
    { body_part: "Right Shoulder", label: "shoulder" },
    { body_part: "Lower Back", label: "lower-back" },
    { body_part: "Left Elbow", label: "elbow" },
    { body_part: "Right Hip", label: "hip" },
    { body_part: "Right Hamstring", label: "hamstring" },
  ];
  for (const { body_part, label } of otherRegions) {
    const result = checkViolations(adductorExercises, [{ restriction_type: null, body_part }]);
    assertEquals(
      result,
      [],
      `adductor must not fire on ${label} injury (body_part="${body_part}")`,
    );
  }
});

// -----------------------------------------------------------------------------

Deno.test("computeSafetyHints - empty severe rows => empty hints", () => {
  assertEquals(computeSafetyHints([]), []);
});

Deno.test("computeSafetyHints - restriction_type-only row produces a hint with the keyword list", () => {
  const hints = computeSafetyHints([
    { restriction_type: "spinal_compression", body_part: "Lower Back", description: "L5 disc bulge" },
  ]);
  assertEquals(hints.length, 1);
  assertEquals(hints[0].body_part, "Lower Back");
  assertEquals(hints[0].severity, "severe");
  // banned_keywords should include the spinal list
  assert(hints[0].banned_keywords.includes("deadlift"));
  assert(hints[0].banned_keywords.includes("back squat"));
  // Sorted
  const sorted = [...hints[0].banned_keywords].sort();
  assertEquals(hints[0].banned_keywords, sorted);
});

Deno.test("computeSafetyHints - body_part-only row produces a hint with region keywords", () => {
  const hints = computeSafetyHints([
    { restriction_type: null, body_part: "Right Hamstring", description: "Grade 2 strain" },
  ]);
  assertEquals(hints.length, 1);
  assert(hints[0].banned_keywords.includes("deadlift"));
  assert(hints[0].banned_keywords.includes("sprint"));
});

Deno.test("computeSafetyHints - both restriction_type AND body_part: union, dedup, sorted", () => {
  const hints = computeSafetyHints([
    {
      restriction_type: "spinal_compression",
      body_part: "Lower Back",
      description: "Acute disc herniation",
    },
  ]);
  // Union of SEVERE_RESTRICTIONS.spinal_compression + SEVERE_BODYPART_BANS["lower back"].
  // Verify two key members from each side are present.
  assert(hints[0].banned_keywords.includes("deadlift")); // in spinal list
  assert(hints[0].banned_keywords.includes("back squat")); // in spinal list
  assert(hints[0].banned_keywords.includes("barbell row")); // in body_part list
  // Sorted invariant
  const sorted = [...hints[0].banned_keywords].sort();
  assertEquals(hints[0].banned_keywords, sorted);
  // Dedup invariant: no duplicates
  assertEquals(new Set(hints[0].banned_keywords).size, hints[0].banned_keywords.length);
});

Deno.test("computeSafetyHints - body_part with no matching region AND no restriction_type => no hint", () => {
  const hints = computeSafetyHints([
    { restriction_type: null, body_part: "Concussion History", description: "Resolved 2025" },
  ]);
  // No restriction_type, body_part not in SEVERE_BODYPART_BANS => kws is empty
  // => no hint pushed (the if (kws.size > 0) guard).
  assertEquals(hints, []);
});

Deno.test("computeSafetyHints - unknown restriction_type is filtered out, falls back to body_part", () => {
  // The `in` check filters unknown types. If body_part also matches, the
  // body_part keywords still flow through.
  const hints = computeSafetyHints([
    { restriction_type: "future_type_we_dont_know", body_part: "Lower Back", description: "" },
  ]);
  assertEquals(hints.length, 1);
  assert(hints[0].banned_keywords.includes("deadlift")); // from body_part floor
  // Should NOT contain spinal-only keywords (because the type was filtered).
  // Actually: "deadlift" is in both lists, so it's still here. Use a body_part-only kw:
  assert(hints[0].banned_keywords.includes("barbell row"));
});

Deno.test("computeSafetyHints - multiple severe rows produce multiple hints", () => {
  const hints = computeSafetyHints([
    { restriction_type: null, body_part: "Left Knee", description: "ACL repair" },
    { restriction_type: null, body_part: "Right Shoulder", description: "Rotator cuff" },
  ]);
  assertEquals(hints.length, 2);
  const parts = hints.map((h) => h.body_part).sort();
  assertEquals(parts, ["Left Knee", "Right Shoulder"]);
});

Deno.test("computeSafetyHints - hyphen body_part variant: 'Lower-Back' matches the alternate key", () => {
  const hints = computeSafetyHints([
    { restriction_type: null, body_part: "Lower-Back", description: "Tight" },
  ]);
  // "lower-back" is a key in SEVERE_BODYPART_BANS. The .includes() check
  // (bp.includes(region)) is symmetric: "lower-back".includes("lower-back") = true.
  assertEquals(hints.length, 1);
  assert(hints[0].banned_keywords.length > 0);
});

// -----------------------------------------------------------------------------
// checkViolations vs computeSafetyHints - mirror invariant
// -----------------------------------------------------------------------------

Deno.test("invariant: for any severeRows, checkViolations flags at least the keywords computeSafetyHints lists", () => {
  // The docstring on computeSafetyHints says it "mirrors the logic in
  // checkViolations". Verify that for a severe row, an exercise whose name
  // matches a banned keyword IS flagged by checkViolations.
  const severeRows = [
    { restriction_type: "spinal_compression", body_part: "Lower Back", description: "" },
  ];
  const hints = computeSafetyHints(severeRows);
  // Pick the first banned keyword and synthesize an exercise containing it.
  const kw = hints[0].banned_keywords[0];
  const fakeExercise = { name: `Some ${kw} Variation` };
  const violations = checkViolations([fakeExercise], severeRows);
  assert(
    violations.length >= 1,
    `Expected at least one violation for exercise containing keyword '${kw}', got ${violations.length}`,
  );
});

// -----------------------------------------------------------------------------
// Schema sanity - guard the ban tables themselves
// -----------------------------------------------------------------------------

Deno.test("schema: SEVERE_BODYPART_BANS has no empty region lists", () => {
  for (const [region, kws] of Object.entries(SEVERE_BODYPART_BANS)) {
    assert(kws.length > 0, `Region '${region}' has empty keyword list`);
  }
});

Deno.test("schema: SEVERE_RESTRICTIONS has no empty restriction_type lists", () => {
  for (const [type, kws] of Object.entries(SEVERE_RESTRICTIONS)) {
    assert(kws.length > 0, `Restriction '${type}' has empty keyword list`);
  }
});

Deno.test("schema: every keyword in ban tables is non-empty and lowercased", () => {
  for (const [region, kws] of Object.entries(SEVERE_BODYPART_BANS)) {
    for (const kw of kws) {
      assert(kw.length > 0, `Empty keyword in region '${region}'`);
      assertEquals(kw, kw.toLowerCase(), `Keyword '${kw}' in region '${region}' is not lowercased`);
    }
  }
  for (const [type, kws] of Object.entries(SEVERE_RESTRICTIONS)) {
    for (const kw of kws) {
      assert(kw.length > 0, `Empty keyword in restriction '${type}'`);
      assertEquals(kw, kw.toLowerCase(), `Keyword '${kw}' in restriction '${type}' is not lowercased`);
    }
  }
});

// -----------------------------------------------------------------------------
// Sanity: Violation type shape
// -----------------------------------------------------------------------------

Deno.test("checkViolations - returned Violation shape is { exercise, restriction }", () => {
  const v: Violation = checkViolations(
    [{ name: "Deadlift" }],
    [{ restriction_type: "spinal_compression", body_part: null }],
  )[0];
  assertEquals(typeof v.exercise, "string");
  assertEquals(typeof v.restriction, "string");
  assertEquals(v.exercise, "Deadlift");
});

// =============================================================================
// B-003 step 1: training_profile projection (null-safe, pure helpers)
// See docs/onboarding-context-capture.md §6 for the design rationale.
// =============================================================================

// -----------------------------------------------------------------------------
// levelIntToText — mapping the legacy integer 1/2/3 column to text vocabulary
// -----------------------------------------------------------------------------

Deno.test("levelIntToText - 1 = beginner, 2 = intermediate, 3 = advanced", () => {
  assertEquals(levelIntToText(1), "beginner");
  assertEquals(levelIntToText(2), "intermediate");
  assertEquals(levelIntToText(3), "advanced");
});

Deno.test("levelIntToText - null / undefined / unknown values map to null (defensive)", () => {
  // Per design doc: only documented integers get mapped. Anything else (incl.
  // legacy 0 from old check constraints, or weird future values) is treated as
  // "not set" so the prompt rule falls back to model judgment, not guesses.
  assertEquals(levelIntToText(null), null);
  assertEquals(levelIntToText(undefined), null);
  assertEquals(levelIntToText(0), null);       // legacy: 0 may exist on older rows
  assertEquals(levelIntToText(4), null);       // future-proof: out-of-range = null
  assertEquals(levelIntToText(-1), null);
  assertEquals(levelIntToText(1.5), null);     // non-integer = null (defensive)
  // deno-lint-ignore no-explicit-any
  assertEquals(levelIntToText("2" as any), null);   // wrong type = null, not crash
});

// -----------------------------------------------------------------------------
// assembleTrainingProfile — null-safety + collapse-to-null behavior
// -----------------------------------------------------------------------------

Deno.test("assembleTrainingProfile - null row → null (legacy / no profile)", () => {
  assertEquals(assembleTrainingProfile(null), null);
  // deno-lint-ignore no-explicit-any
  assertEquals(assembleTrainingProfile(undefined as any), null);
});

Deno.test("assembleTrainingProfile - legacy user (onboarding_complete_v2=false) → null even with level set", () => {
  // Design doc §6 says `training_profile == null` exactly when the user
  // hasn't completed onboarding v2. The packet field collapses to null so the
  // future prompt rule can branch on `null` to surface a banner. Legacy users
  // with `level=2` from the old 5-step flow STILL collapse — the prompt shouldn't
  // act on partial data; it should ask the user to fill in the new flow.
  const out = assembleTrainingProfile({
    level: 2,
    equipment_access: null,
    training_days_per_week: null,
    preferred_session_minutes: null,
    preferred_training_window: null,
    movement_dislikes: [],
    motivation_text: null,
    onboarding_complete_v2: false,
  });
  assertEquals(out, null);
});

Deno.test("assembleTrainingProfile - v2 user with all fields populated → full block", () => {
  const row = {
    level: 2,
    equipment_access: "home_gym_full",
    training_days_per_week: 4,
    preferred_session_minutes: 45,
    preferred_training_window: "evening",
    movement_dislikes: ["running", "box jumps"],
    motivation_text: "Training for Hyrox in 12 weeks",
    onboarding_complete_v2: true,
  };
  const out = assembleTrainingProfile(row);
  assert(out !== null, "Expected non-null profile for v2 user");
  const p = out as TrainingProfile;
  assertEquals(p.level, "intermediate");
  assertEquals(p.equipment_access, "home_gym_full");
  assertEquals(p.days_per_week, 4);
  assertEquals(p.preferred_session_minutes, 45);
  assertEquals(p.preferred_training_window, "evening");
  assertEquals(p.movement_dislikes, ["running", "box jumps"]);
  assertEquals(p.motivation_text, "Training for Hyrox in 12 weeks");
  assertEquals(p.onboarding_complete_v2, true);
});

Deno.test("assembleTrainingProfile - v2 user who skipped step 6 → sparse block (all trainer fields null, no crash)", () => {
  // Every skippable field is null; user only completed v2 (gating flag true).
  // The block is still surfaced so the prompt can speak to "you have a profile
  // but didn't tell me your equipment yet" with grace.
  const out = assembleTrainingProfile({
    level: null,
    equipment_access: null,
    training_days_per_week: null,
    preferred_session_minutes: null,
    preferred_training_window: null,
    movement_dislikes: [],
    motivation_text: null,
    onboarding_complete_v2: true,
  });
  assert(out !== null, "Expected non-null profile (collapse rule is gated on v2 flag, not field nullness)");
  const p = out as TrainingProfile;
  assertEquals(p.level, null);
  assertEquals(p.equipment_access, null);
  assertEquals(p.days_per_week, null);
  assertEquals(p.preferred_session_minutes, null);
  assertEquals(p.preferred_training_window, null);
  assertEquals(p.movement_dislikes, []);
  assertEquals(p.motivation_text, null);
  assertEquals(p.onboarding_complete_v2, true);
});

Deno.test("assembleTrainingProfile - bad types from DB coerce to null (defensive)", () => {
  // Simulate a DB row with unexpected types — packet must not crash on a single
  // bad row, the resolver path is forgiving by design.
  const out = assembleTrainingProfile({
    level: "two" as unknown as number,         // wrong type
    equipment_access: 42 as unknown as string,  // wrong type
    training_days_per_week: "4" as unknown as number, // wrong type
    preferred_session_minutes: null,
    preferred_training_window: null,
    movement_dislikes: "running" as unknown as unknown[], // wrong type (string not array)
    motivation_text: 500 as unknown as string, // wrong type
    onboarding_complete_v2: true,
  });
  assert(out !== null);
  const p = out as TrainingProfile;
  assertEquals(p.level, null);                 // "two" not in {1,2,3}
  assertEquals(p.equipment_access, null);
  assertEquals(p.days_per_week, null);
  assertEquals(p.movement_dislikes, []);       // non-array filters to empty
  assertEquals(p.motivation_text, null);
});

Deno.test("assembleTrainingProfile - movement_dislikes filters to string entries only (mixed array defensive)", () => {
  const out = assembleTrainingProfile({
    level: null,
    equipment_access: null,
    training_days_per_week: null,
    preferred_session_minutes: null,
    preferred_training_window: null,
    movement_dislikes: ["running", 42, "box jumps", null, "ohp", {}],
    motivation_text: null,
    onboarding_complete_v2: true,
  });
  assert(out !== null);
  assertEquals(out.movement_dislikes, ["running", "box jumps", "ohp"]);
});

Deno.test("assembleTrainingProfile - integer level 1..3 maps to text vocabulary through the block", () => {
  // Integration check: levelIntToText is reachable via the projection helper
  // (i.e. exported cleanly), and the boundary values all map correctly.
  for (const [n, expected] of [[1, "beginner"], [2, "intermediate"], [3, "advanced"]] as const) {
    const out = assembleTrainingProfile({
      level: n,
      equipment_access: null,
      training_days_per_week: null,
      preferred_session_minutes: null,
      preferred_training_window: null,
      movement_dislikes: [],
      motivation_text: null,
      onboarding_complete_v2: true,
    });
    assertEquals(out?.level, expected, `level=${n} should map to '${expected}'`);
  }
});

// -----------------------------------------------------------------------------
// M-007 cycle 35 (mirror): residual hip / lower-back / elbow / shoulder gaps.
// hip: fire hydrant, donkey kick, frog pump
// lower-back: pendlay, t bar, t-bar, seal row
// elbow: skull crusher (singular with space)
// shoulder: viking press, bradford press, klokov press
// (Mirrors safety.test.ts, dual-source drift guard per M-016.)
// -----------------------------------------------------------------------------

Deno.test("checkViolations - severe hip: now blocks fire hydrant / donkey kick / frog pump (M-007 cycle 35)", () => {
  // M-007 cycle 35 mirror: three new compound keywords close hip backstop gaps.
  const result = checkViolations(
    [
      { name: "Fire Hydrant" },
      { name: "Banded Fire Hydrant" },
      { name: "Donkey Kicks" },
      { name: "Banded Donkey Kicks" },
      { name: "Frog Pump" },
      { name: "Reverse Frog Pump" },
      // Existing hip keywords still work
      { name: "Hip Thrust" },
      { name: "Glute Bridge" },
      // Negative controls
      { name: "Lat Pulldown" },
      { name: "Bicep Curl" },
    ],
    [{ restriction_type: null, body_part: "Right Hip" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Fire Hydrant"));
  assert(flagged.has("Banded Fire Hydrant"));
  assert(flagged.has("Donkey Kicks"));
  assert(flagged.has("Banded Donkey Kicks"));
  assert(flagged.has("Frog Pump"));
  assert(flagged.has("Reverse Frog Pump"));
  assert(flagged.has("Hip Thrust"));
  assert(flagged.has("Glute Bridge"));
  assert(!flagged.has("Lat Pulldown"));
  assert(!flagged.has("Bicep Curl"));
  assertEquals(result.length, 8);
});

Deno.test("checkViolations - new hip keywords don't fire on knee / shoulder / lower-back / elbow / groin injury (no cross-region leakage)", () => {
  // Cycle 35 mirror companion leakage guard for fire hydrant / donkey kick / frog pump.
  const newHipExercises = [
    { name: "Fire Hydrant" },
    { name: "Donkey Kicks" },
    { name: "Frog Pump" },
  ];
  const otherRegions = [
    { body_part: "Right Knee", label: "knee" },
    { body_part: "Right Shoulder", label: "shoulder" },
    { body_part: "Lower Back", label: "lower-back" },
    { body_part: "Left Elbow", label: "elbow" },
    { body_part: "Right Groin", label: "groin" },
  ];
  for (const { body_part, label } of otherRegions) {
    const res = checkViolations(newHipExercises, [{ restriction_type: null, body_part }]);
    assertEquals(
      res,
      [],
      `fire hydrant / donkey kick / frog pump must not fire on ${label} injury (body_part="${body_part}")`,
    );
  }
});

Deno.test("checkViolations - severe lower-back: now blocks pendlay / t-bar row / seal row (M-007 cycle 35)", () => {
  // M-007 cycle 35 mirror: four new compound keywords close lower-back backstop gaps.
  const result = checkViolations(
    [
      { name: "Pendlay Row" },
      { name: "Strict Pendlay Row" },
      { name: "T Bar Row" },
      { name: "T-Bar Row" },
      { name: "Chest-Supported Seal Row" },
      { name: "Dumbbell Seal Row" },
      // Existing lower-back keywords still work
      { name: "Deadlift" },
      { name: "Good Morning" },
      { name: "Rack Pull" },
      { name: "Jefferson Curl" },
      // Negative controls
      { name: "Lat Pulldown" },
      { name: "Bicep Curl" },
    ],
    [{ restriction_type: null, body_part: "Lower Back" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Pendlay Row"));
  assert(flagged.has("Strict Pendlay Row"));
  assert(flagged.has("T Bar Row"));
  assert(flagged.has("T-Bar Row"));
  assert(flagged.has("Chest-Supported Seal Row"));
  assert(flagged.has("Dumbbell Seal Row"));
  assert(flagged.has("Deadlift"));
  assert(flagged.has("Good Morning"));
  assert(flagged.has("Rack Pull"));
  assert(flagged.has("Jefferson Curl"));
  assert(!flagged.has("Lat Pulldown"));
  assert(!flagged.has("Bicep Curl"));
  assertEquals(result.length, 10);
});

Deno.test("checkViolations - new lower-back keywords don't fire on knee / shoulder / elbow / groin injury (no cross-region leakage)", () => {
  // Cycle 35 mirror companion leakage guard for pendlay / t bar / t-bar / seal row.
  const newLBExercises = [
    { name: "Pendlay Row" },
    { name: "T Bar Row" },
    { name: "T-Bar Row" },
    { name: "Seal Row" },
  ];
  const otherRegions = [
    { body_part: "Right Knee", label: "knee" },
    { body_part: "Right Shoulder", label: "shoulder" },
    { body_part: "Left Elbow", label: "elbow" },
    { body_part: "Right Groin", label: "groin" },
  ];
  for (const { body_part, label } of otherRegions) {
    const res = checkViolations(newLBExercises, [{ restriction_type: null, body_part }]);
    assertEquals(
      res,
      [],
      `pendlay / t bar row / seal row must not fire on ${label} injury (body_part="${body_part}")`,
    );
  }
});

Deno.test("checkViolations - severe elbow: now blocks skull crusher (M-007 cycle 35)", () => {
  // M-007 cycle 35 mirror: skull crusher (singular with space) fills 1-variant gap.
  const result = checkViolations(
    [
      { name: "Skull Crusher" },
      { name: "EZ Bar Skull Crusher" },
      // Existing elbow keywords still work
      { name: "Bicep Curl" },
      { name: "Tricep Extension" },
      { name: "Tricep Pushdown" },
      // Negative controls
      { name: "Lat Pulldown" },
      { name: "Deadlift" },
    ],
    [{ restriction_type: null, body_part: "Left Elbow" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Skull Crusher"));
  assert(flagged.has("EZ Bar Skull Crusher"));
  assert(flagged.has("Bicep Curl"));
  assert(flagged.has("Tricep Extension"));
  assert(flagged.has("Tricep Pushdown"));
  assert(!flagged.has("Lat Pulldown"));
  assert(!flagged.has("Deadlift"));
  assertEquals(result.length, 5);
});

Deno.test("checkViolations - new elbow keyword (skull crusher) doesn't fire on knee / lower-back / shoulder injury (no cross-region leakage)", () => {
  // Cycle 35 mirror companion leakage guard for skull crusher (singular with space).
  const newElbowExercises = [
    { name: "Skull Crusher" },
    { name: "EZ Bar Skull Crusher" },
  ];
  const otherRegions = [
    { body_part: "Right Knee", label: "knee" },
    { body_part: "Lower Back", label: "lower-back" },
    { body_part: "Right Shoulder", label: "shoulder" },
  ];
  for (const { body_part, label } of otherRegions) {
    const res = checkViolations(newElbowExercises, [{ restriction_type: null, body_part }]);
    assertEquals(
      res,
      [],
      `skull crusher (singular with space) must not fire on ${label} injury (body_part="${body_part}")`,
    );
  }
});

Deno.test("checkViolations - severe shoulder: now blocks viking press / bradford press / klokov press (M-007 cycle 35)", () => {
  // M-007 cycle 35 mirror: three new OHP-variant keywords close shoulder backstop gaps.
  const result = checkViolations(
    [
      { name: "Viking Press" },
      { name: "Lever Viking Press" },
      { name: "Bradford Press" },
      { name: "Rack Bradford Press" },
      { name: "Klokov Press" },
      { name: "Hybrid Klokov Press" },
      // Existing shoulder keywords still work
      { name: "Overhead Press" },
      { name: "Arnold Press" },
      { name: "Z Press" },
      // Negative controls
      { name: "Lat Pulldown" },
      { name: "Leg Extension" },
    ],
    [{ restriction_type: null, body_part: "Right Shoulder" }],
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Viking Press"));
  assert(flagged.has("Lever Viking Press"));
  assert(flagged.has("Bradford Press"));
  assert(flagged.has("Rack Bradford Press"));
  assert(flagged.has("Klokov Press"));
  assert(flagged.has("Hybrid Klokov Press"));
  assert(flagged.has("Overhead Press"));
  assert(flagged.has("Arnold Press"));
  assert(flagged.has("Z Press"));
  assert(!flagged.has("Lat Pulldown"));
  assert(!flagged.has("Leg Extension"));
  assertEquals(result.length, 9);
});

Deno.test("checkViolations - new shoulder keywords: zero new leakage to knee / lower-back / groin, pre-existing 'press' cross-region overlap to elbow (M-007 cycle 35)", () => {
  // Cycle 35 mirror companion leakage guard for viking / bradford / klokov press.
  // Mirrors safety.test.ts split: strict zero-violation assertions on
  // knee/lower-back/groin (where the new "viking"/"bradford"/"klokov"
  // substrings introduce no overlap), plus the pre-existing "press"
  // cross-region overlap to elbow (matches the SEVERE_BODYPART_BANS.elbow
  // 'press' keyword — also pre-existing in cycle 28 — no new leak).
  const newShoulderExercises = [
    { name: "Viking Press" },
    { name: "Bradford Press" },
    { name: "Klokov Press" },
  ];
  const strictRegions = [
    { body_part: "Right Knee", label: "knee" },
    { body_part: "Lower Back", label: "lower-back" },
    { body_part: "Right Groin", label: "groin" },
  ];
  for (const { body_part, label } of strictRegions) {
    const res = checkViolations(newShoulderExercises, [{ restriction_type: null, body_part }]);
    assertEquals(
      res,
      [],
      `viking/bradford/klokov must not fire on ${label} injury (zero substring overlap with ${label} list)`,
    );
  }
  // Elbow: only the pre-existing 'press' cross-region trigger fires (3 times,
  // once per new shoulder keyword). No new substring overlap introduced.
  const elbowResult = checkViolations(newShoulderExercises, [
    { restriction_type: null, body_part: "Left Elbow" },
  ]);
  const elbowFlagged = new Set(elbowResult.map((v) => v.exercise));
  assert(
    elbowFlagged.has("Viking Press"),
    "'press' substring match fires pre-existing elbow cross-region for Viking Press",
  );
  assert(
    elbowFlagged.has("Bradford Press"),
    "'press' substring match fires pre-existing elbow cross-region for Bradford Press",
  );
  assert(
    elbowFlagged.has("Klokov Press"),
    "'press' substring match fires pre-existing elbow cross-region for Klokov Press",
  );
  assertEquals(
    elbowResult.length,
    3,
    "exactly 3 pre-existing cross-region triggers fire on elbow, no new leaks from cycle 35 shoulder additions",
  );
});

// -----------------------------------------------------------------------------
// summarizeLogged  (M-005 mitigation)
// -----------------------------------------------------------------------------
// Defensive trim for the per-exercise `logged` field. The field's actual shape
// in prod is undeclared (jsonb is schemaless), so the helper must pass through
// any non-array shape unchanged and only trim when it sees an array of >2 sets.

Deno.test("summarizeLogged - null and undefined collapse to null", () => {
  assertEquals(summarizeLogged(null), null);
  // deno-lint-ignore no-explicit-any
  assertEquals(summarizeLogged(undefined as any), null);
});

Deno.test("summarizeLogged - empty array stays empty (don't synthesize data)", () => {
  assertEquals(summarizeLogged([]), []);
});

Deno.test("summarizeLogged - single-element array stays single-element", () => {
  const single = [{ set: 1, weight: 100, reps: 8 }];
  assertEquals(summarizeLogged(single), single);
});

Deno.test("summarizeLogged - two-element array stays two-element (no-op)", () => {
  const two = [
    { set: 1, weight: 100, reps: 8 },
    { set: 2, weight: 100, reps: 7 },
  ];
  assertEquals(summarizeLogged(two), two);
});

Deno.test("summarizeLogged - 5-set array trims to [first, last] (M-005 mitigation)", () => {
  const five = [
    { set: 1, weight: 60, reps: 10 },
    { set: 2, weight: 80, reps: 8 },
    { set: 3, weight: 100, reps: 6 },
    { set: 4, weight: 100, reps: 5 },
    { set: 5, weight: 90, reps: 6 },
  ];
  const out = summarizeLogged(five) as Array<Record<string, unknown>>;
  assertEquals(out.length, 2);
  assertEquals(out[0], five[0]);   // opening work
  assertEquals(out[1], five[4]);   // closing work
});

Deno.test("summarizeLogged - object shape passes through unchanged (defensive against shape drift)", () => {
  // A pre-summarized object (e.g. {top_set, total_volume}) is already bounded
  // by the writer — don't second-guess the shape.
  const summary = { top_set: { weight: 100, reps: 8 }, total_sets: 3, total_volume: 2400 };
  assertEquals(summarizeLogged(summary), summary);
});

Deno.test("summarizeLogged - scalar values pass through unchanged (defensive against future writers)", () => {
  // A writer might one day log a single string ("skipped") or a count. Don't
  // drop the data on the floor just because it's not an array.
  assertEquals(summarizeLogged("skipped"), "skipped");
  assertEquals(summarizeLogged(42), 42);
  assertEquals(summarizeLogged(true), true);
});

Deno.test("summarizeLogged - 1000-set pathological input trims to 2 elements (token-bomb guard)", () => {
  // Worst-case: an athlete with deep history has 1000 set rows. Without the
  // trim this would ship ~1000 objects * ~4 fields = ~4000 tokens per
  // exercise. The trim caps that at 2 elements regardless of input length.
  const huge = Array.from({ length: 1000 }, (_, i) => ({ set: i + 1, weight: 100, reps: 5 }));
  const out = summarizeLogged(huge) as Array<Record<string, unknown>>;
  assertEquals(out.length, 2);
  assertEquals(out[0], huge[0]);
  assertEquals(out[1], huge[999]);
});
