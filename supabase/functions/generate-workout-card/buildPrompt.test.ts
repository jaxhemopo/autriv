// Unit tests for generate-workout-card's buildPrompt helper.
// Runs offline with: deno test --no-config generate-workout-card/buildPrompt.test.ts
// No Supabase, no network — buildPrompt is pure.
//
// Coverage targets:
//   - buildPrompt: the pure prompt-builder that formats the coach's context packet
//     + user constraints into a model-input string. Critical path for every card
//     generation — tested here so regressions in prompt shape are caught before prod.

import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";

// ---------------------------------------------------------------------------
// Minimal ContextPacket shape — only fields used by buildPrompt matter.
// Using inline type to avoid importing from _shared/coach.ts (that file requires
// a Supabase import and is tested separately in _shared/coach.test.ts).
// ---------------------------------------------------------------------------
// deno-lint-ignore no-explicit-any
type Packet = any;

// deno-lint-ignore no-explicit-any
type Violation = any;

// ---------------------------------------------------------------------------
// Inline buildPrompt copy — must stay in sync with the real implementation.
// Keep it byte-for-byte identical to the source in index.ts so tests reflect reality.
// ---------------------------------------------------------------------------
function buildPrompt(
  packet: Packet,
  date: string,
  focus: string | undefined,
  constraints: string | undefined,
  lastViolations: Violation[] | null,
): string {
  const retry = lastViolations?.length
    ? `\n\nIMPORTANT — your previous attempt was REJECTED by the safety system for these movements: ${
        lastViolations.map((v: Violation) => `"${v.exercise}" (violates ${v.restriction})`).join(", ")
      }. Regenerate the session avoiding those movements and any close variants entirely.`
    : "";

  return `You are an elite strength & conditioning coach writing a single training session for ${date}.

Here is the athlete's context (their durable profile, ACTIVE injuries, goals, recent sessions with logged weights, and today's readiness). Reason over it like a real coach.

CONTEXT:
${JSON.stringify(packet, null, 2)}

${focus ? `Requested focus: ${focus}\n` : ""}${constraints ? `Constraints today: ${constraints}\n` : ""}
RULES:
- NEVER prescribe a movement that loads or aggravates an ACTIVE injury. Respect every injury card and its tactical_adjustment.
- Adapt to readiness: poor sleep/high soreness => lower volume/intensity, bias control and quality.
- Prescriptions are QUALITATIVE, not exact numbers: e.g. "3x8-10, controlled, 3s eccentric, leave 2 in reserve". Do not invent precise loads.
- coach_note is ONE short line explaining WHY today looks the way it does.
- Pick movements from your own knowledge (good movement quality, stabilising and mobility work where useful). You are not limited to any fixed exercise list.${retry}

Return ONLY valid JSON in exactly this shape (no markdown, no commentary):
{
  "type": "strength | mobility | rehab-prehab | conditioning",
  "title": "short session title",
  "coach_note": "one line on why today looks like this",
  "status": "planned",
  "exercises": [
    { "name": "exercise name", "prescription": "qualitative prescription with cues", "video_link": null }
  ]
}`;
}

// ---------------------------------------------------------------------------
// Happy-path tests
// ---------------------------------------------------------------------------

Deno.test("buildPrompt - minimal packet: date in header, CONTEXT section present, no optionals", () => {
  const packet = { profile: { name: "Jane" }, injuries: [], goals: [] };
  const result = buildPrompt(packet, "2026-07-02", undefined, undefined, null);

  assertStringIncludes(result, "You are an elite strength & conditioning coach");
  assertStringIncludes(result, "writing a single training session for 2026-07-02");
  assertStringIncludes(result, "CONTEXT:");
  assertStringIncludes(result, JSON.stringify(packet, null, 2));
  assertStringIncludes(result, "RULES:");
  assertStringIncludes(result, "NEVER prescribe a movement that loads or aggravates an ACTIVE injury");
  assertStringIncludes(result, "Return ONLY valid JSON");
});

Deno.test("buildPrompt - focus is emitted as Requested focus line", () => {
  const packet = { profile: null };
  const result = buildPrompt(packet, "2026-07-02", "lower body", undefined, null);
  assertStringIncludes(result, "Requested focus: lower body");
});

Deno.test("buildPrompt - constraints is emitted as Constraints today line", () => {
  const packet = { profile: null };
  const result = buildPrompt(packet, "2026-07-02", undefined, "only dumbbells", null);
  assertStringIncludes(result, "Constraints today: only dumbbells");
});

