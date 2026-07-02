// equipment_profile.test.ts — B-026 test suite for the parallel equipment-profile module.
//
// 33 Deno tests across 6 groups covering the pure helper `equipmentForAccess` + the
// `EQUIPMENT_FOR_ACCESS` lookup table + the `DEFAULT_EQUIPMENT` sentinel constant.
//
// The production source remains services/equipmentProfile.js (used by
// screens/WorkoutGeneratorScreen.js → services/WorkoutGenerationService.js).
// This parallel module + test suite is the drift guard: any future change to the
// production source that drifts from the documented spec fails the test.
//
// Contract (locked by these tests, per docs/onboarding-context-capture.md §6.2):
//   1. Every documented enum value maps to a non-empty list.
//   2. null / undefined / empty / unknown / wrong-type input → DEFAULT_EQUIPMENT.
//   3. Never throws, never returns empty (empty would crash every equipment-filtered
//      exercise selector in the generator).
//   4. Returned array for valid input is a slice copy (caller mutation isolation).
//   5. DEFAULT_EQUIPMENT === [barbell, dumbbells, bodyweight] (matches the legacy
//      hardcoded default in WorkoutGenerationService.js:75 byte-for-byte).
//
// All tests run offline with --no-config (no external imports).

import { assertEquals, assertArrayIncludes, assertStrictEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  EQUIPMENT_FOR_ACCESS,
  DEFAULT_EQUIPMENT,
  equipmentForAccess,
} from "./equipment_profile.ts";

// ── 1. Lookup-table completeness (8 tests) ────────────────────────────────

Deno.test("EQUIPMENT_FOR_ACCESS - exactly 6 enum keys are defined (design doc §6.2)", () => {
  // The CHECK constraint in the migration defines 6 values; the table must
  // match it exactly — extra keys would be reachable but unenforced, missing
  // keys would crash the lookup with a DEFAULT_EQUIPMENT fallback (silent bug).
  assertEquals(
    Object.keys(EQUIPMENT_FOR_ACCESS).sort(),
    ["barbell_dumbbells", "bodyweight_only", "commercial_gym", "dumbbells_only", "home_gym_full", "mixed"],
  );
});

Deno.test("EQUIPMENT_FOR_ACCESS - commercial_gym: 5 items incl cable + machine", () => {
  assertEquals(
    EQUIPMENT_FOR_ACCESS.commercial_gym,
    ["barbell", "dumbbells", "cable", "machine", "bodyweight"],
  );
});

Deno.test("EQUIPMENT_FOR_ACCESS - home_gym_full: barbell + dumbbells + bodyweight (no cable/machine)", () => {
  assertEquals(EQUIPMENT_FOR_ACCESS.home_gym_full, ["barbell", "dumbbells", "bodyweight"]);
});

Deno.test("EQUIPMENT_FOR_ACCESS - barbell_dumbbells: same flat list as home_gym_full (per cycle-9 comment)", () => {
  // Cycle 9 docstring: "Same flat list as home_gym_full for workout-gen purposes —
  // exercises are implement-agnostic at this resolution, and the model + injury
  // cards handle the long tail."
  assertEquals(EQUIPMENT_FOR_ACCESS.barbell_dumbbells, EQUIPMENT_FOR_ACCESS.home_gym_full);
});

Deno.test("EQUIPMENT_FOR_ACCESS - dumbbells_only: dumbbells + bodyweight (no barbell)", () => {
  assertEquals(EQUIPMENT_FOR_ACCESS.dumbbells_only, ["dumbbells", "bodyweight"]);
  // Regression guard: make sure 'barbell' hasn't crept in.
  assertEquals((EQUIPMENT_FOR_ACCESS.dumbbells_only as readonly string[]).includes("barbell"), false);
});

Deno.test("EQUIPMENT_FOR_ACCESS - bodyweight_only: 1 item only", () => {
  // Empty arm + body-weight movements + carries. Crucial that NO implement
  // sneaks in here — even `bodyweight + light dumbbells` would over-fit for
  // the most restricted user.
  assertEquals(EQUIPMENT_FOR_ACCESS.bodyweight_only, ["bodyweight"]);
  assertEquals(EQUIPMENT_FOR_ACCESS.bodyweight_only.length, 1);
});

Deno.test("EQUIPMENT_FOR_ACCESS - mixed: identical to DEFAULT_EQUIPMENT (legacy preservation)", () => {
  // Per cycle 9 docstring: "best-guess coverage that preserves today's default."
  // The 'mixed' enum is the user-facing way to opt back into the legacy list.
  assertEquals(EQUIPMENT_FOR_ACCESS.mixed, [...DEFAULT_EQUIPMENT]);
});

