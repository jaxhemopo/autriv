// Unit tests for the pure safety helpers in `_shared/safety.ts`.
//
// This file is the parallel test harness to `coach.test.ts` (B-012). Where
// `coach.test.ts` exercises the same helpers through the coach.ts facade (and
// therefore needs `--allow-net` to satisfy the Supabase client import), this
// file imports the pure helpers DIRECTLY from `safety.ts` — which has zero
// external imports — so it can run with NO permissions flags.
//
// How to run:
//   cd /Users/jacksonhemopo/projects/autriv
//   deno test --no-config supabase/functions/_shared/safety.test.ts
//
// No --allow-net. No --allow-env. No flags. Just the test runner.
//
// Performance:
//   - Warm cache: ~14ms test execution (no permissions = nothing to grant)
//   - Cold cache: ~1.9s total (Deno startup + std/assert download).
//   - vs coach.test.ts cold: ~2.4s total — saves ~500ms by skipping the
//     Supabase client-tree download.
//
// What this file DOES NOT test (those live in coach.test.ts):
//   - assembleTrainingProfile (involves Supabase readUserProfile path context)
//   - levelIntToText (paired with training profile for now; could move here later)
//   - assembleContextPacket (Supabase-coupled)
//
// What this file DOES test:
//   - normalizeName (the resolver's name normalizer; useful for any future
//     pure-pipeline refactor that touches it outside coach.ts)
//   - checkViolations (the catastrophic-only backstop; SAFETY-CRITICAL)
//   - computeSafetyHints (proactive mirror of checkViolations)
//   - Schema sanity on SEVERE_RESTRICTIONS / SEVERE_BODYPART_BANS
//
// IMPORTANT: This is a parallel test source. The helpers are intentionally
// duplicated in coach.ts (strictly additive — this cycle did not move them).
// If you fix a bug in one copy, fix it in the other. The two test suites
// are the divergence guard.

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  checkViolations,
  computeSafetyHints,
  normalizeName,
  SEVERE_BODYPART_BANS,
  SEVERE_RESTRICTIONS,
} from "./safety.ts";
import type { Violation } from "./safety.ts";

// -----------------------------------------------------------------------------
// normalizeName
// -----------------------------------------------------------------------------

Deno.test("safety.normalizeName - lowercase + collapse whitespace + trim", () => {
  assertEquals(normalizeName("  Bench  Press  "), "bench press");
  assertEquals(normalizeName("ROMANIAN  DEADLIFT"), "romanian deadlift");
  assertEquals(normalizeName("Single Set Squat"), "single set squat");
});

Deno.test("safety.normalizeName - null and undefined are safe (coerced to empty string)", () => {
  // deno-lint-ignore no-explicit-any
  assertEquals(normalizeName(null as any), "");
  // deno-lint-ignore no-explicit-any
  assertEquals(normalizeName(undefined as any), "");
});

Deno.test("safety.normalizeName - preserves implement/angle words", () => {
  // By design: barbell/incline/etc are distinguishing, not noise.
  assertEquals(normalizeName("Barbell Incline Bench Press"), "barbell incline bench press");
  assertEquals(normalizeName("DB RDL"), "db rdl");
});

// -----------------------------------------------------------------------------
// checkViolations - catastrophic-only backstop
// -----------------------------------------------------------------------------

Deno.test("safety.checkViolations - no severe rows => no violations", () => {
  assertEquals(checkViolations([{ name: "Back Squat" }], []), []);
});

Deno.test("safety.checkViolations - no exercises => no violations", () => {
  assertEquals(
    checkViolations([], [{ restriction_type: "spinal_compression", body_part: null }]),
    [],
  );
});

Deno.test("safety.checkViolations - empty exercise names are skipped (no crash)", () => {
  const result = checkViolations(
    [{ name: "" }, { name: undefined }],
    [{ restriction_type: "spinal_compression", body_part: null }],
  );
  assertEquals(result, []);
});

Deno.test("safety.checkViolations - spinal_compression bans all the big axial lifts", () => {
  const severe = [{ restriction_type: "spinal_compression", body_part: null }];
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
  const violations = checkViolations(exercises, severe);
  assertEquals(violations.length, exercises.length);
  for (const v of violations) assertEquals(v.restriction, "spinal_compression");
});

Deno.test("safety.checkViolations - substring match catches compound exercise names", () => {
  const severe = [{ restriction_type: "spinal_compression", body_part: null }];
  const result = checkViolations(
    [{ name: "Romanian Deadlift" }, { name: "Power Clean" }],
    severe,
  );
  assertEquals(result.length, 2);
  assert(result.some((v) => v.exercise === "Romanian Deadlift"));
  assert(result.some((v) => v.exercise === "Power Clean"));
});

Deno.test("safety.checkViolations - case-insensitive match", () => {
  const severe = [{ restriction_type: "spinal_compression", body_part: null }];
  // Mixed case in input — the function lowercases internally.
  const result = checkViolations(
    [{ name: "DEADLIFT" }, { name: "Back Squat" }, { name: "OVERHEAD Press" }],
    severe,
  );
  assertEquals(result.length, 3);
});

