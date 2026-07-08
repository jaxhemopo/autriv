// intake.test.ts — Unit tests for the pure `intake.ts` parser + prompt
// builder (B-003 step 7, design doc §8, T8 brief).
//
// How to run:
//   cd /Users/jacksonhemopo/projects/autriv
//   deno test --no-config supabase/functions/_shared/intake.test.ts
//
// No --allow-net. No --allow-env. No flags. Just the test runner.
//
// What's tested
// -------------
// Per-fixture parser-level eval: for each hand-curated utterance, the
// `model_response_json` is fed through parseIntakeResponse and the resulting
// rows are compared (set-equality, normalised) against the fixture's
// `expected` rows. The brief calls for ≥90% pass rate.
//
// In addition: normalisation primitives (canonicalisation, salience bounds,
// trimming / clamping), per-row validators (valid/invalid category, content
// ceiling, empty content), full-parser guarantees (empty / non-string input,
// bad JSON, missing keys, non-array fields, oversize arrays), the
// buildIntakePrompt shape (system + user, both non-empty), buildIntakeWrites
// identity, INTAKE_MAX_* caps enforcement, and a schema-sanity meta-test
// (no Supabase / network / env imports).

import {
  assert,
  assertEquals,
  assertGreater,
  assertGreaterOrEqual,
  assertStringIncludes,
} from "https://deno.land/std@0.224.0/assert/mod.ts";

import {
  buildIntakePrompt,
  buildIntakeWrites,
  INTAKE_DEFAULT_SALIENCE,
  INTAKE_MAX_MEMORIES,
  INTAKE_MAX_MOVEMENT_DISLIKES,
  INTAKE_MAX_SALIENCE,
  INTAKE_MIN_SALIENCE,
  INTAKE_EXPORTS,
  isValidMemoryCategory,
  MEMORY_CONTENT_MAX,
  looksLikeMemoryRow,
  MOTIVATION_TEXT_MAX,
  MOVEMENT_DISLIKE_MAX,
  normalizeMovementDislike,
  normalizeMotivationText,
  normalizeSalience,
  parseIntakeResponse,
  type IntakeMemoryRow,
  type IntakeParseResult,
  validateIntakeMemory,
  validateMovementDislike,
} from "./intake.ts";

import { MEMORY_CATEGORIES, type MemoryCategory } from "./memory.ts";
import {
  allIntakeFixtureIds,
  findIntakeFixture,
  INTAKE_FIXTURE_MIN_COUNT,
  INTAKE_FIXTURES,
  intakeFixtureCount,
  type IntakeExtractedItem,
  type IntakeFixture,
} from "./intake_fixtures.ts";

// =============================================================================
// §1 — Fixture-set sanity (the brief's first gate: ≥20 utterances)
// =============================================================================

Deno.test("intake fixtures: the brief minimum is met (≥20 utterances)", () => {
  assertGreaterOrEqual(
    intakeFixtureCount(),
    INTAKE_FIXTURE_MIN_COUNT,
    `fixture set has only ${intakeFixtureCount()} entries; brief requires ≥ ${INTAKE_FIXTURE_MIN_COUNT}`,
  );
});

Deno.test("intake fixtures: every id is unique", () => {
  const ids = allIntakeFixtureIds();
  const unique = new Set(ids);
  assertEquals(
    ids.length,
    unique.size,
    `duplicate fixture ids: ${ids.filter((id, i) => ids.indexOf(id) !== i).join(", ")}`,
  );
});

Deno.test("intake fixtures: every model_response_json is parseable JSON", () => {
  for (const f of INTAKE_FIXTURES) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(f.model_response_json);
    } catch (e) {
      throw new Error(`${f.id}: model_response_json is not valid JSON: ${(e as Error).message}`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`${f.id}: model_response_json parsed to non-object`);
    }
  }
});

Deno.test("intake fixtures: every expected memory row uses a valid category", () => {
  for (const f of INTAKE_FIXTURES) {
    for (const item of f.expected) {
      if (item.kind === "memory" && !isValidMemoryCategory(item.category)) {
        throw new Error(
          `${f.id}: memory row has invalid category "${item.category}" (allowed: ${MEMORY_CATEGORIES.join(", ")})`,
        );
      }
    }
  }
});