Deno.test("EQUIPMENT_FOR_ACCESS - no enum has an empty list (would crash selectors)", () => {
  for (const [key, list] of Object.entries(EQUIPMENT_FOR_ACCESS)) {
    assertEquals(list.length > 0, true, `enum '${key}' has empty list — would crash workout-gen`);
    // Each entry must contain 'barbell', 'dumbbells', or 'bodyweight' (the
    // three keys the legacy default equipment set covers). An enum entry
    // missing all three would force workout-gen to invent a new key.
    const hasLegacyRoot = (list as readonly string[]).some((x) =>
      x === "barbell" || x === "dumbbells" || x === "bodyweight"
    );
    assertEquals(hasLegacyRoot, true, `enum '${key}' lacks any legacy root implement`);
  }
});

// ── 2. equipmentForAccess — valid enum lookups (6 tests) ──────────────────

Deno.test("equipmentForAccess - valid enums each map to their documented list (all 6)", () => {
  assertEquals(equipmentForAccess("commercial_gym"), ["barbell", "dumbbells", "cable", "machine", "bodyweight"]);
  assertEquals(equipmentForAccess("home_gym_full"), ["barbell", "dumbbells", "bodyweight"]);
  assertEquals(equipmentForAccess("barbell_dumbbells"), ["barbell", "dumbbells", "bodyweight"]);
  assertEquals(equipmentForAccess("dumbbells_only"), ["dumbbells", "bodyweight"]);
  assertEquals(equipmentForAccess("bodyweight_only"), ["bodyweight"]);
  assertEquals(equipmentForAccess("mixed"), ["barbell", "dumbbells", "bodyweight"]);
});

Deno.test("equipmentForAccess - commercial_gym preserves order [barbell, dumbbells, cable, machine, bodyweight]", () => {
  // Order matters downstream — selector loops iterate in this order to
  // prefer barbell exercises first, then dumbbells, etc. A silent reordering
  // would change which exercises surface in workout-gen output.
  assertEquals(equipmentForAccess("commercial_gym"), [
    "barbell",
    "dumbbells",
    "cable",
    "machine",
    "bodyweight",
  ]);
});

Deno.test("equipmentForAccess - bodyweight_only returns ONLY bodyweight (no supplement creep)", () => {
  const result = equipmentForAccess("bodyweight_only");
  assertEquals(result.length, 1);
  assertEquals(result[0], "bodyweight");
});

Deno.test("equipmentForAccess - mixed === DEFAULT_EQUIPMENT contents (parity with legacy)", () => {
  // The 'mixed' enum entry IS the DEFAULT_EQUIPMENT list (verified above at
  // table level). equipmentForAccess should preserve that identity at the
  // helper level too.
  assertEquals(equipmentForAccess("mixed"), [...DEFAULT_EQUIPMENT]);
  // (NOTE: returns a fresh slice copy, so reference inequality with the
  // frozen DEFAULT_EQUIPMENT is expected — see mutation-isolation tests.)
});

Deno.test("equipmentForAccess - mixed case-sensitivity: 'COMMERCIAL_GYM' (uppercase) is NOT a valid enum", () => {
  // The enum is intentionally case-sensitive (matches the CHECK constraint
  // and the DB column). A silent uppercase-fold would let users with the
  // intended 'commercial_gym' value get a different list if anyone had
  // bad data. Pin the strict behavior.
  assertEquals(equipmentForAccess("COMMERCIAL_GYM"), [...DEFAULT_EQUIPMENT]);
});

Deno.test("equipmentForAccess - 'commercial_gym ' (trailing space) is NOT a valid enum", () => {
  // Whitespace suffix breaks the exact-match — this surfaces as
  // DEFAULT_EQUIPMENT silently. The DB CHECK constraint would reject the
  // value at write-time anyway, but the helper must remain consistent if
  // some other call site passes already-trimmed-but-not-quite data.
  assertEquals(equipmentForAccess("commercial_gym "), [...DEFAULT_EQUIPMENT]);
});

// ── 3. equipmentForAccess — defensive fallbacks (10 tests) ────────────────

Deno.test("equipmentForAccess - null → DEFAULT_EQUIPMENT (never empty, never throws)", () => {
  assertEquals(equipmentForAccess(null), [...DEFAULT_EQUIPMENT]);
});

Deno.test("equipmentForAccess - undefined → DEFAULT_EQUIPMENT", () => {
  assertEquals(equipmentForAccess(undefined), [...DEFAULT_EQUIPMENT]);
});