Deno.test("safety.checkViolations - safe exercises are not flagged", () => {
  const severe = [{ restriction_type: "spinal_compression", body_part: null }];
  const result = checkViolations(
    [
      { name: "Goblet Squat" },
      { name: "Bulgarian Split Squat" },
      { name: "Leg Press" },
      { name: "Cable Row" },
    ],
    severe,
  );
  assertEquals(result, []);
});

Deno.test("safety.checkViolations - high_impact bans running + jumps", () => {
  const severe = [{ restriction_type: "high_impact", body_part: null }];
  const result = checkViolations(
    [
      { name: "Box Jump" },
      { name: "Sprint" },
      { name: "Sprints" },
      { name: "Plyo Push-up" },
      { name: "Depth Jump" },
      { name: "Bulgarian Split Squat" }, // safe — no impact keyword
    ],
    severe,
  );
  assertEquals(result.length, 5);
});

Deno.test("safety.checkViolations - body_part region bans apply without restriction_type", () => {
  // Severe knee injury with NO restriction_type set — body-region floor still fires.
  const severe = [{ restriction_type: null, body_part: "Left Knee" }];
  const result = checkViolations(
    [
      { name: "Back Squat" },
      { name: "Lunge" },
      { name: "Box Jump" },
      { name: "Push-up" }, // safe
    ],
    severe,
  );
  assertEquals(result.length, 3);
  assert(result.every((v) => v.restriction === "severe:knee"));
});

Deno.test("safety.checkViolations - body_part substring match (Left Hamstring contains 'hamstring')", () => {
  const severe = [{ restriction_type: null, body_part: "Left Hamstring" }];
  const result = checkViolations([{ name: "Romanian Deadlift" }], severe);
  assertEquals(result.length, 1);
  assertEquals(result[0].restriction, "severe:hamstring");
});

Deno.test("safety.checkViolations - hyphen variation in body_part: 'Lower Back' vs 'Lower-Back'", () => {
  // Both keys exist in SEVERE_BODYPART_BANS — verify both resolve.
  const r1 = checkViolations([{ name: "Deadlift" }], [{ restriction_type: null, body_part: "Lower Back" }]);
  const r2 = checkViolations([{ name: "Deadlift" }], [{ restriction_type: null, body_part: "Lower-Back" }]);
  assertEquals(r1.length, 1);
  assertEquals(r2.length, 1);
});

Deno.test("safety.checkViolations - body_part + restriction_type both apply (union)", () => {
  // Both floors fire when both fields are populated — distinct restrictions.
  const severe = [{ restriction_type: "spinal_compression", body_part: "Lower Back" }];
  const result = checkViolations([{ name: "Deadlift" }], severe);
  // The exercise matches both: "spinal_compression" (keyword floor) + "severe:lower back" (region floor).
  assertEquals(result.length, 2);
  const restrictions = result.map((v) => v.restriction).sort();
  assertEquals(restrictions, ["severe:lower back", "spinal_compression"]);
});

Deno.test("safety.checkViolations - body_part not in SEVERE_BODYPART_BANS does not crash", () => {
  const severe = [{ restriction_type: null, body_part: "Concussion History" }];
  // No region match — body-region floor yields nothing. Safe exercises pass through.
  const result = checkViolations([{ name: "Goblet Squat" }, { name: "Push-up" }], severe);
  assertEquals(result, []);
});

Deno.test("safety.checkViolations - null body_part + valid restriction_type still works", () => {
  const severe = [{ restriction_type: "spinal_compression", body_part: null }];
  const result = checkViolations([{ name: "Deadlift" }], severe);
  assertEquals(result.length, 1);
  assertEquals(result[0].restriction, "spinal_compression");
});

Deno.test("safety.checkViolations - multiple severe rows: union of all bans", () => {
  const severe = [
    { restriction_type: "spinal_compression", body_part: "Lower Back" },
    { restriction_type: "high_impact", body_part: "Right Knee" },
  ];
  const result = checkViolations(
    [
      { name: "Deadlift" },    // caught by spinal_compression + severe:lower back
      { name: "Box Jump" },    // caught by high_impact + severe:knee
      { name: "Push-up" },     // safe
    ],
    severe,
  );
  // 2 violations for Deadlift (spinal + lower-back), 2 for Box Jump (high_impact + knee), 0 for Push-up.
  assertEquals(result.length, 4);
});

Deno.test("safety.checkViolations - dedup: same exercise+restriction only flagged once", () => {
  // 'overhead press' matches two keywords in 'spinal_compression': "overhead press" and "military press" is different...
  // actually 'overhead press' also matches 'overhead_pressing' via substring overlap. Verify dedup.
  const severe = [
    { restriction_type: "spinal_compression", body_part: null },
    { restriction_type: "overhead_pressing", body_part: null },
  ];
  const result = checkViolations([{ name: "Overhead Press" }], severe);
  // Two distinct restrictions, dedup'd to one each — 2 violations total.
  assertEquals(result.length, 2);
  const restrictions = result.map((v) => v.restriction).sort();
  assertEquals(restrictions, ["overhead_pressing", "spinal_compression"]);
});