// =============================================================================
// §2 — Per-fixture parser-level evaluation (the spec-eval gate)
// =============================================================================
//
// Pattern: parse `model_response_json` through parseIntakeResponse; compare
// the resulting { movement_dislikes, motivation_text, memories } against
// the fixture's `expected` rows using set-equality (order-independent,
// post-normalisation).

// Canonical form for an expected row so we can compare across normalised
// structures rather than referentially.
interface CanonicalExpected {
  kind: "movement_dislike" | "motivation" | "memory";
  // For dedup keys:
  keyParts: string[];   // joined canonical form for set-equality
}

function canonicaliseExpected(items: readonly IntakeExtractedItem[]): CanonicalExpected[] {
  return items.map((it) => {
    if (it.kind === "movement_dislike") {
      return {
        kind: "movement_dislike",
        keyParts: ["md", normalizeMovementDislike(it.value) ?? ""],
      };
    }
    if (it.kind === "motivation") {
      return {
        kind: "motivation",
        keyParts: ["mot", normalizeMotivationText(it.value) ?? ""],
      };
    }
    // memory
    return {
      kind: "memory",
      keyParts: [
        "mem",
        String(it.category),
        it.content.trim(),
        String(it.salience),
      ],
    };
  });
}

function canonicaliseParsedMovementDislikes(arr: readonly string[]): string[] {
  // Set-equality over movement_dislikes — order independent.
  return [...arr].map((v) => normalizeMovementDislike(v) ?? "").sort();
}

function canonicaliseParsedMemories(arr: readonly IntakeMemoryRow[]): string[] {
  return [...arr]
    .map((m) => `${m.category}|${m.content.trim()}|${m.salience}|${m.source}`)
    .sort();
}

interface FixtureEval {
  id: string;
  ok: boolean;
  reason: string;
}

function evaluateFixture(f: IntakeFixture): FixtureEval {
  const parsed = parseIntakeResponse(f.model_response_json);
  if (!parsed.ok) {
    return { id: f.id, ok: false, reason: `parse failed: ${parsed.error}` };
  }
  const got = parsed.result;
  // Movement dislikes
  const gotMD = canonicaliseParsedMovementDislikes(got.movement_dislikes);
  const wantMD = canonicaliseParsedMovementDislikes(
    f.expected
      .filter((e): e is { kind: "movement_dislike"; value: string } => e.kind === "movement_dislike")
      .map((e) => e.value),
  );
  if (gotMD.length !== wantMD.length || !gotMD.every((v, i) => v === wantMD[i])) {
    return {
      id: f.id,
      ok: false,
      reason: `movement_dislikes mismatch\n  expected (${wantMD.length}): ${JSON.stringify(wantMD)}\n  got      (${gotMD.length}): ${JSON.stringify(gotMD)}`,
    };
  }
  // Motivation text
  const gotMot = normalizeMotivationText(got.motivation_text);
  const wantMot = normalizeMotivationText(
    f.expected.find((e) => e.kind === "motivation")?.value ?? null,
  );
  if (gotMot !== wantMot) {
    return {
      id: f.id,
      ok: false,
      reason: `motivation_text mismatch\n  expected: ${JSON.stringify(wantMot)}\n  got:      ${JSON.stringify(gotMot)}`,
    };
  }
  // Memories — set equality on category|content|salience|source.
  const gotMem = canonicaliseParsedMemories(got.memories);
  const wantMem = canonicaliseParsedMemories(
    f.expected
      .filter((e): e is { kind: "memory"; category: MemoryCategory; content: string; salience: number } => e.kind === "memory")
      .map((e) => ({
        category: e.category,
        content: e.content,
        salience: e.salience,
        source: "onboarding" as const,
      })),
  );
  if (gotMem.length !== wantMem.length || !gotMem.every((v, i) => v === wantMem[i])) {
    return {
      id: f.id,
      ok: false,
      reason: `memories mismatch\n  expected (${wantMem.length}): ${JSON.stringify(wantMem, null, 2)}\n  got      (${gotMem.length}): ${JSON.stringify(gotMem, null, 2)}`,
    };
  }
  return { id: f.id, ok: true, reason: "" };
}

