// Pure tests for memory_dedupe.ts — zero external imports, zero network,
// zero Supabase. Tests the decision logic only.
//
// Run:
//   cd /Users/jacksonhemopo/projects/autriv
//   deno test --no-config supabase/functions/_shared/memory_dedupe.test.ts
//
// (No --allow-net. No --allow-read. Just the test runner — mirrors cost.test.ts.)

import { assert, assertEquals, assertExists } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  bumpSalience,
  decideRememberAction,
  MEMORY_ACTIVE_CAP,
  parseDedupeResponse,
  type RememberCandidate,
} from "./memory_dedupe.ts";
import {
  buildMemoryDedupePrompt,
  type MemoryRow,
} from "./memory.ts";

// ── Test fixtures ─────────────────────────────────────────────────────────────

const makeRow = (overrides: Partial<MemoryRow> = {}): MemoryRow => ({
  id: "row-1",
  category: "schedule",
  content: "I play rugby on Saturdays",
  salience: 3,
  status: "active",
  last_affirmed_at: "2026-06-01T00:00:00Z",
  ...overrides,
});

const CANDIDATE: RememberCandidate = {
  category: "schedule",
  content: "Rugby is every Saturday",
  salience: 4,
};

const TODAY = "2026-07-03T00:00:00Z";

// ── decideRememberAction ──────────────────────────────────────────────────────

Deno.test("decideRememberAction: dedupe hit → match", () => {
  const rows = [makeRow({ id: "abc" })];
  const result = decideRememberAction(CANDIDATE, rows, "abc", TODAY);
  assertEquals(result.action, "match");
  if (result.action === "match") assertEquals(result.matchId, "abc");
});

Deno.test("decideRememberAction: dedupe hit returns correct id from multiple rows", () => {
  const rows = [makeRow({ id: "x" }), makeRow({ id: "y" }), makeRow({ id: "z" })];
  const result = decideRememberAction(CANDIDATE, rows, "y", TODAY);
  assertEquals(result.action, "match");
  if (result.action === "match") assertEquals(result.matchId, "y");
});

Deno.test("decideRememberAction: no dedupe + under cap → insert", () => {
  const rows = [makeRow({ id: "a" }), makeRow({ id: "b" })];
  const result = decideRememberAction(CANDIDATE, rows, null, TODAY);
  assertEquals(result.action, "insert");
});

Deno.test("decideRememberAction: no dedupe + empty rows → insert", () => {
  const result = decideRememberAction(CANDIDATE, [], null, TODAY);
  assertEquals(result.action, "insert");
});

Deno.test("decideRememberAction: no dedupe + null/undefined rows → insert (null-safe)", () => {
  assertEquals(decideRememberAction(CANDIDATE, null, null, TODAY).action, "insert");
  assertEquals(decideRememberAction(CANDIDATE, undefined, null, TODAY).action, "insert");
});

Deno.test("decideRememberAction: no dedupe + at cap (40) → evict", () => {
  const rows: MemoryRow[] = Array.from({ length: MEMORY_ACTIVE_CAP }, (_, i) =>
    makeRow({ id: `row-${i}`, salience: 3 })
  );
  const result = decideRememberAction(CANDIDATE, rows, null, TODAY);
  assertEquals(result.action, "evict");
  if (result.action === "evict") {
    assertExists(result.evictRow);
    assertEquals(result.evictRow.id, "row-0");
  }
});

Deno.test("decideRememberAction: no dedupe + cap-1 rows → insert (grows to cap, still insert)", () => {
  // cap-1 = 39 rows. Next insert makes 40, which is still < cap (40). No evict needed yet.
  const rows: MemoryRow[] = Array.from({ length: MEMORY_ACTIVE_CAP - 1 }, (_, i) =>
    makeRow({ id: `row-${i}` })
  );
  const result = decideRememberAction(CANDIDATE, rows, null, TODAY);
  assertEquals(result.action, "insert");
});

Deno.test("decideRememberAction: model failure → insert without dedupe (never lose a memory)", () => {
  // dedupeResponse=null when model fails or returns garbage. This should NOT
  // throw and should NOT skip the insert — degrade gracefully to insert.
  const rows = [makeRow({ id: "a" }), makeRow({ id: "b" })];
  const result = decideRememberAction(CANDIDATE, rows, null, TODAY);
  assertEquals(result.action, "insert");
});

Deno.test("decideRememberAction: evict selects lowest salience / oldest affirmation", () => {
  const rows: MemoryRow[] = [
    makeRow({ id: "high", salience: 5, last_affirmed_at: "2026-06-01T00:00:00Z" }),
    makeRow({ id: "mid", salience: 3, last_affirmed_at: "2026-07-01T00:00:00Z" }),
    makeRow({ id: "low", salience: 1, last_affirmed_at: "2026-05-01T00:00:00Z" }),
    ...Array.from({ length: MEMORY_ACTIVE_CAP - 3 }, (_, i) =>
      makeRow({ id: `fill-${i}`, salience: 4, last_affirmed_at: "2026-06-15T00:00:00Z" })
    ),
  ];
  const result = decideRememberAction(CANDIDATE, rows, null, TODAY);
  assertEquals(result.action, "evict");
  if (result.action === "evict") assertEquals(result.evictRow.id, "low");
});