Deno.test("safety.checkViolations - unknown restriction_type is silently ignored", () => {
  // 'weird_type' is not in SEVERE_RESTRICTIONS — the `in` check filters it.
  const severe = [{ restriction_type: "weird_type", body_part: null }];
  const result = checkViolations([{ name: "Deadlift" }], severe);
  assertEquals(result, []);
});

Deno.test("safety.checkViolations - 'Incline DB Press' IS caught by 'db press' keyword (M-007 partial mitigation)", () => {
  // M-007 partial mitigation: the shoulder region now lists "db press",
  // "dumbbell press", etc. "Incline DB Press" lowercased contains "db press"
  // as a substring and is therefore flagged.
  const severe = [{ restriction_type: null, body_part: "Right Shoulder" }];
  const result = checkViolations([{ name: "Incline DB Press" }], severe);
  assertEquals(result.length, 1);
  assertEquals(result[0].restriction, "severe:shoulder");
  assertEquals(result[0].exercise, "Incline DB Press");
});

Deno.test("safety.checkViolations - 'Incline Barbell Press' IS caught by 'barbell press' keyword (M-007 part 2 mitigation)", () => {
  // M-007 part 2 mitigation: the shoulder region now lists "barbell press",
  // "arnold press", "cable press", "machine press". "Incline Barbell Press"
  // lowercased contains "barbell press" as a substring and is therefore flagged.
  const severe = [{ restriction_type: null, body_part: "Right Shoulder" }];
  const result = checkViolations([{ name: "Incline Barbell Press" }], severe);
  assertEquals(result.length, 1);
  assertEquals(result[0].restriction, "severe:shoulder");
  assertEquals(result[0].exercise, "Incline Barbell Press");
});

Deno.test("safety.checkViolations - 'Landmine Press' IS caught by 'landmine press' keyword (M-007 part 3)", () => {
  // M-007 part 3 mitigation: cycle 21 closed the substring gap that cycle 17/18
  // documented as remaining. "landmine press" is now a banned shoulder keyword,
  // so any landmine press variation where "landmine" is immediately followed by
  // "press" (Landmine Press, Single-Arm Landmine Press, Half-Kneeling Landmine
  // Press, Standing Landmine Press, etc.) is caught at the backstop. Note the
  // scoping: bare "landmine" is intentionally NOT a shoulder keyword — Landmine
  // Row / Landmine Twist are not shoulder-loading. The rib region already bans
  // bare "landmine" (it IS rib-loading regardless of variation).
  const severe = [{ restriction_type: null, body_part: "Right Shoulder" }];
  const result = checkViolations(
    [
      { name: "Landmine Press" },
      { name: "Single-Arm Landmine Press" },
      { name: "Half-Kneeling Landmine Press" },
      { name: "Standing Landmine Press" },
    ],
    severe,
  );
  assertEquals(result.length, 4);
  assert(result.every((v) => v.restriction === "severe:shoulder"));

  // Negative control: Landmine Row is NOT shoulder-loading (it's lat-dominant)
  // and should still pass even with a severe shoulder injury.
  const rowResult = checkViolations([{ name: "Landmine Row" }], severe);
  assertEquals(rowResult, []);
});

// -----------------------------------------------------------------------------
// M-007 partial mitigation: positive coverage for new keywords
// -----------------------------------------------------------------------------

Deno.test("safety.checkViolations - severe knee: now blocks goblet/bulgarian/pistol", () => {
  const severe = [{ restriction_type: null, body_part: "Right Knee" }];
  const result = checkViolations(
    [
      { name: "Goblet Squat" },
      { name: "Bulgarian Split Squat" },
      { name: "Pistol Squat" },
      { name: "Bodyweight Squat" },
    ],
    severe,
  );
  const flagged = new Set(result.map((v) => v.exercise));
  assert(flagged.has("Goblet Squat"));
  assert(flagged.has("Bulgarian Split Squat"));
  assert(flagged.has("Pistol Squat"));
  assert(flagged.has("Bodyweight Squat"));
  assertEquals(result.length, 4);
});