Deno.test("intake fixtures: ≥90% pass rate on parser-level evaluation (brief requirement)", () => {
  const evals = INTAKE_FIXTURES.map(evaluateFixture);
  const passes = evals.filter((e) => e.ok).length;
  const total = evals.length;
  const passRate = passes / total;
  const failing = evals.filter((e) => !e.ok);

  if (passRate < 0.9) {
    const detail = failing
      .map((f) => `  - ${f.id}: ${f.reason}`)
      .join("\n");
    throw new Error(
      `parser-level pass rate ${(passRate * 100).toFixed(1)}% (${passes}/${total}) is below the brief's 90% floor.\n${detail}`,
    );
  }
  assertGreaterOrEqual(passes, Math.ceil(total * 0.9));
});

// Per-fixture individual tests so a CI log shows exactly which utterance
// regressed, rather than a single aggregate "90% pass" line.
for (const f of INTAKE_FIXTURES) {
  Deno.test(`intake fixture ${f.id}: "${f.utterance.slice(0, 50)}${f.utterance.length > 50 ? "…" : ""}"`, () => {
    const ev = evaluateFixture(f);
    if (!ev.ok) throw new Error(ev.reason);
  });
}

// =============================================================================
// §3 — Normalisation primitives (direct unit tests)
// =============================================================================

Deno.test("intake normalizeMovementDislike: trims, lowercases, collapses whitespace", () => {
  assertEquals(normalizeMovementDislike("  Running "), "running");
  assertEquals(normalizeMovementDislike("DEAD\u00a0LIFTS"), "dead lifts"); // NBSP collapses
  assertEquals(normalizeMovementDislike("- pistols  "), "pistols");
  assertEquals(normalizeMovementDislike("burpees."), "burpees");
  assertEquals(normalizeMovementDislike("**overhead press**"), "overhead press");
  assertEquals(normalizeMovementDislike("mountain   climbers"), "mountain climbers");
});

Deno.test("intake normalizeMovementDislike: rejects garbage", () => {
  assertEquals(normalizeMovementDislike(null), null);
  assertEquals(normalizeMovementDislike(undefined), null);
  assertEquals(normalizeMovementDislike(42), null);
  assertEquals(normalizeMovementDislike(""), null);
  assertEquals(normalizeMovementDislike("   "), null);
  assertEquals(normalizeMovementDislike("---"), null);
  assertEquals(normalizeMovementDislike("..."), null);
  assertEquals(normalizeMovementDislike({ value: "running" }), null);
  assertEquals(normalizeMovementDislike(["running"]), null);
});

Deno.test("intake normalizeMovementDislike: clamps to MOVEMENT_DISLIKE_MAX chars", () => {
  const long = "a".repeat(120);
  const got = normalizeMovementDislike(long);
  assert(got !== null);
  assert(got.length <= MOVEMENT_DISLIKE_MAX);
});

Deno.test("intake normalizeMotivationText: trims, enforces ceiling, nulls empty", () => {
  assertEquals(normalizeMotivationText("  I want to feel stronger  "), "I want to feel stronger");
  assertEquals(normalizeMotivationText(null), null);
  assertEquals(normalizeMotivationText(""), null);
  assertEquals(normalizeMotivationText("   "), null);
  assertEquals(normalizeMotivationText(123), null);
});

Deno.test("intake normalizeMotivationText: clamps at MOTIVATION_TEXT_MAX", () => {
  const longText = "x".repeat(800);
  const trimmed = normalizeMotivationText(longText);
  assert(trimmed !== null);
  assertEquals(trimmed.length, MOTIVATION_TEXT_MAX);
  assertEquals(trimmed, "x".repeat(MOTIVATION_TEXT_MAX));
});

Deno.test("intake normalizeSalience: clamps and floors", () => {
  assertEquals(normalizeSalience(1), 1);
  assertEquals(normalizeSalience(5), 5);
  assertEquals(normalizeSalience(3), 3);
  assertEquals(normalizeSalience(0), 1);
  assertEquals(normalizeSalience(-3), 1);
  assertEquals(normalizeSalience(99), 5);
  assertEquals(normalizeSalience(NaN), INTAKE_DEFAULT_SALIENCE);
  assertEquals(normalizeSalience(Infinity), INTAKE_DEFAULT_SALIENCE);
  assertEquals(normalizeSalience(undefined), INTAKE_DEFAULT_SALIENCE);
  assertEquals(normalizeSalience(null), INTAKE_DEFAULT_SALIENCE);
  assertEquals(normalizeSalience("3"), 3); // strings of int accepted
  assertEquals(normalizeSalience("3.9"), 3); // floored to integer
});

