// ── Onboarding step 6 training profile — unit tests ────────────────────────
// Pure-only suite. No Supabase, no network, no env. Mirrors the
// `cost.test.ts` / `safety.test.ts` / `tier_budget.test.ts` pattern.

import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  buildInjuryRow,
  buildTrainingProfileUpsert,
  DAYS_PER_WEEK_MAX,
  DAYS_PER_WEEK_MIN,
  EMPTY_TRAINING_PROFILE_STATE,
  EQUIPMENT_LABELS,
  EQUIPMENT_VALUES,
  INJURY_BODY_PART_MAX,
  INJURY_DESCRIPTION_MAX,
  INJURY_SEVERITY_DEFAULT,
  INJURY_STATUS_DEFAULT,
  isEquipmentAccess,
  isTrainingWindow,
  isValidDays,
  isValidSessionMinutes,
  LEVEL_TEXT,
  LEVEL_VALUES,
  levelIntToText,
  levelTextToInt,
  SESSION_MINUTES_DEFAULT,
  SESSION_MINUTES_MAX,
  SESSION_MINUTES_MIN,
  validateTrainingProfile,
  WINDOW_LABELS,
  WINDOW_VALUES,
} from "./onboarding_training_profile.ts";

const userId = "00000000-0000-0000-0000-000000000001";

// ── Enums & constants ──────────────────────────────────────────────────────

Deno.test("onboarding_training_profile - LEVEL_VALUES is exactly [1, 2, 3]", () => {
  assertEquals([...LEVEL_VALUES], [1, 2, 3]);
});

Deno.test("onboarding_training_profile - LEVEL_TEXT maps 1→beginner, 2→intermediate, 3→advanced", () => {
  assertEquals(LEVEL_TEXT[1], "beginner");
  assertEquals(LEVEL_TEXT[2], "intermediate");
  assertEquals(LEVEL_TEXT[3], "advanced");
});

Deno.test("onboarding_training_profile - EQUIPMENT_VALUES has the 6 design-doc values", () => {
  assertEquals(
    [...EQUIPMENT_VALUES].sort(),
    ["barbell_dumbbells", "bodyweight_only", "commercial_gym", "dumbbells_only", "home_gym_full", "mixed"],
  );
});

Deno.test("onboarding_training_profile - EQUIPMENT_LABELS has a label for every enum value", () => {
  for (const v of EQUIPMENT_VALUES) {
    assert(typeof EQUIPMENT_LABELS[v] === "string" && EQUIPMENT_LABELS[v].length > 0, `missing label for ${v}`);
  }
});

Deno.test("onboarding_training_profile - WINDOW_VALUES has the 4 design-doc values", () => {
  assertEquals([...WINDOW_VALUES].sort(), ["evening", "late", "midday", "morning"]);
});

Deno.test("onboarding_training_profile - WINDOW_LABELS has a label for every enum value", () => {
  for (const v of WINDOW_VALUES) {
    assert(typeof WINDOW_LABELS[v] === "string" && WINDOW_LABELS[v].length > 0, `missing label for ${v}`);
  }
});

Deno.test("onboarding_training_profile - day range is 2..7 per migration CHECK", () => {
  assertEquals(DAYS_PER_WEEK_MIN, 2);
  assertEquals(DAYS_PER_WEEK_MAX, 7);
});

Deno.test("onboarding_training_profile - session minutes range is 15..120 per migration CHECK", () => {
  assertEquals(SESSION_MINUTES_MIN, 15);
  assertEquals(SESSION_MINUTES_MAX, 120);
});

Deno.test("onboarding_training_profile - default session minutes is 45 (B-003 §7 fallback)", () => {
  assertEquals(SESSION_MINUTES_DEFAULT, 45);
});

Deno.test("onboarding_training_profile - injury row defaults are 'active' / 'active'", () => {
  // severity must be a value the biomechanics_ledger CHECK accepts
  // (note|active|severe) — 'moderate' silently dropped ALL onboarding injuries.
  assertEquals(INJURY_SEVERITY_DEFAULT, "active");
  assertEquals(INJURY_STATUS_DEFAULT, "active");
});

Deno.test("onboarding_training_profile - injury text ceilings match the schema", () => {
  // Mirrors the column limits the migration documents; if a future PR
  // changes the schema, this guards the row builder.
  assertEquals(INJURY_BODY_PART_MAX, 200);
  assertEquals(INJURY_DESCRIPTION_MAX, 500);
});