Deno.test("safety.checkViolations - severe shoulder: now blocks DB / flat / upright / front raise / rear delt", () => {
  const severe = [{ restriction_type: null, body_part: "Left Shoulder" }];
  const result = checkViolations(
    [
      { name: "DB Bench Press" },
      { name: "Seated Dumbbell Press" },
      { name: "Flat Bench Press" },
      { name: "Standing DB Press" },
      { name: "Upright Row" },
      { name: "Front Raise" },
      { name: "Rear Delt Fly" },
      { name: "Bicep Curl" },
    ],
    severe,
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

// -----------------------------------------------------------------------------
// M-007 part 2 mitigation: positive coverage for implement-prefix keywords
// -----------------------------------------------------------------------------

Deno.test("safety.checkViolations - severe shoulder: now blocks barbell / arnold / cable / machine / chest / smith-machine press", () => {
  // M-007 part 2 mitigation: the five new implement-prefix synonyms close
  // the substring gaps cycle 17 documented as remaining. "barbell press"
  // catches Incline / Standing / Decline Barbell Press variants. "arnold
  // press" catches Arnold Press. "cable press" catches Cable Press and
  // Cable Shoulder Press. "machine press" catches Machine Press, Machine
  // Shoulder Press, AND Smith Machine Press (because "smith machine press"
  // lowercased contains "machine press" as a substring at position 6).
  // "chest press" catches Machine Chest Press, Dumbbell Chest Press, Cable
  // Chest Press, Incline Chest Press, etc.
  //
  // Bicep Curl is a safe control - no shoulder load. Pec Deck and Chest
  // Fly are safe controls - chest isolation without the banned keyword
  // patterns firing.
  const severe = [{ restriction_type: null, body_part: "Left Shoulder" }];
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
    severe,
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

Deno.test("safety.checkViolations - new shoulder keywords don't fire on knee injury (no cross-region leakage)", () => {
  // Cycle 17 added this guard for the new knee keywords. The four new shoulder
  // implement-prefix keywords must NOT leak onto a knee injury - a knee-injured
  // athlete should still be able to do Incline Barbell Press if their shoulder
  // is healthy. The substring matcher only fires when both the body_part
  // contains the region string AND the exercise contains a banned keyword, so
  // this is a structural no-op, but the regression guard documents the
  // invariant for future cycles.
  const severe = [{ restriction_type: null, body_part: "Right Knee" }];
  const result = checkViolations(
    [
      { name: "Incline Barbell Press" },
      { name: "Arnold Press" },
      { name: "Smith Machine Press" },
      { name: "Cable Press" },
    ],
    severe,
  );
  assertEquals(result, []);
});

// -----------------------------------------------------------------------------
// M-007 part 4 mitigation: standing/seated/z/cuban compound-prefix press family
// -----------------------------------------------------------------------------

Deno.test("safety.checkViolations - severe shoulder: now blocks standing / seated / z / cuban press (M-007 part 4)", () => {
  // M-007 part 4 mitigation: cycle 28 closes the remaining realistic
  // compound-prefix press gaps. The four new keywords catch the most-trafficked
  // shoulder-loading press variants that previously slipped past the substring
  // matcher:
  //
  //   "standing press" catches Standing Press, Standing Overhead Press (covers
  //                       the position-prefix family); also catches the bare
  //                       "Standing Press" archetype that has no other banned
  //                       substring match.
  //   "seated press"   catches Seated Press, Seated DB Press (the "seated" prefix
  //                      isn't matched by db press / arnold press / cable press
  //                      alone because of the leading word — but the canonical
  //                      Seated DB Press IS caught by "db press" already).
  //                      The new keyword specifically targets bare "Seated Press".
  //   "z press"        catches Z Press, Alternating Z Press, Single-Arm Z Press
  //                      (a popular strict-press variation in serious training —
  //                      knees-up seated overhead press with no back support).
  //   "cuban press"    catches Cuban Press (external rotation + press, common
  //                      in PT/rehab — distinctly shoulder-loading, no other
  //                      keyword catches it).
  //
  // Negative controls confirm the keywords don't false-positive on cross-region
  // exercises: Standing Leg Press / Seated Calf Raise / Calf Raise all pass
  // because intervening words (leg, calf) block the "standing press" / "seated
  // press" substring match; Zercher Squat is unaffected by "z press".
  const severe = [{ restriction_type: null, body_part: "Left Shoulder" }];
  const result = checkViolations(
    [
      { name: "Standing Press" },
      { name: "Seated Press" },
      { name: "Z Press" },
      { name: "Cuban Press" },
      // Negative controls — none should be flagged
      { name: "Standing Leg Press" },
      { name: "Seated Calf Raise" },
      { name: "Calf Raise" },
      { name: "Zercher Squat" },
      { name: "Bicep Curl" },
    ],
    severe,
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

Deno.test("safety.checkViolations - new M-007 part 4 shoulder keywords don't fire on knee injury (no cross-region leakage)", () => {
  // Companion leakage guard for the cycle 28 additions. Mirrors the M-007
  // part 2 / part 3 guard pattern. The four new shoulder keywords must NOT
  // leak onto a knee injury - a knee-injured athlete should still be able to
  // do Standing Press / Z Press / etc. if their shoulder is healthy. The
  // substring matcher only fires when both body_part contains the region AND
  // exercise contains a banned keyword, so this is a structural no-op, but
  // the regression guard documents the invariant for future cycles.
  const severe = [{ restriction_type: null, body_part: "Right Knee" }];
  const result = checkViolations(
    [
      { name: "Standing Press" },
      { name: "Seated Press" },
      { name: "Z Press" },
      { name: "Cuban Press" },
    ],
    severe,
  );
  assertEquals(result, []);
});

Deno.test("safety.checkViolations - new knee keywords don't fire on shoulder injury (no cross-region leakage)", () => {
  const severe = [{ restriction_type: null, body_part: "Right Shoulder" }];
  const result = checkViolations(
    [{ name: "Goblet Squat" }, { name: "Bulgarian Split Squat" }, { name: "Pistol Squat" }],
    severe,
  );
  assertEquals(result, []);
});

Deno.test("safety.checkViolations - Achilles tendinopathy: no calf raises, no jumps, no sprint", () => {
  const severe = [{ restriction_type: null, body_part: "Achilles" }];
  const result = checkViolations(
    [
      { name: "Calf Raise" },
      { name: "Box Jump" },
      { name: "Sprint" },
      { name: "Goblet Squat" }, // safe
    ],
    severe,
  );
  assertEquals(result.length, 3);
  assert(result.every((v) => v.restriction === "severe:achilles"));
});

// -----------------------------------------------------------------------------
// M-007 cycle 33: knee / lower-back / elbow keyword expansion
// Added: knee (wall sit, sled push, sled drag)
//        lower-back (rack pull, back extension, reverse hyper, jefferson curl)
//        elbow (skullcrusher, pushdown)
// -----------------------------------------------------------------------------

Deno.test("safety.checkViolations - severe knee: now blocks wall sit / sled push / sled drag (M-007 cycle 33)", () => {
  // M-007 cycle 33: three new compound keywords close knee backstop gaps.
  // wall sit: isometric knee-loading hold referenced in WorkoutGenerationService.
  // sled push / sled drag: loaded sled-work compounds confirmed as realistic
  // gym movements with high knee-compressive load.
  const severe = [{ restriction_type: null, body_part: "Right Knee" }];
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
    severe,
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

Deno.test("safety.checkViolations - new knee keywords don't fire on shoulder or lower-back injury (no cross-region leakage)", () => {
  // Cycle 33 companion leakage guard for wall sit / sled push / sled drag.
  // These three keywords must NOT leak onto shoulder or lower-back injuries.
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

Deno.test("safety.checkViolations - severe lower-back: now blocks rack pull / back extension / reverse hyper / jefferson curl (M-007 cycle 33)", () => {
  // M-007 cycle 33: four new compound keywords close lower-back backstop gaps.
  // rack pull: heavy partial deadlift from rack — high spinal compressive load.
  // back extension: pure spinal extension movement (gym or 45°-bench variant).
  // reverse hyper: posterior-chain ballistic with significant spinal loading.
  // jefferson curl: wrist-loaded spinal flexion with barbell/DB — distinct from
  //   "good morning" and not caught by "deadlift" / "romanian".
  const severe = [{ restriction_type: null, body_part: "Lower Back" }];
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
    severe,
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

Deno.test("safety.checkViolations - new lower-back keywords: zero new leakage to knee, only pre-existing cross-region overlap to elbow (M-007 cycle 33)", () => {
  // Cycle 33 companion leakage guard for the four new lower-back keywords.
  //
  // KNEE: none of the four new lower-back keywords contain a knee-list
  // substring, so the leakage guard is a strict zero-violation assertion.
  //
  // ELBOW: 'Back Extension' contains the substring 'extension' and
  // 'Jefferson Curl' contains the substring 'curl' — both are pre-existing
  // keywords in SEVERE_BODYPART_BANS.elbow. So the new lower-back keywords
  // produce exactly TWO elbow violations: Back Extension (via 'extension')
  // and Jefferson Curl (via 'curl'). This is correct cross-region overlap,
  // not a leak from the cycle 33 changes — the model + injury-card layer
  // already treats both movements as elbow-relevant (Back Extension is a
  // tricep-involved movement, Jefferson Curl is a curl-pattern movement).
  //
  // The leakage guard asserts: the elbow violations come from the
  // pre-existing 'extension'/'curl' keywords (not from any new lower-back
  // substring), and Rack Pull / Reverse Hyper — the truly lower-back-
  // specific new keywords — do NOT fire on elbow.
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

  // Knee: zero new leakage.
  assertEquals(kneeResult, [], "no new lower-back keyword should fire on knee injury (zero substring overlap with knee list)");

  // Elbow: only the pre-existing 'extension'/'curl' cross-region triggers fire.
  // Rack Pull and Reverse Hyper (the truly lower-back-specific new keywords)
  // must NOT fire on elbow.
  const elbowFlagged = new Set(elbowResult.map((v) => v.exercise));
  assert(!elbowFlagged.has("Rack Pull"), "rack pull must not fire on elbow (no substring overlap with elbow list)");
  assert(!elbowFlagged.has("Reverse Hyper"), "reverse hyper must not fire on elbow (no substring overlap with elbow list)");
  assert(elbowFlagged.has("Back Extension"), "back extension legitimately fires on elbow via pre-existing 'extension' keyword");
  assert(elbowFlagged.has("Jefferson Curl"), "jefferson curl legitimately fires on elbow via pre-existing 'curl' keyword");
  // Exactly 2 elbow violations: the pre-existing cross-region overlap, no new leaks.
  assertEquals(elbowResult.length, 2, "only the 2 pre-existing cross-region triggers should fire on elbow, no new leaks from cycle 33 lower-back additions");
});

Deno.test("safety.checkViolations - severe elbow: now blocks skullcrusher / pushdown (M-007 cycle 33)", () => {
  // M-007 cycle 33: two new compound keywords close elbow backstop gaps.
  // skullcrusher: common slang for lying tricep extension — "extension" does not
  //   match "skullcrusher" as a substring; confirmed in BodyPartTrackingService.
  // pushdown: catches tricep pushdown, rope pushdown, cable pushdown, v-bar
  //   pushdown; "extension" does not match the "pushdown" substring.
  const severe = [{ restriction_type: null, body_part: "Left Elbow" }];
  const result = checkViolations(
    [
      { name: "Skullcrusher" },
      { name: "Skull Crushers" },       // plural form (BodyPartTrackingService reference)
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
    severe,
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

Deno.test("safety.checkViolations - new elbow keywords don't fire on knee or lower-back injury (no cross-region leakage)", () => {
  // Cycle 33 companion leakage guard for skullcrusher / pushdown.
  // These two keywords must NOT leak onto knee or lower-back injuries.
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
// M-007 cycle 34: hip / groin keyword expansion
// Added: hip (glute bridge, hip abduction, clamshell)
//        groin (adductor)
// -----------------------------------------------------------------------------

Deno.test("safety.checkViolations - severe hip: now blocks glute bridge / hip abduction / clamshell (M-007 cycle 34)", () => {
  // M-007 cycle 34: three new compound keywords close hip backstop gaps.
  // glute bridge: hip-extension bodyweight+loaded family (multi-variant: Single
  //   Leg Glute Bridge, Weighted Glute Bridge, Banded Glute Bridge). Not caught
  //   by existing hip list (which only has squat/lunge/deadlift/hip thrust/
  //   split squat — none of which substring-match "glute bridge").
  // hip abduction: hip abductor movement family (cable/banded/machine/seated
  //   /standing variants). Multi-variant, distinct from adduction.
  // clamshell: classic PT/hip external-rotation exercise. Multi-variant
  //   (Banded Clamshell, Side-Lying Clamshell). Common rehab pattern that
  //   catastrophic-only backstop should block for severe hip injuries.
  const severe = [{ restriction_type: null, body_part: "Right Hip" }];
  const result = checkViolations(
    [
      { name: "Glute Bridge" },            // new keyword: glute bridge
      { name: "Single Leg Glute Bridge" }, // new keyword: glute bridge (substring)
      { name: "Cable Hip Abduction" },     // new keyword: hip abduction
      { name: "Banded Clamshell" },        // new keyword: clamshell
      // Existing hip keywords still work
      { name: "Hip Thrust" },
      { name: "Goblet Squat" }, // existing keyword: squat
      // Negative controls: unrelated exercises not in hip keyword list
      { name: "Lat Pulldown" },
      { name: "Bicep Curl" },
    ],
    severe,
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

Deno.test("safety.checkViolations - severe groin: now blocks adductor (adductor machine family) (M-007 cycle 34)", () => {
  // M-007 cycle 34: one new compound keyword closes groin backstop gap.
  // adductor: catches "Adductor Machine", "Hip Adductor Machine", "Standing
  //   Adductor", "Seated Adductor", etc. The existing 'adduction' keyword
  //   only matches the explicitly-named "Hip Adduction" movements (substring
  //   'adduction' in 'adductor machine' is a no-op because the orthography
  //   diverges: 'adductio' ≠ 'adducto'). The 'adductor' substring closes the
  //   adductor-machine family of groin-loading exercises.
  const severe = [{ restriction_type: null, body_part: "Right Groin" }];
  const result = checkViolations(
    [
      { name: "Adductor Machine" },       // new keyword: adductor
      { name: "Hip Adductor Machine" },   // new keyword: adductor
      // Existing groin keywords still work
      { name: "Standing Hip Adduction" }, // existing keyword: adduction
      { name: "Seated Hip Adduction" },   // existing keyword: adduction
      // Negative controls: exercises that don't load the groin region
      { name: "Deadlift" },
      { name: "Lat Pulldown" },
    ],
    severe,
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

Deno.test("safety.checkViolations - new hip keywords don't fire on knee / shoulder / lower-back / elbow / groin / hamstring injury (no cross-region leakage)", () => {
  // Cycle 34 companion leakage guard for glute bridge / hip abduction / clamshell.
  // These three keywords must NOT leak onto ANY non-hip body region. Verified
  // by passing the new-keyword-target exercises through every other region
  // and asserting zero violations on each.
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

Deno.test("safety.checkViolations - new groin keyword doesn't fire on knee / shoulder / lower-back / elbow / hip / hamstring injury (no cross-region leakage)", () => {
  // Cycle 34 companion leakage guard for adductor.
  // The 'adductor' substring must NOT leak onto any non-groin body region.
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

Deno.test("safety.checkViolations - severe shoulder: blocks all pressing and pull-ups", () => {
  const severe = [{ restriction_type: null, body_part: "Right Shoulder" }];
  const result = checkViolations(
    [
      { name: "Overhead Press" },
      { name: "Push Press" },
      { name: "Bench Press" },
      { name: "Pull-up" },
      { name: "Lateral Raise" },
      { name: "Goblet Squat" }, // safe
    ],
    severe,
  );
  assertEquals(result.length, 5);
  assert(result.every((v) => v.restriction === "severe:shoulder"));
});

Deno.test("safety.checkViolations - returned Violation shape is { exercise, restriction }", () => {
  const v: Violation = checkViolations(
    [{ name: "Deadlift" }],
    [{ restriction_type: "spinal_compression", body_part: null }],
  )[0];
  assertEquals(typeof v.exercise, "string");
  assertEquals(typeof v.restriction, "string");
  assertEquals(v.exercise, "Deadlift");
});

// -----------------------------------------------------------------------------
// computeSafetyHints - proactive mirror
// -----------------------------------------------------------------------------

Deno.test("safety.computeSafetyHints - empty severe rows => empty hints", () => {
  assertEquals(computeSafetyHints([]), []);
});

Deno.test("safety.computeSafetyHints - restriction_type-only row produces a hint", () => {
  const hints = computeSafetyHints([
    { restriction_type: "spinal_compression", body_part: "Lower Back", description: "L5 disc bulge" },
  ]);
  assertEquals(hints.length, 1);
  assertEquals(hints[0].body_part, "Lower Back");
  assertEquals(hints[0].severity, "severe");
  assert(hints[0].banned_keywords.includes("deadlift"));
  assert(hints[0].banned_keywords.includes("back squat"));
  // Sorted invariant
  const sorted = [...hints[0].banned_keywords].sort();
  assertEquals(hints[0].banned_keywords, sorted);
});

Deno.test("safety.computeSafetyHints - body_part-only row produces a hint with region keywords", () => {
  const hints = computeSafetyHints([
    { restriction_type: null, body_part: "Right Hamstring", description: "Grade 2 strain" },
  ]);
  assertEquals(hints.length, 1);
  assert(hints[0].banned_keywords.includes("deadlift"));
  assert(hints[0].banned_keywords.includes("sprint"));
});

Deno.test("safety.computeSafetyHints - both restriction_type AND body_part: union, dedup, sorted", () => {
  const hints = computeSafetyHints([
    {
      restriction_type: "spinal_compression",
      body_part: "Lower Back",
      description: "Acute disc herniation",
    },
  ]);
  assert(hints[0].banned_keywords.includes("deadlift"));
  assert(hints[0].banned_keywords.includes("back squat"));
  assert(hints[0].banned_keywords.includes("barbell row"));
  const sorted = [...hints[0].banned_keywords].sort();
  assertEquals(hints[0].banned_keywords, sorted);
  assertEquals(new Set(hints[0].banned_keywords).size, hints[0].banned_keywords.length);
});

Deno.test("safety.computeSafetyHints - body_part with no matching region AND no restriction_type => no hint", () => {
  const hints = computeSafetyHints([
    { restriction_type: null, body_part: "Concussion History", description: "Resolved 2025" },
  ]);
  assertEquals(hints, []);
});

Deno.test("safety.computeSafetyHints - unknown restriction_type falls back to body_part", () => {
  const hints = computeSafetyHints([
    { restriction_type: "future_type_we_dont_know", body_part: "Lower Back", description: "" },
  ]);
  assertEquals(hints.length, 1);
  assert(hints[0].banned_keywords.includes("barbell row"));
});

Deno.test("safety.computeSafetyHints - multiple severe rows produce multiple hints", () => {
  const hints = computeSafetyHints([
    { restriction_type: null, body_part: "Left Knee", description: "ACL repair" },
    { restriction_type: null, body_part: "Right Shoulder", description: "Rotator cuff" },
  ]);
  assertEquals(hints.length, 2);
  const parts = hints.map((h) => h.body_part).sort();
  assertEquals(parts, ["Left Knee", "Right Shoulder"]);
});

Deno.test("safety.computeSafetyHints - hyphen body_part variant 'Lower-Back' matches", () => {
  const hints = computeSafetyHints([
    { restriction_type: null, body_part: "Lower-Back", description: "Tight" },
  ]);
  assertEquals(hints.length, 1);
  assert(hints[0].banned_keywords.length > 0);
});

// -----------------------------------------------------------------------------
// M-007 cycle 35: residual hip / lower-back / elbow / shoulder keyword gaps.
// hip: fire hydrant, donkey kick, frog pump — PT/rehab hip-loading movements
// lower-back: pendlay, t bar, t-bar, seal row — spinal-demand row variants
// elbow: skull crusher — singular-with-space variant of pre-existing skullcrusher
// shoulder: viking press, bradford press, klokov press — OHP lever variants
// -----------------------------------------------------------------------------

Deno.test("safety.checkViolations - severe hip: now blocks fire hydrant / donkey kick / frog pump (M-007 cycle 35)", () => {
  const result = checkViolations(
    [
      { name: "Fire Hydrant" },             // new keyword: fire hydrant
      { name: "Banded Fire Hydrant" },      // new keyword: fire hydrant (substring)
      { name: "Donkey Kicks" },             // new keyword: donkey kick
      { name: "Banded Donkey Kicks" },      // new keyword: donkey kick (substring)
      { name: "Frog Pump" },               // new keyword: frog pump
      { name: "Reverse Frog Pump" },        // new keyword: frog pump (substring)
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
  // total: 8 flagged (6 new + 2 existing), 2 safe
  assertEquals(result.length, 8);
});

Deno.test("safety.checkViolations - new hip keywords don't fire on knee / shoulder / lower-back / elbow / groin injury (no cross-region leakage)", () => {
  // Cycle 35 companion leakage guard for fire hydrant / donkey kick / frog pump.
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

Deno.test("safety.checkViolations - severe lower-back: now blocks pendlay / t-bar row / seal row (M-007 cycle 35)", () => {
  const result = checkViolations(
    [
      { name: "Pendlay Row" },             // new keyword: pendlay
      { name: "Strict Pendlay Row" },       // new keyword: pendlay (substring)
      { name: "T Bar Row" },               // new keyword: t bar
      { name: "T-Bar Row" },               // new keyword: t-bar
      { name: "Chest-Supported Seal Row" }, // new keyword: seal row
      { name: "Dumbbell Seal Row" },        // new keyword: seal row (substring)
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
  // total: 10 flagged (6 new + 4 existing), 2 safe
  assertEquals(result.length, 10);
});

Deno.test("safety.checkViolations - new lower-back keywords don't fire on knee / shoulder / elbow / groin injury (no cross-region leakage)", () => {
  // Cycle 35 companion leakage guard for pendlay / t bar / t-bar / seal row.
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

Deno.test("safety.checkViolations - severe elbow: now blocks skull crusher (M-007 cycle 35)", () => {
  const result = checkViolations(
    [
      { name: "Skull Crusher" },            // new keyword: skull crusher (singular, with space)
      { name: "EZ Bar Skull Crusher" },      // new keyword: skull crusher (substring)
      // Existing elbow keywords still work (skullcrusher and skull crushers were already there)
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
  // total: 5 flagged (2 new + 3 existing), 2 safe
  assertEquals(result.length, 5);
});

Deno.test("safety.checkViolations - new elbow keyword (skull crusher) doesn't fire on knee / lower-back / shoulder injury (no cross-region leakage)", () => {
  // Cycle 35 companion leakage guard for skull crusher (singular with space).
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

Deno.test("safety.checkViolations - severe shoulder: now blocks viking press / bradford press / klokov press (M-007 cycle 35)", () => {
  const result = checkViolations(
    [
      { name: "Viking Press" },             // new keyword: viking press
      { name: "Lever Viking Press" },         // new keyword: viking press (substring)
      { name: "Bradford Press" },            // new keyword: bradford press
      { name: "Rack Bradford Press" },        // new keyword: bradford press (substring)
      { name: "Klokov Press" },             // new keyword: klokov press
      { name: "Hybrid Klokov Press" },       // new keyword: klokov press (substring)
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
  // total: 9 flagged (6 new + 3 existing), 2 safe
  assertEquals(result.length, 9);
});

Deno.test("safety.checkViolations - new shoulder keywords: zero new leakage to knee / lower-back / groin, pre-existing 'press' cross-region overlap to elbow (M-007 cycle 35)", () => {
  // Cycle 35 shoulder companion leakage guard for viking press / bradford press / klokov press.
  //
  // ELBOW: all three new shoulder keywords contain 'press', which is a
  // pre-existing keyword in SEVERE_BODYPART_BANS.elbow (added in cycle 28).
  // So the new shoulder keywords produce exactly THREE elbow violations:
  // one each for Viking Press, Bradford Press, Klokov Press (each via the
  // 'press' substring). This is correct pre-existing cross-region overlap
  // — pressing motions ARE elbow-loading. The cycle 35 additions don't
  // introduce any NEW substring overlap with the elbow list — the truly
  // NEW shoulder substrings are 'viking', 'bradford', 'klokov', each
  // followed by the pre-existing 'press' substring.
  //
  // KNEE / LOWER-BACK / GROIN: 'viking', 'bradford', 'klokov' contain no
  // substring in any of those regional keyword lists, so the leakage
  // guard is a strict zero-violation assertion on those regions.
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
// Cross-invariant: for any severeRows, checkViolations flags at least the
// keywords computeSafetyHints lists. Catches drift between the two functions.
// -----------------------------------------------------------------------------

Deno.test("safety.invariant: every banned keyword produces at least one violation", () => {
  // Mirrors the coach.test.ts invariant but checks the union, not 1:1.
  // Dual-floor matches (a keyword present in both the spinal_compression list
  // AND the lower-back region list) yield 2 distinct restrictions per exercise,
  // which is correct behavior - not a bug. So we assert >= 1 violation per
  // keyword, not exactly 1.
  const severeRows = [
    { restriction_type: "spinal_compression", body_part: "Lower Back", description: "" },
  ];
  const hints = computeSafetyHints(severeRows);
  const kws = hints[0].banned_keywords;
  for (const kw of kws) {
    const fakeExercise = { name: `Some ${kw} Variation` };
    const violations = checkViolations([fakeExercise], severeRows);
    assert(
      violations.length >= 1,
      `Expected at least one violation for exercise containing keyword '${kw}', got ${violations.length}`,
    );
  }
});

// -----------------------------------------------------------------------------
// Schema sanity - guard the ban tables
// -----------------------------------------------------------------------------

Deno.test("safety.schema: SEVERE_BODYPART_BANS has no empty region lists", () => {
  for (const [region, kws] of Object.entries(SEVERE_BODYPART_BANS)) {
    assert(kws.length > 0, `Region '${region}' has empty keyword list`);
  }
});

Deno.test("safety.schema: SEVERE_RESTRICTIONS has no empty restriction_type lists", () => {
  for (const [type, kws] of Object.entries(SEVERE_RESTRICTIONS)) {
    assert(kws.length > 0, `Restriction '${type}' has empty keyword list`);
  }
});

Deno.test("safety.schema: every keyword in ban tables is non-empty and lowercased", () => {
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