Deno.test("decideRememberAction: evict ties broken by oldest affirmation", () => {
  const rows: MemoryRow[] = [
    makeRow({ id: "older", salience: 3, last_affirmed_at: "2026-05-01T00:00:00Z" }),
    makeRow({ id: "newer", salience: 3, last_affirmed_at: "2026-07-01T00:00:00Z" }),
    ...Array.from({ length: MEMORY_ACTIVE_CAP - 2 }, (_, i) =>
      makeRow({ id: `fill-${i}`, salience: 4 })
    ),
  ];
  const result = decideRememberAction(CANDIDATE, rows, null, TODAY);
  assertEquals(result.action, "evict");
  if (result.action === "evict") assertEquals(result.evictRow.id, "older");
});

// ── bumpSalience ─────────────────────────────────────────────────────────────

Deno.test("bumpSalience: returns the higher value", () => {
  assertEquals(bumpSalience(3, 5), 5);
  assertEquals(bumpSalience(5, 3), 5);
  assertEquals(bumpSalience(3, 3), 3);
  assertEquals(bumpSalience(4, 2), 4);
});

Deno.test("bumpSalience: clamps to 1..5 range", () => {
  assertEquals(bumpSalience(1, 1), 1);
  assertEquals(bumpSalience(5, 5), 5);
  assertEquals(bumpSalience(0, 3), 3);
  assertEquals(bumpSalience(3, 0), 3);
  assertEquals(bumpSalience(6, 3), 5);
  assertEquals(bumpSalience(3, 6), 5);
});

// ── parseDedupeResponse ───────────────────────────────────────────────────────

// Note: parseDedupeResponse expects a raw JSON STRING (the model output),
// NOT an already-parsed object. Use a string to simulate the actual model call.
Deno.test("parseDedupeResponse: returns id when in knownIds", () => {
  const knownIds = ["id-a", "id-b", "id-c"];
  assertEquals(parseDedupeResponse('{"same_as":"id-b"}', knownIds), "id-b");
  assertEquals(parseDedupeResponse('{"same_as":"id-a"}', knownIds), "id-a");
});

Deno.test("parseDedupeResponse: returns null for hallucinated id", () => {
  assertEquals(parseDedupeResponse({ same_as: "not-a-real-id" }, ["id-a", "id-b"]), null);
});

Deno.test("parseDedupeResponse: returns null for unknown top-level key", () => {
  assertEquals(parseDedupeResponse({ not_same_as: "id-a" }, ["id-a"]), null);
});

Deno.test("parseDedupeResponse: returns null for non-string id", () => {
  assertEquals(parseDedupeResponse({ same_as: 123 }, ["id-a"]), null);
  assertEquals(parseDedupeResponse({ same_as: null }, ["id-a"]), null);
});

Deno.test("parseDedupeResponse: returns null for empty/whitespace string", () => {
  assertEquals(parseDedupeResponse({ same_as: "" }, ["id-a"]), null);
  assertEquals(parseDedupeResponse({ same_as: "   " }, ["id-a"]), null);
});

Deno.test("parseDedupeResponse: returns null for non-object input", () => {
  assertEquals(parseDedupeResponse("not an object", ["id-a"]), null);
  assertEquals(parseDedupeResponse(null, ["id-a"]), null);
  assertEquals(parseDedupeResponse(undefined, ["id-a"]), null);
  assertEquals(parseDedupeResponse([], ["id-a"]), null);
});

// ── buildMemoryDedupePrompt ───────────────────────────────────────────────────

Deno.test("buildMemoryDedupePrompt: returns non-empty system and user strings", () => {
  const candidate = { category: "lifestyle", content: "I work night shifts" };
  const existing = [
    { id: "a", content: "I work nights" },
    { id: "b", content: "I hate burpees" },
  ];
  const { system, user } = buildMemoryDedupePrompt(candidate, existing);
  assertEquals(typeof system, "string");
  assertEquals(typeof user, "string");
  assert(system.length > 0);
  assert(user.length > 0);
});

Deno.test("buildMemoryDedupePrompt: candidate category and content in user prompt", () => {
  const candidate = { category: "schedule", content: "I train at 5am" };
  const existing: { id: string; content: string }[] = [];
  const { user } = buildMemoryDedupePrompt(candidate, existing);
  assert(user.includes("schedule"));
  assert(user.includes("I train at 5am"));
});

Deno.test("buildMemoryDedupePrompt: existing ids and contents appear in user prompt", () => {
  const candidate = { category: "pref", content: "no burpees" };
  const existing = [
    { id: "x", content: "hates burpees" },
    { id: "y", content: "loves deadlifts" },
  ];
  const { user } = buildMemoryDedupePrompt(candidate, existing);
  assert(user.includes("x: hates burpees"));
  assert(user.includes("y: loves deadlifts"));
});

Deno.test("buildMemoryDedupePrompt: handles empty existing array", () => {
  const candidate = { category: "motivation", content: "want to get stronger" };
  const { system, user } = buildMemoryDedupePrompt(candidate, []);
  assertEquals(typeof system, "string");
  assertEquals(typeof user, "string");
  assert(user.includes("STORED facts:"));
});

// ── Constants ────────────────────────────────────────────────────────────────

Deno.test("MEMORY_ACTIVE_CAP is 40 (design §3 hard cap)", () => {
  assertEquals(MEMORY_ACTIVE_CAP, 40);
});