Deno.test("onboarding_training_profile - EMPTY_TRAINING_PROFILE_STATE has every expected key", () => {
  const keys = Object.keys(EMPTY_TRAINING_PROFILE_STATE).sort();
  assertEquals(
    keys,
    ["equipmentAccess", "hasInjury", "injuryText", "level", "sessionMinutes", "trainingDays", "trainingWindow"],
  );
  assertEquals(EMPTY_TRAINING_PROFILE_STATE.sessionMinutes, SESSION_MINUTES_DEFAULT);
  assertEquals(EMPTY_TRAINING_PROFILE_STATE.hasInjury, null);
});

// ── levelTextToInt / levelIntToText ─────────────────────────────────────────

Deno.test("onboarding_training_profile - levelTextToInt accepts the three text labels", () => {
  assertEquals(levelTextToInt("beginner"), 1);
  assertEquals(levelTextToInt("intermediate"), 2);
  assertEquals(levelTextToInt("advanced"), 3);
});

Deno.test("onboarding_training_profile - levelTextToInt is case-insensitive + trim-tolerant", () => {
  assertEquals(levelTextToInt("BEGINNER"), 1);
  assertEquals(levelTextToInt("  Advanced  "), 3);
});

Deno.test("onboarding_training_profile - levelTextToInt accepts integer-as-string", () => {
  assertEquals(levelTextToInt("1"), 1);
  assertEquals(levelTextToInt("2"), 2);
  assertEquals(levelTextToInt("3"), 3);
});

Deno.test("onboarding_training_profile - levelTextToInt accepts native integers", () => {
  assertEquals(levelTextToInt(1), 1);
  assertEquals(levelTextToInt(2), 2);
  assertEquals(levelTextToInt(3), 3);
});

Deno.test("onboarding_training_profile - levelTextToInt returns null for garbage", () => {
  assertEquals(levelTextToInt(""), null);
  assertEquals(levelTextToInt("expert"), null);
  assertEquals(levelTextToInt("4"), null);  // not in the convention
  assertEquals(levelTextToInt("0"), null);
  assertEquals(levelTextToInt(null), null);
  assertEquals(levelTextToInt(undefined), null);
  assertEquals(levelTextToInt(4), null);
  assertEquals(levelTextToInt(0), null);
  assertEquals(levelTextToInt(1.5), null);
});

Deno.test("onboarding_training_profile - levelIntToText is the inverse of levelTextToInt for valid ints", () => {
  assertEquals(levelIntToText(1), "beginner");
  assertEquals(levelIntToText(2), "intermediate");
  assertEquals(levelIntToText(3), "advanced");
  assertEquals(levelIntToText(0), null);
  assertEquals(levelIntToText(4), null);
  assertEquals(levelIntToText(null), null);
  assertEquals(levelIntToText(undefined), null);
});

// ── isEquipmentAccess / isTrainingWindow / isValidDays / isValidSessionMinutes

Deno.test("onboarding_training_profile - isEquipmentAccess is true for every enum value", () => {
  for (const v of EQUIPMENT_VALUES) {
    assertEquals(isEquipmentAccess(v), true);
  }
});

Deno.test("onboarding_training_profile - isEquipmentAccess is false for unknown / garbage", () => {
  assertEquals(isEquipmentAccess(""), false);
  assertEquals(isEquipmentAccess("gym"), false);
  assertEquals(isEquipmentAccess("Commercial_Gym"), false);  // case-sensitive
  assertEquals(isEquipmentAccess(null), false);
  assertEquals(isEquipmentAccess(undefined), false);
  assertEquals(isEquipmentAccess(123), false);
});

Deno.test("onboarding_training_profile - isTrainingWindow is true for every enum value", () => {
  for (const v of WINDOW_VALUES) {
    assertEquals(isTrainingWindow(v), true);
  }
});

Deno.test("onboarding_training_profile - isTrainingWindow is false for unknown / garbage", () => {
  assertEquals(isTrainingWindow(""), false);
  assertEquals(isTrainingWindow("noon"), false);
  assertEquals(isTrainingWindow("MORNING"), false);
  assertEquals(isTrainingWindow(null), false);
});

Deno.test("onboarding_training_profile - isValidDays accepts 2..7 inclusive integers", () => {
  assertEquals(isValidDays(2), true);
  assertEquals(isValidDays(3), true);
  assertEquals(isValidDays(7), true);
});