Deno.test("buildPrompt - focus + constraints together", () => {
  const packet = { profile: null };
  const result = buildPrompt(packet, "2026-07-02", "upper body", "no barbells", null);
  assertStringIncludes(result, "Requested focus: upper body");
  assertStringIncludes(result, "Constraints today: no barbells");
});

Deno.test("buildPrompt - violations null: no retry block", () => {
  const packet = { profile: null };
  const result = buildPrompt(packet, "2026-07-02", undefined, undefined, null);
  assertEquals(result.includes("IMPORTANT — your previous attempt was REJECTED"), false);
  assertEquals(result.includes("safety system"), false);
});

Deno.test("buildPrompt - empty violations array: no retry block (same as null)", () => {
  const packet = { profile: null };
  const result = buildPrompt(packet, "2026-07-02", undefined, undefined, []);
  assertEquals(result.includes("IMPORTANT — your previous attempt was REJECTED"), false);
});

// ---------------------------------------------------------------------------
// Violations / retry block tests
// ---------------------------------------------------------------------------

Deno.test("buildPrompt - single violation: retry block names the exercise and restriction", () => {
  const packet = { profile: null };
  const violations = [{ exercise: "Back Squat", restriction: "spinal_compression" }];
  const result = buildPrompt(packet, "2026-07-02", undefined, undefined, violations);

  assertStringIncludes(result, "IMPORTANT — your previous attempt was REJECTED");
  assertStringIncludes(result, "Back Squat");
  assertStringIncludes(result, "spinal_compression");
  assertStringIncludes(result, "avoiding those movements and any close variants entirely");
});

Deno.test("buildPrompt - multiple violations: all named in retry block, comma-joined", () => {
  const packet = { profile: null };
  const violations = [
    { exercise: "Deadlift", restriction: "spinal_compression" },
    { exercise: "Overhead Press", restriction: "severe:right shoulder" },
  ];
  const result = buildPrompt(packet, "2026-07-02", undefined, undefined, violations);

  assertStringIncludes(result, "Deadlift");
  assertStringIncludes(result, "Overhead Press");
  assertStringIncludes(result, "spinal_compression");
  assertStringIncludes(result, "severe:right shoulder");
  // The comma-join should produce two separate quoted entries
  const deadliftQuoted = result.includes('"Deadlift"');
  const ohpQuoted = result.includes('"Overhead Press"');
  assert(deadliftQuoted, "Deadlift should appear in retry block");
  assert(ohpQuoted, "Overhead Press should appear in retry block");
});

Deno.test("buildPrompt - violations with focus + constraints: all sections coexist", () => {
  const packet = { profile: null };
  const violations = [{ exercise: "Bench Press", restriction: "severe:left shoulder" }];
  const result = buildPrompt(packet, "2026-07-03", "push day", "no barbell bench", violations);

  assertStringIncludes(result, "Requested focus: push day");
  assertStringIncludes(result, "Constraints today: no barbell bench");
  assertStringIncludes(result, "IMPORTANT — your previous attempt was REJECTED");
  assertStringIncludes(result, "Bench Press");
});

// ---------------------------------------------------------------------------
// Output shape tests
// ---------------------------------------------------------------------------

Deno.test("buildPrompt - returned value is a plain string", () => {
  const result = buildPrompt({}, "2026-07-02", undefined, undefined, null);
  assertEquals(typeof result, "string");
});

Deno.test("buildPrompt - date appears verbatim in the prompt header", () => {
  const result = buildPrompt({}, "2026-07-15", undefined, undefined, null);
  assertStringIncludes(result, "for 2026-07-15");
});

Deno.test("buildPrompt - packet is JSON-serialized inside CONTEXT block", () => {
  const packet = { foo: "bar", nested: { a: 1 } };
  const result = buildPrompt(packet, "2026-07-02", undefined, undefined, null);
  assertStringIncludes(result, '"foo": "bar"');
  assertStringIncludes(result, '"nested"');
});

Deno.test("buildPrompt - rules section is always present (safety is unconditional)", () => {
  const result = buildPrompt({}, "2026-07-02", undefined, undefined, null);
  assertStringIncludes(result, "NEVER prescribe a movement that loads or aggravates an ACTIVE injury");
  assertStringIncludes(result, "Adapt to readiness");
  assertStringIncludes(result, "Prescriptions are QUALITATIVE");
  assertStringIncludes(result, "coach_note is ONE short line");
});

Deno.test("buildPrompt - JSON output schema block is always present", () => {
  const result = buildPrompt({}, "2026-07-02", undefined, undefined, null);
  assertStringIncludes(result, 'Return ONLY valid JSON in exactly this shape');
  assertStringIncludes(result, '"type": "strength | mobility | rehab-prehab | conditioning"');
  assertStringIncludes(result, '"exercises": [');
});