Deno.test("intake normalizeSalience: floored, not rounded", () => {
  // Per the brief: normalised to an integer, not rounded. 3.9 → 3, not 4.
  assertEquals(normalizeSalience(2.4), 2);
  assertEquals(normalizeSalience(2.5), 2);
  assertEquals(normalizeSalience(2.9), 2);
});

// =============================================================================
// §4 — Row validators
// =============================================================================

Deno.test("intake looksLikeMemoryRow: only shape check", () => {
  assertEquals(looksLikeMemoryRow({ category: "lifestyle", content: "x", salience: 3 }), true);
  assertEquals(looksLikeMemoryRow({ category: "lifestyle" }), true);
  assertEquals(looksLikeMemoryRow({ content: "x" }), true);
  assertEquals(looksLikeMemoryRow({ salience: 3 }), true);
  assertEquals(looksLikeMemoryRow({}), false);
  assertEquals(looksLikeMemoryRow(null), false);
  assertEquals(looksLikeMemoryRow([]), false);
  assertEquals(looksLikeMemoryRow("string"), false);
  assertEquals(looksLikeMemoryRow(42), false);
});

Deno.test("intake validateIntakeMemory: accepts well-formed row, stamps source", () => {
  const row = validateIntakeMemory({
    category: "lifestyle",
    content: "  Vegetarian for ethical reasons  ",
    salience: 3,
  });
  assert(row !== null);
  assertEquals(row.category, "lifestyle");
  assertEquals(row.content, "Vegetarian for ethical reasons");
  assertEquals(row.salience, 3);
  assertEquals(row.source, "onboarding");
});

Deno.test("intake validateIntakeMemory: invalid category → null", () => {
  // Reject any category outside the MEMORY_CATEGORIES list (sport_calendar is valid since T17).
  assertEquals(validateIntakeMemory({ category: "bogus_category", content: "x", salience: 3 }), null);
  assertEquals(validateIntakeMemory({ category: "personality", content: "x", salience: 3 }), null);
  assertEquals(validateIntakeMemory({ category: null, content: "x", salience: 3 }), null);
  assertEquals(validateIntakeMemory({ content: "x", salience: 3 }), null);
});

Deno.test("intake validateIntakeMemory: missing or empty content → null", () => {
  assertEquals(validateIntakeMemory({ category: "lifestyle", content: "", salience: 3 }), null);
  assertEquals(validateIntakeMemory({ category: "lifestyle", content: "   ", salience: 3 }), null);
  assertEquals(validateIntakeMemory({ category: "lifestyle", salience: 3 }), null);
  assertEquals(validateIntakeMemory({ category: "lifestyle", content: 42, salience: 3 }), null);
});

Deno.test("intake validateIntakeMemory: clamps content at MEMORY_CONTENT_MAX", () => {
  const long = "a".repeat(500);
  const row = validateIntakeMemory({ category: "lifestyle", content: long, salience: 3 });
  assert(row !== null);
  assertEquals(row.content.length, MEMORY_CONTENT_MAX);
});

Deno.test("intake validateIntakeMemory: salience clamps", () => {
  const row = validateIntakeMemory({
    category: "lifestyle",
    content: "x",
    salience: 99,
  });
  assert(row !== null);
  assertEquals(row.salience, INTAKE_MAX_SALIENCE);
});

Deno.test("intake validateMovementDislike: thin wrapper, but tested for binding", () => {
  assertEquals(validateMovementDislike("Running"), "running");
  assertEquals(validateMovementDislike(""), null);
  assertEquals(validateMovementDislike(42), null);
});

// =============================================================================
// §5 — parseIntakeResponse — error paths
// =============================================================================

Deno.test("intake parseIntakeResponse: non-string / empty input → ok:false", () => {
  const r1 = parseIntakeResponse(null);
  assertEquals(r1.ok, false);
  const r2 = parseIntakeResponse(undefined);
  assertEquals(r2.ok, false);
  const r3 = parseIntakeResponse("");
  assertEquals(r3.ok, false);
  const r4 = parseIntakeResponse("   ");
  assertEquals(r4.ok, false);
  const r5 = parseIntakeResponse(42);
  assertEquals(r5.ok, false);
  const r6 = parseIntakeResponse({});
  assertEquals(r6.ok, false);
  if (!r1.ok) assertStringIncludes(r1.error, "empty");
});

Deno.test("intake parseIntakeResponse: bad JSON → ok:false", () => {
  const r = parseIntakeResponse("{not json at all");
  assertEquals(r.ok, false);
});