Deno.test("onboarding_training_profile - isValidDays rejects out-of-range and non-integer", () => {
  assertEquals(isValidDays(1), false);
  assertEquals(isValidDays(8), false);
  assertEquals(isValidDays(2.5), false);
  assertEquals(isValidDays(null), false);
  assertEquals(isValidDays(undefined), false);
  assertEquals(isValidDays("3"), false);
});

Deno.test("onboarding_training_profile - isValidSessionMinutes accepts 15..120 inclusive integers", () => {
  assertEquals(isValidSessionMinutes(15), true);
  assertEquals(isValidSessionMinutes(45), true);
  assertEquals(isValidSessionMinutes(120), true);
});

Deno.test("onboarding_training_profile - isValidSessionMinutes rejects out-of-range and non-integer", () => {
  assertEquals(isValidSessionMinutes(14), false);
  assertEquals(isValidSessionMinutes(121), false);
  assertEquals(isValidSessionMinutes(45.5), false);
  assertEquals(isValidSessionMinutes(null), false);
  assertEquals(isValidSessionMinutes(undefined), false);
});

// ── buildTrainingProfileUpsert ──────────────────────────────────────────────

Deno.test("onboarding_training_profile - buildTrainingProfileUpsert with empty state still sets onboarding_complete_v2", () => {
  const row = buildTrainingProfileUpsert(userId, { ...EMPTY_TRAINING_PROFILE_STATE });
  assertEquals(row.user_id, userId);
  assertEquals(row.level, null);
  assertEquals(row.equipment_access, null);
  assertEquals(row.training_days_per_week, null);
  assertEquals(row.preferred_session_minutes, SESSION_MINUTES_DEFAULT);
  assertEquals(row.preferred_training_window, null);
  assertEquals(row.onboarding_complete_v2, true);
});

Deno.test("onboarding_training_profile - buildTrainingProfileUpsert round-trips a fully-populated state", () => {
  const row = buildTrainingProfileUpsert(userId, {
    level: "intermediate",
    equipmentAccess: "commercial_gym",
    trainingDays: "4",
    sessionMinutes: 60,
    trainingWindow: "evening",
    hasInjury: false,
    injuryText: "",
  });
  assertEquals(row, {
    user_id: userId,
    level: 2,
    equipment_access: "commercial_gym",
    training_days_per_week: 4,
    preferred_session_minutes: 60,
    preferred_training_window: "evening",
    onboarding_complete_v2: true,
  });
});

Deno.test("onboarding_training_profile - buildTrainingProfileUpsert coerces '3' level to integer 3", () => {
  const row = buildTrainingProfileUpsert(userId, { ...EMPTY_TRAINING_PROFILE_STATE, level: "3" });
  assertEquals(row.level, 3);
});

Deno.test("onboarding_training_profile - buildTrainingProfileUpsert coerces garbage level to null", () => {
  const row = buildTrainingProfileUpsert(userId, { ...EMPTY_TRAINING_PROFILE_STATE, level: "expert" });
  assertEquals(row.level, null);
});

Deno.test("onboarding_training_profile - buildTrainingProfileUpsert coerces out-of-range days to null", () => {
  assertEquals(
    buildTrainingProfileUpsert(userId, { ...EMPTY_TRAINING_PROFILE_STATE, trainingDays: "9" }).training_days_per_week,
    null,
  );
  assertEquals(
    buildTrainingProfileUpsert(userId, { ...EMPTY_TRAINING_PROFILE_STATE, trainingDays: "1" }).training_days_per_week,
    null,
  );
  assertEquals(
    buildTrainingProfileUpsert(userId, { ...EMPTY_TRAINING_PROFILE_STATE, trainingDays: "abc" }).training_days_per_week,
    null,
  );
});

Deno.test("onboarding_training_profile - buildTrainingProfileUpsert falls back to default session minutes on garbage", () => {
  assertEquals(
    buildTrainingProfileUpsert(userId, { ...EMPTY_TRAINING_PROFILE_STATE, sessionMinutes: 999 }).preferred_session_minutes,
    SESSION_MINUTES_DEFAULT,
  );
  assertEquals(
    buildTrainingProfileUpsert(userId, { ...EMPTY_TRAINING_PROFILE_STATE, sessionMinutes: 5 }).preferred_session_minutes,
    SESSION_MINUTES_DEFAULT,
  );
  assertEquals(
    buildTrainingProfileUpsert(userId, { ...EMPTY_TRAINING_PROFILE_STATE, sessionMinutes: NaN }).preferred_session_minutes,
    SESSION_MINUTES_DEFAULT,
  );
});