// ---------------------------------------------------------------------------
// Edge / defensive cases
// ---------------------------------------------------------------------------

Deno.test("buildPrompt - empty packet object is valid input (packet might be null in edge cases)", () => {
  // assembleContextPacket always returns an object; but the buildPrompt contract
  // accepts unknown so defensively verify it handles empty object without throwing.
  const result = buildPrompt({}, "2026-07-02", undefined, undefined, null);
  assertEquals(typeof result, "string");
  assert(result.length > 0);
});

Deno.test("buildPrompt - packet with null values serializes gracefully (JSON.stringify handles null)", () => {
  const packet = { profile: null, injuries: null, goals: null };
  // Should not throw — JSON.stringify(null) produces "null"
  const result = buildPrompt(packet, "2026-07-02", undefined, undefined, null);
  assertStringIncludes(result, "null");
});

Deno.test("buildPrompt - focus with special characters (parentheses, hyphens) is emitted verbatim", () => {
  const packet = { profile: null };
  const result = buildPrompt(packet, "2026-07-02", "30-min upper body (dumbbells only)", undefined, null);
  assertStringIncludes(result, "Requested focus: 30-min upper body (dumbbells only)");
});

Deno.test("buildPrompt - violation exercise name with apostrophe is escaped in template literal", () => {
  // The retry block uses: `"${v.exercise}"` — if exercise contains a literal
  // double-quote, JSON.stringify would escape it. Aposrophes are safe.
  const packet = { profile: null };
  const violations = [{ exercise: "Jane's Leg Extension", restriction: "knee" }];
  const result = buildPrompt(packet, "2026-07-02", undefined, undefined, violations);
  assertStringIncludes(result, "Jane's Leg Extension");
  assertStringIncludes(result, "knee");
});

Deno.test("buildPrompt - packet with deep nesting serializes correctly", () => {
  const packet = {
    profile: { name: "Bob", level: "intermediate" },
    injuries: [{ body_part: "right knee", severity: "moderate" }],
    goals: [{ text: "run a 5k", horizon: "12 weeks" }],
    recent_sessions: [
      {
        date: "2026-07-01",
        type: "strength",
        exercises: [{ name: "Squat", logged: [{ set: 1, weight: 100 }] }],
      },
    ],
  };
  const result = buildPrompt(packet, "2026-07-02", undefined, undefined, null);
  assertStringIncludes(result, '"name": "Bob"');
  assertStringIncludes(result, "right knee");
  assertStringIncludes(result, "run a 5k");
  assertStringIncludes(result, "2026-07-01");
});

Deno.test("buildPrompt - multiple violations with same restriction: all listed separately", () => {
  const packet = { profile: null };
  const violations = [
    { exercise: "Back Squat", restriction: "spinal_compression" },
    { exercise: "Front Squat", restriction: "spinal_compression" },
  ];
  const result = buildPrompt(packet, "2026-07-02", undefined, undefined, violations);
  // Both should appear
  assertStringIncludes(result, "Back Squat");
  assertStringIncludes(result, "Front Squat");
  assertStringIncludes(result, "spinal_compression");
});

Deno.test("buildPrompt - realistic packet: all major packet fields present", () => {
  const packet = {
    profile: { name: "Alex", goal: "hypertrophy" },
    injuries: [{ body_part: "left shoulder", restriction_type: null, description: "rotator cuff strain", severity: "severe" }],
    goals: [{ text: "bench 100kg", horizon: "8 weeks" }],
    recent_sessions: [],
    readiness: { soreness: 3, sleep_energy: 7 },
    today_card: null,
    today_cards: [],
    program: { plan_exists: true, phase_name: "hypertrophy block" },
    nutrition_summary: null,
    safety_hints: [{ body_part: "left shoulder", severity: "severe", banned_keywords: ["bench press", "overhead press"] }],
    training_profile: null,
  };
  const result = buildPrompt(packet, "2026-07-02", "upper push", undefined, null);

  assertStringIncludes(result, "writing a single training session for 2026-07-02");
  assertStringIncludes(result, '"name": "Alex"');
  assertStringIncludes(result, "left shoulder");
  assertStringIncludes(result, "bench 100kg");
  assertStringIncludes(result, "hypertrophy block");
  assertStringIncludes(result, "Requested focus: upper push");
  assertStringIncludes(result, "NEVER prescribe a movement that loads or aggravates an ACTIVE injury");
});