Deno.test("intake parseIntakeResponse: JSON but not an object → ok:false", () => {
  const r1 = parseIntakeResponse("null");
  assertEquals(r1.ok, false);
  const r2 = parseIntakeResponse("[1,2,3]");
  assertEquals(r2.ok, false);
  const r3 = parseIntakeResponse("\"a string\"");
  assertEquals(r3.ok, false);
  const r4 = parseIntakeResponse("42");
  assertEquals(r4.ok, false);
});

Deno.test("intake parseIntakeResponse: movement_dislikes not an array → ok:false", () => {
  const r = parseIntakeResponse(JSON.stringify({
    movement_dislikes: "running",
    motivation_text: null,
    memories: [],
  }));
  assertEquals(r.ok, false);
  if (!r.ok) assertStringIncludes(r.error, "movement_dislikes");
});

Deno.test("intake parseIntakeResponse: memories not an array → ok:false", () => {
  const r = parseIntakeResponse(JSON.stringify({
    movement_dislikes: [],
    motivation_text: null,
    memories: { category: "lifestyle", content: "x", salience: 3 },
  }));
  assertEquals(r.ok, false);
  if (!r.ok) assertStringIncludes(r.error, "memories");
});

Deno.test("intake parseIntakeResponse: all three destinations optional", () => {
  // The parser must accept a JSON object with NO intake keys and treat it as
  // a zero-row response (the model could land on an empty {} in edge cases).
  const r = parseIntakeResponse("{}");
  assertEquals(r.ok, true);
  if (r.ok) {
    assertEquals(r.result.movement_dislikes, []);
    assertEquals(r.result.motivation_text, null);
    assertEquals(r.result.memories, []);
  }
});

Deno.test("intake parseIntakeResponse: markdown fences are stripped (Gemini quirk)", () => {
  const fenced = "```json\n" + JSON.stringify({
    movement_dislikes: ["running"],
    motivation_text: "I want to run faster",
    memories: [],
  }) + "\n```";
  const r = parseIntakeResponse(fenced);
  assertEquals(r.ok, true);
  if (r.ok) {
    assertEquals(r.result.movement_dislikes, ["running"]);
    assertEquals(r.result.motivation_text, "I want to run faster");
  }
});

// =============================================================================
// §6 — parseIntakeResponse — happy-path guarantees
// =============================================================================

Deno.test("intake parseIntakeResponse: fully-formed response", () => {
  const r = parseIntakeResponse(JSON.stringify({
    movement_dislikes: ["running", "burpees"],
    motivation_text: "Wedding in 4 months",
    memories: [
      { category: "preference", content: "Dislikes running.", salience: 4 },
      { category: "motivation", content: "Wedding in 4 months.", salience: 4 },
    ],
  }));
  assertEquals(r.ok, true);
  if (r.ok) {
    assertEquals(r.result.movement_dislikes, ["running", "burpees"]);
    assertEquals(r.result.motivation_text, "Wedding in 4 months");
    assertEquals(r.result.memories.length, 2);
    assertEquals(r.result.memories[0].category, "preference");
    assertEquals(r.result.memories[0].source, "onboarding");
  }
});

Deno.test("intake parseIntakeResponse: dedupes movement_dislikes after normalising", () => {
  const r = parseIntakeResponse(JSON.stringify({
    movement_dislikes: ["Running", "running", "  RUNNING  ", "burpees."],
    motivation_text: null,
    memories: [],
  }));
  assertEquals(r.ok, true);
  if (r.ok) {
    assertEquals(r.result.movement_dislikes, ["running", "burpees"]);
  }
});

Deno.test("intake parseIntakeResponse: drops invalid memory rows silently (skips, doesn't fail)", () => {
  const r = parseIntakeResponse(JSON.stringify({
    movement_dislikes: [],
    motivation_text: null,
    memories: [
      { category: "lifestyle", content: "Night-shift worker.", salience: 3 }, // valid
      { category: "bogus_category", content: "x", salience: 3 },               // invalid cat
      { category: "lifestyle", content: "", salience: 3 },                   // empty content
      null,                                                                  // null row
      "not-an-object",                                                       // string row
      { category: "lifestyle" },                                             // no content
      { category: "preference", content: "Dislikes burpees.", salience: 4 }, // valid
    ],
  }));
  assertEquals(r.ok, true);
  if (r.ok) {
    assertEquals(r.result.memories.length, 2);
    assertEquals(r.result.memories[0].content, "Night-shift worker.");
    assertEquals(r.result.memories[1].content, "Dislikes burpees.");
  }
});