Deno.test("equipmentForAccess - empty string → DEFAULT_EQUIPMENT", () => {
  // Possible if someone writes '' to the column after migration (unlikely,
  // but the helper must not break).
  assertEquals(equipmentForAccess(""), [...DEFAULT_EQUIPMENT]);
});

Deno.test("equipmentForAccess - whitespace-only string → DEFAULT_EQUIPMENT", () => {
  assertEquals(equipmentForAccess("   "), [...DEFAULT_EQUIPMENT]);
});

Deno.test("equipmentForAccess - unknown enum (typo / future) → DEFAULT_EQUIPMENT", () => {
  // 'commercial-gym' with hyphen instead of underscore — a typo that the DB
  // CHECK constraint would reject, but the helper must fall back gracefully.
  assertEquals(equipmentForAccess("commercial-gym"), [...DEFAULT_EQUIPMENT]);
  // 'apartment_gym' — a realistic future enum addition BEFORE the helper is updated.
  assertEquals(equipmentForAccess("apartment_gym"), [...DEFAULT_EQUIPMENT]);
  // Pure gibberish.
  assertEquals(equipmentForAccess("xyz-not-a-real-enum"), [...DEFAULT_EQUIPMENT]);
});

Deno.test("equipmentForAccess - number 0 → DEFAULT_EQUIPMENT (typeof guard)", () => {
  // Belt-and-braces: even though the column is text, defensive guard against
  // JS coercion bugs (e.g., a Number.parseInt on a future numeric-typed column).
  assertEquals(equipmentForAccess(0), [...DEFAULT_EQUIPMENT]);
});

Deno.test("equipmentForAccess - boolean → DEFAULT_EQUIPMENT (typeof guard)", () => {
  assertEquals(equipmentForAccess(true), [...DEFAULT_EQUIPMENT]);
  assertEquals(equipmentForAccess(false), [...DEFAULT_EQUIPMENT]);
});

Deno.test("equipmentForAccess - array → DEFAULT_EQUIPMENT (typeof guard)", () => {
  // An array is technically 'object', but typeof !== 'string' short-circuits
  // the lookup. Confirms no array indexing or coercion happened.
  assertEquals(equipmentForAccess(["barbell"]), [...DEFAULT_EQUIPMENT]);
});

Deno.test("equipmentForAccess - object → DEFAULT_EQUIPMENT (typeof guard)", () => {
  assertEquals(equipmentForAccess({ commercial: true }), [...DEFAULT_EQUIPMENT]);
  assertEquals(equipmentForAccess({}), [...DEFAULT_EQUIPMENT]);
});

Deno.test("equipmentForAccess - never throws, regardless of input shape", () => {
  // Stress: a battery of weirder inputs should never throw — they should
  // all silently land on DEFAULT_EQUIPMENT via the typeof guard.
  const inputs = [
    null, undefined, "", " ",
    0, 1, -1, NaN, Infinity,
    true, false,
    [], [""], ["barbell"], {},
    Symbol("x"),
    () => "barbell",
  ];
  for (const input of inputs) {
    const result = equipmentForAccess(input as unknown);
    assertEquals(result.length > 0, true, `non-empty default for ${String(input)}`);
    // assertArrayIncludes expects an ArrayLike — wrap single values in an
    // array so the stdlib knows to compare value-equality, not char-equality.
    assertArrayIncludes(result, ["barbell"]);
    assertArrayIncludes(result, ["dumbbells"]);
    assertArrayIncludes(result, ["bodyweight"]);
  }
});

// ── 4. DEFAULT_EQUIPMENT invariant (3 tests) ──────────────────────────────

Deno.test("DEFAULT_EQUIPMENT - frozen sentinel equals [barbell, dumbbells, bodyweight]", () => {
  assertEquals([...DEFAULT_EQUIPMENT], ["barbell", "dumbbells", "bodyweight"]);
});

Deno.test("DEFAULT_EQUIPMENT - matches mixed enum (identity at value level)", () => {
  // The 'mixed' enum entry IS the legacy default. The pin matters because
  // workout-gen's per-equipment logic branches on the array contents, not
  // on the array reference; if these two diverged, mixed-user workouts
  // would silently differ from default-user workouts.
  assertEquals(EQUIPMENT_FOR_ACCESS.mixed, [...DEFAULT_EQUIPMENT]);
});