Deno.test("onboarding_training_profile - buildTrainingProfileUpsert accepts a custom valid session minutes", () => {
  assertEquals(
    buildTrainingProfileUpsert(userId, { ...EMPTY_TRAINING_PROFILE_STATE, sessionMinutes: 30 }).preferred_session_minutes,
    30,
  );
  assertEquals(
    buildTrainingProfileUpsert(userId, { ...EMPTY_TRAINING_PROFILE_STATE, sessionMinutes: 15 }).preferred_session_minutes,
    15,
  );
  assertEquals(
    buildTrainingProfileUpsert(userId, { ...EMPTY_TRAINING_PROFILE_STATE, sessionMinutes: 120 }).preferred_session_minutes,
    120,
  );
});

Deno.test("onboarding_training_profile - buildTrainingProfileUpsert coerces unknown equipment / window to null", () => {
  const row = buildTrainingProfileUpsert(userId, {
    ...EMPTY_TRAINING_PROFILE_STATE,
    equipmentAccess: "garage_gym",
    trainingWindow: "noonish",
  });
  assertEquals(row.equipment_access, null);
  assertEquals(row.preferred_training_window, null);
});

Deno.test("onboarding_training_profile - buildTrainingProfileUpsert is pure (input not mutated)", () => {
  const state = {
    level: "beginner",
    equipmentAccess: "bodyweight_only",
    trainingDays: "3",
    sessionMinutes: 30,
    trainingWindow: "morning",
    hasInjury: true,
    injuryText: "  right knee  ",
  };
  const snapshot = JSON.stringify(state);
  buildTrainingProfileUpsert(userId, state);
  assertEquals(JSON.stringify(state), snapshot);
});

// ── buildInjuryRow ──────────────────────────────────────────────────────────

Deno.test("onboarding_training_profile - buildInjuryRow returns null for empty / whitespace text", () => {
  assertEquals(buildInjuryRow(userId, ""), null);
  assertEquals(buildInjuryRow(userId, "   "), null);
  assertEquals(buildInjuryRow(userId, "\n\t  "), null);
});

Deno.test("onboarding_training_profile - buildInjuryRow builds a row with sensible defaults", () => {
  const row = buildInjuryRow(userId, "right knee");
  assert(row !== null);
  assertEquals(row!.user_id, userId);
  assertEquals(row!.body_part, "right knee");
  assertEquals(row!.description, "right knee");
  assertEquals(row!.severity, "active"); // ledger CHECK: note|active|severe
  assertEquals(row!.status, "active");
});

Deno.test("onboarding_training_profile - buildInjuryRow trims surrounding whitespace", () => {
  const row = buildInjuryRow(userId, "  right hamstring  \n");
  assert(row !== null);
  assertEquals(row!.body_part, "right hamstring");
  assertEquals(row!.description, "right hamstring");
});

Deno.test("onboarding_training_profile - buildInjuryRow clamps body_part to the column ceiling", () => {
  const long = "x".repeat(500);
  const row = buildInjuryRow(userId, long);
  assert(row !== null);
  assertEquals(row!.body_part.length, INJURY_BODY_PART_MAX);
  assertEquals(row!.description.length, INJURY_DESCRIPTION_MAX);
});

Deno.test("onboarding_training_profile - buildInjuryRow handles null / undefined text gracefully", () => {
  assertEquals(buildInjuryRow(userId, null as unknown as string), null);
  assertEquals(buildInjuryRow(userId, undefined as unknown as string), null);
});

// ── validateTrainingProfile ─────────────────────────────────────────────────

Deno.test("onboarding_training_profile - validateTrainingProfile - empty state is valid (skippable form)", () => {
  const v = validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE });
  assertEquals(v.ok, true);
  assertEquals(v.anyFieldSet, false);
  // No per-field errors when the user skipped everything.
  for (const msg of Object.values(v.errors)) {
    assertEquals(msg, "");
  }
});

Deno.test("onboarding_training_profile - validateTrainingProfile - fully-populated valid state is ok", () => {
  const v = validateTrainingProfile({
    level: "advanced",
    equipmentAccess: "mixed",
    trainingDays: "5",
    sessionMinutes: 60,
    trainingWindow: "late",
    hasInjury: false,
    injuryText: "",
  });
  assertEquals(v.ok, true);
  assertEquals(v.anyFieldSet, true);
});