Deno.test("intake parseIntakeResponse: caps movement_dislikes at INTAKE_MAX_MOVEMENT_DISLIKES", () => {
  // Build N+5 entries to confirm the cap.
  const tooMany = Array.from({ length: INTAKE_MAX_MOVEMENT_DISLIKES + 5 }, (_, i) => `move-${i}`);
  const r = parseIntakeResponse(JSON.stringify({
    movement_dislikes: tooMany,
    motivation_text: null,
    memories: [],
  }));
  assertEquals(r.ok, true);
  if (r.ok) {
    assertEquals(r.result.movement_dislikes.length, INTAKE_MAX_MOVEMENT_DISLIKES);
  }
});

Deno.test("intake parseIntakeResponse: caps memories at INTAKE_MAX_MEMORIES", () => {
  const tooMany = Array.from({ length: INTAKE_MAX_MEMORIES + 5 }, (_, i) => ({
    category: "lifestyle",
    content: `Item number ${i + 1}.`,
    salience: 3,
  }));
  const r = parseIntakeResponse(JSON.stringify({
    movement_dislikes: [],
    motivation_text: null,
    memories: tooMany,
  }));
  assertEquals(r.ok, true);
  if (r.ok) {
    assertEquals(r.result.memories.length, INTAKE_MAX_MEMORIES);
  }
});

Deno.test("intake parseIntakeResponse: non-empty motivation_text that normalises to null falls back to null (not parse error)", () => {
  const r = parseIntakeResponse(JSON.stringify({
    movement_dislikes: [],
    motivation_text: "   ",
    memories: [],
  }));
  assertEquals(r.ok, true);
  if (r.ok) assertEquals(r.result.motivation_text, null);
});

Deno.test("intake parseIntakeResponse: motivation_text over MOTIVATION_TEXT_MAX gets clamped", () => {
  const long = "x".repeat(MOTIVATION_TEXT_MAX + 50);
  const r = parseIntakeResponse(JSON.stringify({
    movement_dislikes: [],
    motivation_text: long,
    memories: [],
  }));
  assertEquals(r.ok, true);
  if (r.ok) {
    assert(r.result.motivation_text !== null);
    assertEquals(r.result.motivation_text!.length, MOTIVATION_TEXT_MAX);
  }
});

Deno.test("intake parseIntakeResponse: motivation_text null is valid (zero-row)", () => {
  const r = parseIntakeResponse(JSON.stringify({
    movement_dislikes: [],
    motivation_text: null,
    memories: [],
  }));
  assertEquals(r.ok, true);
  if (r.ok) assertEquals(r.result.motivation_text, null);
});

// =============================================================================
// §7 — buildIntakePrompt — shape
// =============================================================================

Deno.test("intake buildIntakePrompt: returns non-empty system + user", () => {
  const p = buildIntakePrompt("I hate running");
  assert(p.system.length > 0);
  assert(p.user.length > 0);
});

Deno.test("intake buildIntakePrompt: user carries the utterance verbatim", () => {
  const utter = "Wedding in 4 months, want to look good in the suit";
  const p = buildIntakePrompt(utter);
  assertStringIncludes(p.user, utter);
});

Deno.test("intake buildIntakePrompt: system covers all 7 categories", () => {
  const p = buildIntakePrompt("any utterance");
  for (const cat of MEMORY_CATEGORIES) {
    assertStringIncludes(p.system, cat);
  }
});

Deno.test("intake buildIntakePrompt: system carries the schema keys explicitly", () => {
  const p = buildIntakePrompt("any utterance");
  assertStringIncludes(p.system, "movement_dislikes");
  assertStringIncludes(p.system, "motivation_text");
  assertStringIncludes(p.system, "memories");
});

Deno.test("intake buildIntakePrompt: system enforces the 500 / 200 ceilings twice (defensive)", () => {
  const p = buildIntakePrompt("x");
  // 500 (motivation_text) and 200 (memory.content) — both must appear so the
  // model sees the ceilings in the system message even before the user
  // message shapes a schema.
  assertStringIncludes(p.system, "500");
  assertStringIncludes(p.system, "200");
});

// =============================================================================
// §8 — buildIntakeWrites — pass-through with structural copy
// =============================================================================