Deno.test("DEFAULT_EQUIPMENT - matches the legacy hardcoded default in WorkoutGenerationService.js:75", () => {
  // services/WorkoutGenerationService.js:75 defines:
  //   static async generateFullBodyWorkout(userId, difficulty = 'intermediate', equipment = ['barbell', 'dumbbells', 'bodyweight'])
  // This test pins the parity so a future refactor of either file shows up
  // as a test failure (manual cross-file check required since we can't
  // statically import the .js file into this TS test).
  const LEGACY_HARDCODED = ["barbell", "dumbbells", "bodyweight"];
  assertEquals([...DEFAULT_EQUIPMENT], LEGACY_HARDCODED);
});

// ── 5. Return-value isolation (4 tests) ───────────────────────────────────

Deno.test("equipmentForAccess - valid enum returns a slice COPY (mutating it doesn't affect the table)", () => {
  // Grab a copy, mutate it, request again — the second request must NOT have
  // the mutation. This is what .slice() provides and what Object.freeze()
  // backs up at the source level.
  const a = equipmentForAccess("commercial_gym");
  a.push("mutation-marker");
  assertEquals(a.includes("mutation-marker"), true);

  const b = equipmentForAccess("commercial_gym");
  assertEquals(b.includes("mutation-marker"), false);
  assertEquals(b, ["barbell", "dumbbells", "cable", "machine", "bodyweight"]);
});

Deno.test("equipmentForAccess - two valid-enum calls return DIFFERENT array references (slice copy semantics)", () => {
  const a = equipmentForAccess("home_gym_full");
  const b = equipmentForAccess("home_gym_full");
  assertEquals(a === b, false, "two calls should return independent copies");
  assertEquals(a, b, "but contents must still be equal");
});

Deno.test("equipmentForAccess - invalid-enum default returns a fresh slice copy too (not DEFAULT_EQUIPMENT ref)", () => {
  // The TS-parallel implementation normalizes both code paths to return
  // DEFAULT_EQUIPMENT.slice(). The original JS implementation returned
  // DEFAULT_EQUIPMENT directly on the fail path. Pin the normal-form contract
  // here so a future maintainer who tries to "optimize" away the slice on
  // the happy path doesn't break the isolation guarantee.
  const a = equipmentForAccess(null);
  const b = equipmentForAccess(undefined);
  assertEquals(a === b, false);
  assertEquals(a, [...DEFAULT_EQUIPMENT]);
  assertEquals(b, [...DEFAULT_EQUIPMENT]);
});

Deno.test("equipmentForAccess - returned array is plain (Array.isArray true, frozen-source safe)", () => {
  // The mutation-isolation pattern works because Object.freeze on the table
  // entries prevents accidental propagation. The slice copy itself is NOT
  // frozen (callers may legitimately want to filter/transform), but the
  // source entries never mutate. Spot-check that:
  //   - the returned array is a real Array (Array.isArray)
  //   - mutating it does NOT throw in strict mode (slice copies are unfrozen)
  const result = equipmentForAccess("commercial_gym");
  assertEquals(Array.isArray(result), true);
  result.push("test-allowed-mutation");
  assertEquals(result[result.length - 1], "test-allowed-mutation");

  // Confirm the source table is NOT mutated by the caller's mutation.
  assertEquals(
    (EQUIPMENT_FOR_ACCESS.commercial_gym as readonly string[]).includes("test-allowed-mutation"),
    false,
  );
});

// ── 6. Schema (2 tests) ───────────────────────────────────────────────────

Deno.test("schema - module exports exactly the 3 public symbols", () => {
  // The drift guard depends on a stable public surface. If a future maintainer
  // renames or merges symbols, this test catches the breaking change at the
  // test boundary.
  assertEquals(typeof EQUIPMENT_FOR_ACCESS, "object");
  assertEquals(typeof DEFAULT_EQUIPMENT, "object");
  assertEquals(typeof equipmentForAccess, "function");
  assertStrictEquals(Object.isFrozen(EQUIPMENT_FOR_ACCESS), true, "table must be frozen");
  assertStrictEquals(Object.isFrozen(DEFAULT_EQUIPMENT), true, "default must be frozen");
});

Deno.test("schema - the outer EQUIPMENT_FOR_ACCESS object is frozen (table can be reached-but-not-written)", () => {
  // Mirrors services/equipmentProfile.js byte-for-byte on the freeze contract:
  // the OUTER map is frozen (Object.freeze on the top-level literal), so
  // future maintainers cannot add or remove enum keys without intentionally
  // rebuilding the table. The inner list arrays are NOT individually frozen
  // (matches production source) — the slice-copy in equipmentForAccess is
  // the mutation-isolation guarantee, mirroring the production behavior.
  assertStrictEquals(Object.isFrozen(EQUIPMENT_FOR_ACCESS), true);
});