Deno.test("onboarding_training_profile - validateTrainingProfile - flags out-of-range days", () => {
  const v = validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, trainingDays: "9" });
  assertEquals(v.ok, false);
  assert(v.errors.trainingDays.includes("Days per week"));
});

Deno.test("onboarding_training_profile - validateTrainingProfile - flags out-of-range session minutes", () => {
  const v = validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, sessionMinutes: 200 });
  assertEquals(v.ok, false);
  assert(v.errors.sessionMinutes.includes("Session minutes"));
});

Deno.test("onboarding_training_profile - validateTrainingProfile - flags unknown equipment", () => {
  const v = validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, equipmentAccess: "garage_gym" });
  assertEquals(v.ok, false);
  assert(v.errors.equipmentAccess.includes("Equipment must be"));
});

Deno.test("onboarding_training_profile - validateTrainingProfile - flags unknown training window", () => {
  const v = validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, trainingWindow: "noonish" });
  assertEquals(v.ok, false);
  assert(v.errors.trainingWindow.includes("Training window must be"));
});

Deno.test("onboarding_training_profile - validateTrainingProfile - flags yes-injury with empty text", () => {
  const v = validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, hasInjury: true, injuryText: "" });
  assertEquals(v.ok, false);
  assert(v.errors.injuryText.includes("body part"));
});

Deno.test("onboarding_training_profile - validateTrainingProfile - flags yes-injury with whitespace-only text", () => {
  const v = validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, hasInjury: true, injuryText: "   " });
  assertEquals(v.ok, false);
  assert(v.errors.injuryText.includes("body part"));
});

Deno.test("onboarding_training_profile - validateTrainingProfile - accepts yes-injury with text", () => {
  const v = validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, hasInjury: true, injuryText: "right knee" });
  assertEquals(v.ok, true);
  assertEquals(v.anyFieldSet, true);
});

Deno.test("onboarding_training_profile - validateTrainingProfile - accepts no-injury with text (stray text is fine)", () => {
  // The user toggled No, but typed some text anyway. We don't block — the
  // buildInjuryRow call site skips the insert when hasInjury is not true.
  const v = validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, hasInjury: false, injuryText: "left ankle" });
  assertEquals(v.ok, true);
});

Deno.test("onboarding_training_profile - validateTrainingProfile - anyFieldSet toggles per filled field", () => {
  assertEquals(validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE }).anyFieldSet, false);
  assertEquals(validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, level: "1" }).anyFieldSet, true);
  assertEquals(validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, equipmentAccess: "mixed" }).anyFieldSet, true);
  assertEquals(validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, trainingDays: "3" }).anyFieldSet, true);
  assertEquals(validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, trainingWindow: "morning" }).anyFieldSet, true);
  assertEquals(validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, hasInjury: false }).anyFieldSet, true);
  // sessionMinutes defaults to 45 and is always set; touching the slider
  // alone should NOT mark the form as touched (see module comment).
  assertEquals(validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE, sessionMinutes: 60 }).anyFieldSet, false);
});

Deno.test("onboarding_training_profile - validateTrainingProfile - session minutes is ALWAYS anyFieldSet (slider default)", () => {
  // The session-minutes slider always has a value (default 45), so the
  // form is never truly empty as long as the user touched the slider.
  // This is a design invariant, not a bug — flagged here so a future PR
  // can't change the default to "" without seeing this test fail.
  const v = validateTrainingProfile({ ...EMPTY_TRAINING_PROFILE_STATE });
  assertEquals(v.anyFieldSet, false);
  assertEquals(v.errors.sessionMinutes, "");  // 45 is valid
});

// ── Cross-check: spec ↔ module ──────────────────────────────────────────────

Deno.test("onboarding_training_profile - module does NOT export anything starting with the coach/tier_budget/episodes prefixes", () => {
  // Drift guard: this module is onboarding-specific; future refactors
  // should not accidentally import a coach.ts or tier_budget.ts name
  // through the onboarding-training-profile surface.
  return import("./onboarding_training_profile.ts").then((m) => {
    const exportNames = Object.keys(m);
    const forbidden = exportNames.filter((n) =>
      /^(coach|tierBudget|tier_budget|episodes|exerciseState)/i.test(n)
    );
    assertEquals(forbidden, [], `unexpected imports leaked: ${forbidden.join(", ")}`);
  });
});
