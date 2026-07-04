// Tests for onboarding-intake/pure.ts (T14).
// Run: deno test --no-config supabase/functions/onboarding-intake/pure.test.ts

import {
  assertEquals,
  assertStrictEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  buildOnboardingTags,
  buildProfileUpdate,
  extractInjuryFromConstraint,
  getUrlDryRun,
  INJURY_BODY_PART_MAX,
  INJURY_DESCRIPTION_MAX,
  INTAKE_TEXT_MAX,
  isSkipText,
  isValidUUID,
  normalizeIntakeText,
  resolveDryRun,
  validateIntakeBody,
} from "./pure.ts";

const UID = "12345678-1234-1234-1234-123456789abc";

// ── validateIntakeBody ────────────────────────────────────────────────────────

Deno.test("validateIntakeBody - null / non-object / array rejected", () => {
  assertEquals(validateIntakeBody(null), "body must not be null");
  assertEquals(validateIntakeBody(undefined), "body must not be null");
  assertEquals(validateIntakeBody("x"), "body must be an object");
  assertEquals(validateIntakeBody(42), "body must be an object");
  assertEquals(validateIntakeBody([]), "body must be an object");
});

Deno.test("validateIntakeBody - missing / bad user_id", () => {
  assertEquals(validateIntakeBody({}), "missing user_id");
  assertEquals(validateIntakeBody({ user_id: "" }), "missing user_id");
  assertEquals(validateIntakeBody({ user_id: "  " }), "missing user_id");
  assertEquals(validateIntakeBody({ user_id: "not-a-uuid" }), "user_id must be a UUID");
  assertEquals(validateIntakeBody({ user_id: 99 }), "missing user_id");
});

Deno.test("validateIntakeBody - text type-checked but optional", () => {
  assertStrictEquals(validateIntakeBody({ user_id: UID }), null);
  assertStrictEquals(validateIntakeBody({ user_id: UID, text: "hello" }), null);
  assertStrictEquals(validateIntakeBody({ user_id: UID, text: "" }), null);
  assertStrictEquals(validateIntakeBody({ user_id: UID, text: null }), null);
  assertEquals(validateIntakeBody({ user_id: UID, text: 7 }), "text must be a string");
  assertEquals(validateIntakeBody({ user_id: UID, text: ["a"] }), "text must be a string");
});

Deno.test("isValidUUID - shape zoo", () => {
  assertEquals(isValidUUID(UID), true);
  assertEquals(isValidUUID(UID.toUpperCase()), true);
  assertEquals(isValidUUID(` ${UID} `), true);
  assertEquals(isValidUUID(UID.slice(0, 35)), false);
  assertEquals(isValidUUID("gggggggg-1234-1234-1234-123456789abc"), false);
  assertEquals(isValidUUID(""), false);
  assertEquals(isValidUUID(null), false);
  assertEquals(isValidUUID(12345678), false);
});

// ── normalizeIntakeText ──────────────────────────────────────────────────────

Deno.test("normalizeIntakeText - trims, caps, collapses blank-line runs", () => {
  assertEquals(normalizeIntakeText("  hi there  "), "hi there");
  assertEquals(normalizeIntakeText("a\r\nb"), "a\nb");
  assertEquals(normalizeIntakeText("a\n\n\n\n\nb"), "a\n\nb");
  assertEquals(normalizeIntakeText(null), "");
  assertEquals(normalizeIntakeText(undefined), "");
  assertEquals(normalizeIntakeText(42), "");
  const long = "x".repeat(INTAKE_TEXT_MAX + 500);
  assertEquals(normalizeIntakeText(long).length, INTAKE_TEXT_MAX);
});

Deno.test("normalizeIntakeText - preserves single newlines (people write lists)", () => {
  assertEquals(normalizeIntakeText("- no running\n- bad knee"), "- no running\n- bad knee");
});

// ── isSkipText ───────────────────────────────────────────────────────────────

Deno.test("isSkipText - empty + deferral shapes noop", () => {
  for (
    const t of [
      "", "skip", "Skip", "SKIP", "no", "No.", "nope", "nah", "n/a", "none",
      "nothing", "not really", "Nothing really!", "no thanks", "all good",
      "I'm good", "idk", "I'll think about it",
    ]
  ) {
    assertEquals(isSkipText(t), true, `expected skip: "${t}"`);
  }
});

Deno.test("isSkipText - real utterances pass through", () => {
  for (
    const t of [
      "I hate running",
      "bad right knee, no pistol squats",
      "training for a Hyrox in November",
      "no jumping — apartment rules",
      "4x/week, mornings only",
    ]
  ) {
    assertEquals(isSkipText(t), false, `expected NOT skip: "${t}"`);
  }
});

Deno.test("isSkipText - single stray char is a skip", () => {
  assertEquals(isSkipText("k"), true);
  assertEquals(isSkipText("."), true); // canonicalises to ""
});

// ── extractInjuryFromConstraint ──────────────────────────────────────────────