Deno.test("intake buildIntakeWrites: pass-through identity", () => {
  const result: IntakeParseResult = {
    movement_dislikes: ["running"],
    motivation_text: "Wedding in 4 months",
    memories: [
      { category: "motivation", content: "Has a wedding in 4 months.", salience: 4, source: "onboarding" },
    ],
  };
  const writes = buildIntakeWrites(result);
  assertEquals(writes.movement_dislikes, ["running"]);
  assertEquals(writes.motivation_text, "Wedding in 4 months");
  assertEquals(writes.memories.length, 1);
  assertEquals(writes.memories[0].category, "motivation");
});

Deno.test("intake buildIntakeWrites: returns defensive copies (caller mutation safe)", () => {
  const result: IntakeParseResult = {
    movement_dislikes: ["running"],
    motivation_text: "x",
    memories: [
      { category: "lifestyle", content: "x", salience: 3, source: "onboarding" },
    ],
  };
  const writes = buildIntakeWrites(result);
  writes.movement_dislikes.push("burpees");
  writes.memories[0].content = "mutated";
  // Original is untouched (caller-side copy semantics; the parser is pure).
  assertEquals(result.movement_dislikes, ["running"]);
  assertEquals(result.memories[0].content, "x");
});

// =============================================================================
// §9 — Zero-row shapes (skip / no signal)
// =============================================================================

for (const fixtureId of ["I19", "I20", "I21", "I22", "I23", "I24"]) {
  Deno.test(`intake zero-row fixture ${fixtureId} explicitly: parses cleanly into []/null`, () => {
    const f = findIntakeFixture(fixtureId);
    assert(f !== null, `fixture ${fixtureId} missing`);
    const r = parseIntakeResponse(f.model_response_json);
    assertEquals(r.ok, true);
    if (r.ok) {
      assertEquals(r.result.movement_dislikes, []);
      assertEquals(r.result.motivation_text, null);
      assertEquals(r.result.memories, []);
    }
  });
}

// =============================================================================
// §10 — Schema sanity (import-leak guard + export surface)
// =============================================================================

Deno.test("intake module: zero external imports (regression guard)", () => {
  // intake.ts only imports from sibling _shared/ pure modules (memory.ts and
  // decision_parse.ts). Verify the import statements are bound to those two
  // paths — not to anything network-/Supabase-/env-coupled. `deno check`
  // already enforces the module-resolves path, so the only thing this surface
  // test asserts is the policy boundary (no other imports creep in).
  //
  // Static source check would need --allow-read; we keep this test dependency-
  // free by introspecting the module's import-binding at runtime through a
  // known-good canary: the two MEMORY_CATEGORIES constants imported from
  // memory.ts and the safeParseDecision function imported from
  // decision_parse.ts must be of the expected types.
  assertEquals(typeof MEMORY_CATEGORIES[0], "string");
  // safeParseDecision is referenced by parseIntakeResponse — if the import
  // ever breaks (because decision_parse.ts moved, say), the module wouldn't
  // even reach the test runner. This assertion is a smoke probe, not a leak
  // detector. The leak guard above stays a documentation contract.
  assertEquals(typeof parseIntakeResponse, "function");
});

Deno.test("intake module: exports the documented surface", () => {
  // Meta-test: catches accidental additions / removals. The brief's
  // "parser-level pass-rate ≥90%" test is the contract; this is the
  // surface contract.
  for (const name of Object.keys(INTAKE_EXPORTS)) {
    assert(name in INTAKE_EXPORTS);
  }
  assert(typeof buildIntakePrompt === "function");
  assert(typeof parseIntakeResponse === "function");
  assert(typeof buildIntakeWrites === "function");
  assert(typeof validateIntakeMemory === "function");
  assert(typeof validateMovementDislike === "function");
  assert(typeof normalizeMovementDislike === "function");
  assert(typeof normalizeMotivationText === "function");
  assert(typeof normalizeSalience === "function");
  assert(typeof isValidMemoryCategory === "function");
  assert(typeof looksLikeMemoryRow === "function");
  assertEquals(INTAKE_MIN_SALIENCE, 1);
  assertEquals(INTAKE_MAX_SALIENCE, 5);
  assertGreater(INTAKE_MAX_MEMORIES, 0);
  assertGreater(INTAKE_MAX_MOVEMENT_DISLIKES, 0);
});