Deno.test("extractInjury - injury-shaped constraints hit, with side prefix", () => {
  assertEquals(
    extractInjuryFromConstraint("Right knee is injured — avoid deep squats and jumping."),
    {
      body_part: "right knee",
      description: "Right knee is injured — avoid deep squats and jumping.",
    },
  );
  assertEquals(
    extractInjuryFromConstraint("Bad lower back — no heavy deadlifts.")?.body_part,
    "lower back",
  );
  assertEquals(
    extractInjuryFromConstraint("Two ACL repairs on the left knee.")?.body_part,
    // longest-first: acl appears before knee in the sentence; the regex finds
    // the FIRST match in the string, which is "ACL".
    "acl",
  );
  assertEquals(
    extractInjuryFromConstraint("rotator cuff issues, no overhead pressing")?.body_part,
    "rotator cuff",
  );
});

Deno.test("extractInjury - environment-shaped constraints return null", () => {
  assertStrictEquals(
    extractInjuryFromConstraint("Apartment noise rule — no jumping."),
    null,
  );
  assertStrictEquals(
    extractInjuryFromConstraint("Session capped at 30 min in the apartment."),
    null,
  );
  assertStrictEquals(extractInjuryFromConstraint("Hotel-gym-only on travel weeks."), null);
});

Deno.test("extractInjury - garbage in, null out", () => {
  assertStrictEquals(extractInjuryFromConstraint(""), null);
  assertStrictEquals(extractInjuryFromConstraint("   "), null);
  assertStrictEquals(extractInjuryFromConstraint(null), null);
  assertStrictEquals(extractInjuryFromConstraint(undefined), null);
  assertStrictEquals(extractInjuryFromConstraint(42), null);
});

Deno.test("extractInjury - word boundaries: no false hits inside words", () => {
  // "kneel" must not match "knee", "hippo" must not match "hip".
  assertStrictEquals(extractInjuryFromConstraint("Prefers to kneel during stretches."), null);
  assertStrictEquals(extractInjuryFromConstraint("Watches hippo documentaries."), null);
});

Deno.test("extractInjury - plural body parts match", () => {
  assertEquals(extractInjuryFromConstraint("Bad knees — keep squats shallow.")?.body_part, "knee");
});

Deno.test("extractInjury - ceilings respected", () => {
  const longTail = "left hamstring " + "pain ".repeat(200);
  const out = extractInjuryFromConstraint(longTail);
  assertEquals(out !== null, true);
  assertEquals(out!.body_part.length <= INJURY_BODY_PART_MAX, true);
  assertEquals(out!.description.length <= INJURY_DESCRIPTION_MAX, true);
});

// ── buildOnboardingTags / buildProfileUpdate ─────────────────────────────────

const PARSED_FULL = {
  movement_dislikes: ["running", "burpees"],
  motivation_text: "Wedding in 4 months.",
  memories: [
    { category: "constraint" },
    { category: "schedule" },
    { category: "constraint" },
  ],
};
const NOW = "2026-07-04T00:00:00.000Z";

Deno.test("buildOnboardingTags - dedupes + sorts categories, counts, stamps", () => {
  assertEquals(buildOnboardingTags(PARSED_FULL, NOW), {
    intake_categories: ["constraint", "schedule"],
    intake_memory_count: 3,
    intake_dislike_count: 2,
    intake_has_motivation: true,
    intake_at: NOW,
  });
});

Deno.test("buildProfileUpdate - full parse → all three keys", () => {
  const row = buildProfileUpdate(PARSED_FULL, NOW)!;
  assertEquals(row.movement_dislikes, ["running", "burpees"]);
  assertEquals(row.motivation_text, "Wedding in 4 months.");
  assertEquals((row.onboarding_tags as Record<string, unknown>).intake_memory_count, 3);
});

Deno.test("buildProfileUpdate - never nulls out existing columns", () => {
  // dislikes only — motivation_text key must be ABSENT, not null.
  const row = buildProfileUpdate(
    { movement_dislikes: ["running"], motivation_text: null, memories: [] },
    NOW,
  )!;
  assertEquals("motivation_text" in row, false);
  assertEquals(row.movement_dislikes, ["running"]);
  assertEquals("onboarding_tags" in row, true);
});

Deno.test("buildProfileUpdate - empty parse → null (nothing to write)", () => {
  assertStrictEquals(
    buildProfileUpdate({ movement_dislikes: [], motivation_text: null, memories: [] }, NOW),
    null,
  );
});

Deno.test("buildProfileUpdate - memories only → tags only", () => {
  const row = buildProfileUpdate(
    { movement_dislikes: [], motivation_text: null, memories: [{ category: "lifestyle" }] },
    NOW,
  )!;
  assertEquals(Object.keys(row), ["onboarding_tags"]);
});

// ── dry-run resolution ───────────────────────────────────────────────────────

Deno.test("resolveDryRun - body wins, URL second, default false", () => {
  assertEquals(resolveDryRun(true, null), true);
  assertEquals(resolveDryRun(undefined, "1"), true);
  assertEquals(resolveDryRun(undefined, "true"), true);
  assertEquals(resolveDryRun(false, "0"), false);
  assertEquals(resolveDryRun(undefined, null), false);
  assertEquals(resolveDryRun("yes", null), false); // non-boolean body ignored
});

Deno.test("getUrlDryRun - param extraction + garbage URL", () => {
  assertEquals(getUrlDryRun("https://x.co/fn?dry_run=1"), "1");
  assertEquals(getUrlDryRun("https://x.co/fn"), null);
  assertEquals(getUrlDryRun("not a url"), null);
});
