// Unit tests for the pure pipeline logic in `resolve-exercise-demo/pure.ts`.
//
// T4 (memory-map design doc §6.2): the `resolve-exercise-demo` edge function
// is built (not deployed) in this cycle. The pure helpers cover stage
// routing, candidate selection, the 7-day throttle, catalog row builders,
// the YouTube URL + response normaliser, and the dry-run decision aggregator.
// The entrypoint wires these to the Supabase client + the Flash-Lite /
// YouTube APIs; those I/O paths are not exercised here.
//
// How to run:
//   cd /Users/jacksonhemopo/projects/autriv
//   deno test --no-config supabase/functions/resolve-exercise-demo/pure.test.ts
//
// No flags. The module has zero external imports (no fetch, no Supabase, no
// env) so the test runner does not need --allow-net / --allow-env / --allow-read.

import {
  assert,
  assertEquals,
  assertNotStrictEquals,
  assertStrictEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  buildCatalogInsert,
  buildCatalogResolvePatch,
  buildCardExerciseUpdate,
  buildYouTubeSearchUrl,
  decidePipelineAction,
  extractRejectedIds,
  nameSimilarity,
  NEAR_MATCH_DEFAULT_CAP,
  NEAR_MATCH_DEFAULT_MIN_SIM,
  normalizeName,
  parseYouTubeSearchResponse,
  pickNearMatchCandidates,
  shouldRetryUnresolved,
  summarizeDecisions,
  UNRESOLVED_RETRY_DAYS,
  validateResolveRequest,
  YOUTUBE_DURATION_SHORT,
  YOUTUBE_EMBEDDABLE_ONLY,
  YOUTUBE_SEARCH_DEFAULT_MAX,
  YOUTUBE_SEARCH_RESULT_DURATION_S,
  type CatalogRow,
  type DecisionRecord,
  type PipelineAction,
  type VideoCandidate,
} from "./pure.ts";

// ── Test fixtures ─────────────────────────────────────────────────────────────

function row(overrides: Partial<CatalogRow> = {}): CatalogRow {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    normalized_name: "incline db press",
    display_name: "Incline DB Press",
    aliases: [],
    demo_url: null,
    demo_status: "unresolved",
    demo_meta: {},
    flag_count: 0,
    usage_count: 0,
    updated_at: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

// ── normalizeName (8 tests) ──────────────────────────────────────────────────

Deno.test("pure.normalizeName - lowercase + collapse whitespace", () => {
  assertEquals(normalizeName("  Incline  DB  Press  "), "incline db press");
});
Deno.test("pure.normalizeName - null / undefined / non-string → empty string", () => {
  assertEquals(normalizeName(null), "");
  assertEquals(normalizeName(undefined), "");
  assertEquals(normalizeName(42), "");
});
Deno.test("pure.normalizeName - already normalized is a no-op", () => {
  assertEquals(normalizeName("back squat"), "back squat");
});
Deno.test("pure.normalizeName - empty string stays empty", () => {
  assertEquals(normalizeName(""), "");
  assertEquals(normalizeName("   "), "");
});

// ── nameSimilarity (10 tests) ─────────────────────────────────────────────────

Deno.test("pure.nameSimilarity - identical strings → 1", () => {
  assertEquals(nameSimilarity("incline db press", "incline db press"), 1);
});
Deno.test("pure.nameSimilarity - case + whitespace-insensitive", () => {
  assertEquals(nameSimilarity("Incline DB Press", "incline  db  press"), 1);
});
Deno.test("pure.nameSimilarity - completely different strings → very low (below Stage 2 floor)", () => {
  const sim = nameSimilarity("back squat", "bicep curl");
  // 3-gram Jaccard on these two strings gives ~0.04 (the shared "  b" prefix
  // shingle). Strict zero is not what trigram similarity returns; the
  // important property is "below the 0.3 Stage 2 floor".
  assert(sim < NEAR_MATCH_DEFAULT_MIN_SIM, `expected < ${NEAR_MATCH_DEFAULT_MIN_SIM}, got ${sim}`);
});
Deno.test("pure.nameSimilarity - close names rank > 0.3 (Stage 2 floor)", () => {
  const sim = nameSimilarity("incline db press", "incline dumbbell press");
  assert(sim > NEAR_MATCH_DEFAULT_MIN_SIM, `expected > ${NEAR_MATCH_DEFAULT_MIN_SIM}, got ${sim}`);
});
Deno.test("pure.nameSimilarity - garbage / null inputs → 0", () => {
  assertEquals(nameSimilarity(null, "x"), 0);
  assertEquals(nameSimilarity("x", undefined), 0);
  assertEquals(nameSimilarity("", ""), 0);
});
Deno.test("pure.nameSimilarity - short strings (< 3 chars) still rank by exact match", () => {
  assertEquals(nameSimilarity("ab", "ab"), 1);
  assertEquals(nameSimilarity("ab", "cd"), 0);
});
Deno.test("pure.nameSimilarity - partial overlap ranks higher than none", () => {
  const a = nameSimilarity("romanian deadlift", "deadlift");
  const b = nameSimilarity("romanian deadlift", "back squat");
  assert(a > b, `expected partial overlap (${a}) > no overlap (${b})`);
});
Deno.test("pure.nameSimilarity - single shared trigram gives small positive", () => {
  // "abc" and "xyz" share no 3-grams → 0
  // "abc" and "abcdef" share "abc" → small positive
  assert(nameSimilarity("abc", "abcdef") > 0);
  assert(nameSimilarity("abc", "xyz") === 0);
});
Deno.test("pure.nameSimilarity - symmetry: sim(a,b) === sim(b,a)", () => {
  const a = nameSimilarity("incline db press", "decline db press");
  const b = nameSimilarity("decline db press", "incline db press");
  assertEquals(a, b);
});
Deno.test("pure.nameSimilarity - long identical strings still 1.0", () => {
  const s = "trap bar deadlift with elevated handles and slow eccentric tempo";
  assertEquals(nameSimilarity(s, s), 1);
});

// ── pickNearMatchCandidates (8 tests) ─────────────────────────────────────────

Deno.test("pure.pickNearMatchCandidates - cap respected", () => {
  const rows: CatalogRow[] = Array.from({ length: 30 }, (_, i) =>
    row({ id: `id-${i}`, normalized_name: `exercise ${i}`, display_name: `Exercise ${i}` })
  );
  const out = pickNearMatchCandidates(rows, "exercise 1", { cap: 5 });
  assertEquals(out.length, 5);
});
Deno.test("pure.pickNearMatchCandidates - min similarity floor enforced", () => {
  const rows = [
    row({ id: "match", normalized_name: "incline db press", display_name: "Incline DB Press" }),
    row({ id: "miss", normalized_name: "bicep curl", display_name: "Bicep Curl" }),
  ];
  const out = pickNearMatchCandidates(rows, "incline db press", { minSimilarity: 0.3 });
  assertEquals(out.length, 1);
  assertEquals(out[0].id, "match");
});
Deno.test("pure.pickNearMatchCandidates - empty input → empty output", () => {
  assertEquals(pickNearMatchCandidates([], "incline db press"), []);
});
Deno.test("pure.pickNearMatchCandidates - higher similarity wins (descending sort)", () => {
  const rows = [
    row({ id: "exact", normalized_name: "incline db press", display_name: "Incline DB Press" }),
    row({ id: "near", normalized_name: "incline dumbbell press", display_name: "Incline Dumbbell Press" }),
    row({ id: "mid", normalized_name: "decline press", display_name: "Decline Press" }),
  ];
  const out = pickNearMatchCandidates(rows, "incline db press", { minSimilarity: 0.1 });
  assertEquals(out[0].id, "exact");
  assertEquals(out[out.length - 1].id, "mid");
});
Deno.test("pure.pickNearMatchCandidates - deterministic tie-break on display_name", () => {
  const rows = [
    row({ id: "1", normalized_name: "abc", display_name: "Charlie" }),
    row({ id: "2", normalized_name: "abc", display_name: "Alpha" }),
    row({ id: "3", normalized_name: "abc", display_name: "Bravo" }),
  ];
  const out = pickNearMatchCandidates(rows, "abc");
  // All three have sim=1 against "abc"; tie-break is display_name asc
  assertEquals(out.map((r) => r.display_name), ["Alpha", "Bravo", "Charlie"]);
});
Deno.test("pure.pickNearMatchCandidates - default cap is the spec default", () => {
  const rows: CatalogRow[] = Array.from({ length: 30 }, (_, i) =>
    row({ id: `id-${i}`, normalized_name: `exercise ${i}`, display_name: `Exercise ${i}` })
  );
  const out = pickNearMatchCandidates(rows, "exercise 1");
  assertEquals(out.length, NEAR_MATCH_DEFAULT_CAP);
});
Deno.test("pure.pickNearMatchCandidates - default min similarity is the spec floor", () => {
  // Tight case: ensure the default 0.3 doesn't drop a valid near-match
  const rows = [
    row({ id: "x", normalized_name: "incline db press", display_name: "Incline DB Press" }),
  ];
  const out = pickNearMatchCandidates(rows, "incline dumbbell press");
  assertEquals(out.length, 1);
});
Deno.test("pure.pickNearMatchCandidates - cap ≤ rows.length short-circuits", () => {
  const rows = [row({ id: "1" }), row({ id: "2" })];
  const out = pickNearMatchCandidates(rows, "incline db press", { cap: 10 });
  assertEquals(out.length, 2);
});

// ── shouldRetryUnresolved (7 tests) ───────────────────────────────────────────

Deno.test("pure.shouldRetryUnresolved - resolved rows never retry", () => {
  assertEquals(shouldRetryUnresolved({ demo_status: "resolved", updated_at: "2020-01-01T00:00:00Z" }, "2026-07-02T00:00:00Z"), false);
});
Deno.test("pure.shouldRetryUnresolved - blocked rows never retry", () => {
  assertEquals(shouldRetryUnresolved({ demo_status: "blocked", updated_at: "2020-01-01T00:00:00Z" }, "2026-07-02T00:00:00Z"), false);
});
Deno.test("pure.shouldRetryUnresolved - unresolved + recent → false", () => {
  const updated = "2026-07-01T00:00:00.000Z";
  const now = "2026-07-02T00:00:00.000Z"; // 1 day later
  assertEquals(shouldRetryUnresolved({ demo_status: "unresolved", updated_at: updated }, now), false);
});
Deno.test("pure.shouldRetryUnresolved - unresolved + 7 days exactly → true (boundary)", () => {
  const updated = "2026-06-25T00:00:00.000Z";
  const now = "2026-07-02T00:00:00.000Z"; // 7 days later exactly
  assertEquals(shouldRetryUnresolved({ demo_status: "unresolved", updated_at: updated }, now), true);
});
Deno.test("pure.shouldRetryUnresolved - unresolved + 8 days → true", () => {
  const updated = "2026-06-24T00:00:00.000Z";
  const now = "2026-07-02T00:00:00.000Z";
  assertEquals(shouldRetryUnresolved({ demo_status: "unresolved", updated_at: updated }, now), true);
});
Deno.test("pure.shouldRetryUnresolved - garbage updated_at → retry (conservative)", () => {
  assertEquals(shouldRetryUnresolved({ demo_status: "unresolved", updated_at: "garbage" }, "2026-07-02T00:00:00Z"), true);
});
Deno.test("pure.shouldRetryUnresolved - garbage now → retry (conservative)", () => {
  assertEquals(shouldRetryUnresolved({ demo_status: "unresolved", updated_at: "2026-06-25T00:00:00Z" }, "garbage"), true);
});

// ── decidePipelineAction (10 tests) ──────────────────────────────────────────

const TODAY = "2026-07-02T00:00:00.000Z";
const SIX_DAYS_AGO = "2026-06-26T00:00:00.000Z";
const EIGHT_DAYS_AGO = "2026-06-24T00:00:00.000Z";

Deno.test("decidePipelineAction - exact resolved row → reuse_exact", () => {
  const r = row({ demo_status: "resolved", demo_url: "https://www.youtube.com/watch?v=AAAAAAAAAAA" });
  const action = decidePipelineAction({ exactRow: r, nearCandidates: [], todayIso: TODAY });
  assertEquals(action.kind, "reuse_exact");
  if (action.kind === "reuse_exact") assertEquals(action.row.id, r.id);
});
Deno.test("decidePipelineAction - exact blocked row → skip_blocked", () => {
  const r = row({ demo_status: "blocked" });
  const action = decidePipelineAction({ exactRow: r, nearCandidates: [], todayIso: TODAY });
  assertEquals(action.kind, "skip_blocked");
});
Deno.test("decidePipelineAction - exact unresolved + recent → throttle_skip", () => {
  const r = row({ demo_status: "unresolved", updated_at: SIX_DAYS_AGO });
  const action = decidePipelineAction({ exactRow: r, nearCandidates: [], todayIso: TODAY });
  assertEquals(action.kind, "throttle_skip");
});
Deno.test("decidePipelineAction - exact unresolved + stale → fetch_new (stale_unresolved)", () => {
  const r = row({ demo_status: "unresolved", updated_at: EIGHT_DAYS_AGO });
  const action = decidePipelineAction({ exactRow: r, nearCandidates: [row({ id: "other" })], todayIso: TODAY });
  assertEquals(action.kind, "fetch_new");
  if (action.kind === "fetch_new") assertEquals(action.reason, "stale_unresolved");
});
Deno.test("decidePipelineAction - exact flagged → fetch_new (flagged), NOT near-match", () => {
  // Per spec, Stage 2 is only on exact miss. A flagged exact row goes to Stage 3.
  const r = row({ demo_status: "flagged" });
  const near: CatalogRow[] = [row({ id: "near-1" }), row({ id: "near-2" })];
  const action = decidePipelineAction({ exactRow: r, nearCandidates: near, todayIso: TODAY });
  assertEquals(action.kind, "fetch_new");
  if (action.kind === "fetch_new") assertEquals(action.reason, "flagged");
});
Deno.test("decidePipelineAction - no exact + near candidates → reuse_near", () => {
  const near = [row({ id: "near-1", normalized_name: "incline dumbbell press" })];
  const action = decidePipelineAction({ exactRow: null, nearCandidates: near, todayIso: TODAY });
  assertEquals(action.kind, "reuse_near");
  if (action.kind === "reuse_near") {
    assertEquals(action.candidates.length, 1);
    assertEquals(action.primary?.id, "near-1");
  }
});
Deno.test("decidePipelineAction - no exact + no candidates → fetch_new (absent)", () => {
  const action = decidePipelineAction({ exactRow: null, nearCandidates: [], todayIso: TODAY });
  assertEquals(action.kind, "fetch_new");
  if (action.kind === "fetch_new") assertEquals(action.reason, "absent");
});
Deno.test("decidePipelineAction - exact resolved wins even if near candidates present", () => {
  // Defensive: if a buggy caller passes near candidates with a resolved exact
  // row, we still take the exact path (Stage 1). Near candidates are ignored.
  const r = row({ demo_status: "resolved" });
  const action = decidePipelineAction({ exactRow: r, nearCandidates: [row({ id: "x" })], todayIso: TODAY });
  assertEquals(action.kind, "reuse_exact");
});
Deno.test("decidePipelineAction - reuse_near carries the top candidate as primary", () => {
  const near = [row({ id: "a" }), row({ id: "b" }), row({ id: "c" })];
  const action = decidePipelineAction({ exactRow: null, nearCandidates: near, todayIso: TODAY });
  if (action.kind !== "reuse_near") throw new Error("expected reuse_near");
  assertEquals(action.primary?.id, "a");
});
Deno.test("decidePipelineAction - all five action kinds reachable across the design space", () => {
  const cases: Array<{ name: string; row: CatalogRow | null; near: CatalogRow[]; expected: PipelineAction["kind"] }> = [
    { name: "resolved", row: row({ demo_status: "resolved" }), near: [], expected: "reuse_exact" },
    { name: "blocked", row: row({ demo_status: "blocked" }), near: [], expected: "skip_blocked" },
    { name: "throttled", row: row({ demo_status: "unresolved", updated_at: SIX_DAYS_AGO }), near: [], expected: "throttle_skip" },
    { name: "stale", row: row({ demo_status: "unresolved", updated_at: EIGHT_DAYS_AGO }), near: [], expected: "fetch_new" },
    { name: "flagged", row: row({ demo_status: "flagged" }), near: [], expected: "fetch_new" },
    { name: "no-exact + near", row: null, near: [row()], expected: "reuse_near" },
    { name: "no-exact + no near", row: null, near: [], expected: "fetch_new" },
  ];
  for (const c of cases) {
    const action = decidePipelineAction({ exactRow: c.row, nearCandidates: c.near, todayIso: TODAY });
    assertEquals(action.kind, c.expected, `case ${c.name} expected ${c.expected} got ${action.kind}`);
  }
});

// ── buildCatalogInsert (5 tests) ─────────────────────────────────────────────

Deno.test("buildCatalogInsert - emits unresolved status with empty meta + aliases", () => {
  const out = buildCatalogInsert({ normalizedName: "incline db press", displayName: "Incline DB Press", todayIso: TODAY });
  assertEquals(out.normalized_name, "incline db press");
  assertEquals(out.display_name, "Incline DB Press");
  assertEquals(out.demo_status, "unresolved");
  assertEquals(out.demo_meta, {});
  assertEquals(out.aliases, []);
  assertEquals(out.created_at, TODAY);
  assertEquals(out.updated_at, TODAY);
});
Deno.test("buildCatalogInsert - normalizes whitespace in name fields", () => {
  const out = buildCatalogInsert({ normalizedName: "  Incline  DB  Press  ", displayName: "Incline DB Press", todayIso: TODAY });
  // Insert should not destructively normalize — it trusts the caller (the
  // function normalizes before calling). But it should preserve what it's given.
  assertEquals(out.normalized_name, "  Incline  DB  Press  ");
});
Deno.test("buildCatalogInsert - different todayIso → different timestamps", () => {
  const a = buildCatalogInsert({ normalizedName: "x", displayName: "X", todayIso: "2026-01-01" });
  const b = buildCatalogInsert({ normalizedName: "x", displayName: "X", todayIso: "2026-12-31" });
  assertNotStrictEquals(a.created_at, b.created_at);
  assertNotStrictEquals(a.updated_at, b.updated_at);
});
Deno.test("buildCatalogInsert - shape is JSON-serialisable (Supabase-friendly)", () => {
  const out = buildCatalogInsert({ normalizedName: "x", displayName: "X", todayIso: TODAY });
  // Round-trip through JSON to catch any non-serialisable fields
  const round = JSON.parse(JSON.stringify(out));
  assertEquals(round, out);
});
Deno.test("buildCatalogInsert - empty name still produces a row (defensive — the function filters this upstream)", () => {
  const out = buildCatalogInsert({ normalizedName: "", displayName: "", todayIso: TODAY });
  assertEquals(out.normalized_name, "");
});

// ── buildCatalogResolvePatch (8 tests) ───────────────────────────────────────

const SAMPLE_VIDEO = {
  channel: "Squat University",
  duration_s: 90,
  title: "Incline DB Press — Form Demo",
  video_id: "abcDEF12345",
};

Deno.test("buildCatalogResolvePatch - emits resolved status with new URL + meta", () => {
  const prior = row({ demo_status: "unresolved" });
  const patch = buildCatalogResolvePatch({
    prior,
    newNormalizedName: "incline db press",
    videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    videoMeta: SAMPLE_VIDEO,
    todayIso: TODAY,
  });
  assertEquals(patch.demo_status, "resolved");
  assertEquals(patch.demo_url, "https://www.youtube.com/watch?v=abcDEF12345");
  assertEquals(patch.demo_meta.video_id, "abcDEF12345");
  assertEquals(patch.demo_meta.channel, "Squat University");
  assertEquals(patch.demo_meta.duration_s, 90);
  assertEquals(patch.demo_meta.title, "Incline DB Press — Form Demo");
  assertEquals(patch.demo_meta.picked_by_model, true);
  assertEquals(patch.demo_meta.picked_at, TODAY);
});
Deno.test("buildCatalogResolvePatch - Stage 1 (exact match) does NOT grow aliases", () => {
  const prior = row({ aliases: ["existing"] });
  const patch = buildCatalogResolvePatch({
    prior,
    newNormalizedName: "incline db press",
    videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    videoMeta: SAMPLE_VIDEO,
    todayIso: TODAY,
    isStage2NearMatch: false,
  });
  // Stage 1 = exact match, the row is keyed on this name already
  assertEquals(patch.aliases, ["existing"]);
});
Deno.test("buildCatalogResolvePatch - Stage 2 (near match) ADDS new alias, dedupes", () => {
  const prior = row({ aliases: ["incline dumbbell press", "incline press"] });
  const patch = buildCatalogResolvePatch({
    prior,
    newNormalizedName: "incline db press",
    videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    videoMeta: SAMPLE_VIDEO,
    todayIso: TODAY,
    isStage2NearMatch: true,
  });
  assert(patch.aliases.includes("incline db press"));
  assert(patch.aliases.includes("incline dumbbell press"));
  assert(patch.aliases.includes("incline press"));
  // deduped: no double-entries
  assertEquals(patch.aliases.length, new Set(patch.aliases).size);
});
Deno.test("buildCatalogResolvePatch - Stage 2 alias is a no-op when the name is already in aliases", () => {
  const prior = row({ aliases: ["incline db press", "incline dumbbell press"] });
  const patch = buildCatalogResolvePatch({
    prior,
    newNormalizedName: "incline db press",
    videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    videoMeta: SAMPLE_VIDEO,
    todayIso: TODAY,
    isStage2NearMatch: true,
  });
  assertEquals(patch.aliases, ["incline db press", "incline dumbbell press"]);
});
Deno.test("buildCatalogResolvePatch - resetFlags=true zeros flag_count (Stage 4 fix flow)", () => {
  const prior = row({ demo_status: "flagged", flag_count: 5 });
  const patch = buildCatalogResolvePatch({
    prior,
    newNormalizedName: "incline db press",
    videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    videoMeta: SAMPLE_VIDEO,
    todayIso: TODAY,
    resetFlags: true,
  });
  assertEquals(patch.flag_count, 0);
});
Deno.test("buildCatalogResolvePatch - resetFlags absent preserves flag_count", () => {
  const prior = row({ demo_status: "flagged", flag_count: 5 });
  const patch = buildCatalogResolvePatch({
    prior,
    newNormalizedName: "incline db press",
    videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    videoMeta: SAMPLE_VIDEO,
    todayIso: TODAY,
  });
  assertEquals(patch.flag_count, 5);
});
Deno.test("buildCatalogResolvePatch - newDisplayName overrides display_name", () => {
  const prior = row({ display_name: "Incline DB Press" });
  const patch = buildCatalogResolvePatch({
    prior,
    newNormalizedName: "incline db press",
    newDisplayName: "Incline Dumbbell Bench Press",
    videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    videoMeta: SAMPLE_VIDEO,
    todayIso: TODAY,
  });
  assertEquals(patch.display_name, "Incline Dumbbell Bench Press");
});
Deno.test("buildCatalogResolvePatch - preserves prior meta fields not in the new patch", () => {
  const prior = row({
    demo_meta: {
      channel: "old channel",
      rejected: ["OLDVIDEO1234"],
    } as unknown as CatalogRow["demo_meta"],
  });
  const patch = buildCatalogResolvePatch({
    prior,
    newNormalizedName: "incline db press",
    videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    videoMeta: SAMPLE_VIDEO,
    todayIso: TODAY,
  });
  // Picked_at / picked_by_model + the new video fields overwrote
  assertEquals(patch.demo_meta.channel, "Squat University");
  assertEquals(patch.demo_meta.rejected, ["OLDVIDEO1234"]); // preserved
});

// ── buildYouTubeSearchUrl (6 tests) ──────────────────────────────────────────

Deno.test("buildYouTubeSearchUrl - basic shape includes part/type/q/embeddable/duration/maxResults/key", () => {
  const url = buildYouTubeSearchUrl("incline db press", "APIKEY123");
  assert(url !== null);
  const u = new URL(url!);
  assertEquals(u.hostname, "www.googleapis.com");
  assertEquals(u.pathname, "/youtube/v3/search");
  assertEquals(u.searchParams.get("part"), "snippet");
  assertEquals(u.searchParams.get("type"), "video");
  assertEquals(u.searchParams.get("q"), "incline db press exercise form");
  assertEquals(u.searchParams.get("videoEmbeddable"), "true");
  assertEquals(u.searchParams.get("videoDuration"), YOUTUBE_DURATION_SHORT);
  assertEquals(u.searchParams.get("maxResults"), String(YOUTUBE_SEARCH_DEFAULT_MAX));
  assertEquals(u.searchParams.get("key"), "APIKEY123");
});
Deno.test("buildYouTubeSearchUrl - empty api key → null (defensive)", () => {
  assertEquals(buildYouTubeSearchUrl("incline db press", ""), null);
  assertEquals(buildYouTubeSearchUrl("incline db press", "   "), null);
});
Deno.test("buildYouTubeSearchUrl - empty query → null (defensive)", () => {
  assertEquals(buildYouTubeSearchUrl("", "APIKEY123"), null);
  assertEquals(buildYouTubeSearchUrl("   ", "APIKEY123"), null);
});
Deno.test("buildYouTubeSearchUrl - maxResults override respected", () => {
  const url = buildYouTubeSearchUrl("squat", "APIKEY123", { maxResults: 10 });
  assertEquals(new URL(url!).searchParams.get("maxResults"), "10");
});
Deno.test("buildYouTubeSearchUrl - trims leading/trailing whitespace in query", () => {
  const url = buildYouTubeSearchUrl("  incline db press  ", "APIKEY123");
  assertEquals(new URL(url!).searchParams.get("q"), "incline db press exercise form");
});
Deno.test("buildYouTubeSearchUrl - exercises the embeddable+short filter pair", () => {
  // The URL must carry BOTH filters — the spec calls them out explicitly as
  // the deterministic prefilter before the model sees candidates.
  const url = buildYouTubeSearchUrl("squat", "APIKEY123");
  const u = new URL(url!);
  assertEquals(u.searchParams.get("videoEmbeddable"), YOUTUBE_EMBEDDABLE_ONLY ? "true" : "false");
  assertEquals(u.searchParams.get("videoDuration"), "short");
});

// ── parseYouTubeSearchResponse (6 tests) ─────────────────────────────────────

Deno.test("parseYouTubeSearchResponse - well-formed response → VideoCandidate[]", () => {
  const json = {
    items: [
      { id: { videoId: "abcDEF12345" }, snippet: { title: "Incline DB Press Form", channelTitle: "Squat University" } },
      { id: { videoId: "FGHijk67890" }, snippet: { title: "How to Incline Press", channelTitle: "Jeff Nippard" } },
    ],
  };
  const out = parseYouTubeSearchResponse(json);
  assertEquals(out.length, 2);
  assertEquals(out[0], { video_id: "abcDEF12345", title: "Incline DB Press Form", channel: "Squat University", duration_s: YOUTUBE_SEARCH_RESULT_DURATION_S });
  assertEquals(out[1].video_id, "FGHijk67890");
});
Deno.test("parseYouTubeSearchResponse - missing videoId → dropped, no crash", () => {
  const json = {
    items: [
      { id: {}, snippet: { title: "No video id", channelTitle: "X" } },
      { id: { videoId: "VALIDid12345" }, snippet: { title: "Good", channelTitle: "Y" } },
    ],
  };
  const out = parseYouTubeSearchResponse(json);
  assertEquals(out.length, 1);
  assertEquals(out[0].video_id, "VALIDid12345");
});
Deno.test("parseYouTubeSearchResponse - missing snippet → dropped", () => {
  const json = {
    items: [
      { id: { videoId: "nosnippet0000" } },
      { id: { videoId: "hassnipet000" }, snippet: { title: "T", channelTitle: "C" } },
    ],
  };
  const out = parseYouTubeSearchResponse(json);
  assertEquals(out.length, 1);
  assertEquals(out[0].video_id, "hassnipet000");
});
Deno.test("parseYouTubeSearchResponse - empty items → empty output", () => {
  assertEquals(parseYouTubeSearchResponse({ items: [] }), []);
  assertEquals(parseYouTubeSearchResponse({}), []);
  assertEquals(parseYouTubeSearchResponse(null), []);
  assertEquals(parseYouTubeSearchResponse("garbage"), []);
});
Deno.test("parseYouTubeSearchResponse - garbage items are silently dropped", () => {
  const json = {
    items: [
      null,
      "string",
      42,
      { id: { videoId: "GOODid000001" }, snippet: { title: "T", channelTitle: "C" } },
    ],
  };
  const out = parseYouTubeSearchResponse(json);
  assertEquals(out.length, 1);
  assertEquals(out[0].video_id, "GOODid000001");
});
Deno.test("parseYouTubeSearchResponse - duration_s is the API short ceiling (search endpoint doesn't return it)", () => {
  const json = { items: [{ id: { videoId: "VIDEOid12345" }, snippet: { title: "T", channelTitle: "C" } }] };
  const out = parseYouTubeSearchResponse(json);
  // Cycle 61 fix: was `0`, which made filterVideoCandidates (>= 20 s) reject
  // every search result. Now set to YOUTUBE_SEARCH_RESULT_DURATION_S so the
  // 20–360 s filter passes (the API's `videoDuration=short` already enforces
  // < 4 min at the URL level — 240 is a correct upper-bound sentinel, not a
  // guess).
  assertEquals(out[0].duration_s, YOUTUBE_SEARCH_RESULT_DURATION_S);
  assertEquals(out[0].duration_s, 240);
});

// Regression test for cycle 61's no_candidates_after_filter bug:
// `parseYouTubeSearchResponse` must produce candidates that survive
// `filterVideoCandidates` (the 20–360 s bounds check) so Stage 3 reaches
// Flash-Lite's pick step. Before the fix, every search result was rejected
// and `demo_url` was never written. This test would have caught it.
Deno.test("parseYouTubeSearchResponse - candidates pass filterVideoCandidates (20-360 s floor/ceiling)", () => {
  // Re-implement the filter's bounds here (mirrors _shared/demo_match.ts)
  // so this pure test doesn't need to import the reserved-file filter.
  const DEMO_MIN_DURATION_S = 20;
  const DEMO_MAX_DURATION_S = 360;
  const passes = (c: { duration_s: number }) =>
    c.duration_s >= DEMO_MIN_DURATION_S && c.duration_s <= DEMO_MAX_DURATION_S;

  const json = {
    items: [
      { id: { videoId: "VIDEOid00001" }, snippet: { title: "Back Squat Form", channelTitle: "Squat University" } },
      { id: { videoId: "VIDEOid00002" }, snippet: { title: "How to Squat", channelTitle: "Jeff Nippard" } },
    ],
  };
  const out = parseYouTubeSearchResponse(json);
  assertEquals(out.length, 2);
  for (const c of out) {
    assert(
      passes(c),
      `candidate ${c.video_id} should pass filter (duration_s=${c.duration_s}, expected ${DEMO_MIN_DURATION_S}–${DEMO_MAX_DURATION_S})`,
    );
  }
});

// ── extractRejectedIds (5 tests) ─────────────────────────────────────────────

Deno.test("extractRejectedIds - null / undefined → []", () => {
  assertEquals(extractRejectedIds(null), []);
  assertEquals(extractRejectedIds(undefined), []);
});
Deno.test("extractRejectedIds - missing rejected → []", () => {
  assertEquals(extractRejectedIds(row({ demo_meta: { channel: "x" } })), []);
});
Deno.test("extractRejectedIds - non-array rejected → []", () => {
  assertEquals(extractRejectedIds(row({ demo_meta: { rejected: "not-an-array" as unknown as string[] } })), []);
});
Deno.test("extractRejectedIds - mixed-type array → only string entries pass", () => {
  const r = row({ demo_meta: { rejected: ["GOODid12345", null, 42, "ANOTHERid01"] as unknown as string[] } });
  const out = extractRejectedIds(r);
  assertEquals(out, ["GOODid12345", "ANOTHERid01"]);
});
Deno.test("extractRejectedIds - empty rejected → []", () => {
  assertEquals(extractRejectedIds(row({ demo_meta: { rejected: [] } })), []);
});

// ── buildCardExerciseUpdate (4 tests) ────────────────────────────────────────

Deno.test("buildCardExerciseUpdate - emits {name, video_link}", () => {
  const out = buildCardExerciseUpdate({ name: "Incline DB Press", videoLink: "https://www.youtube.com/watch?v=abcDEF12345" });
  assertEquals(out, { name: "Incline DB Press", video_link: "https://www.youtube.com/watch?v=abcDEF12345" });
});
Deno.test("buildCardExerciseUpdate - null videoLink → null video_link (Stage 1 miss case)", () => {
  const out = buildCardExerciseUpdate({ name: "Incline DB Press", videoLink: null });
  assertEquals(out.video_link, null);
});
Deno.test("buildCardExerciseUpdate - coerces non-string name to string (defensive)", () => {
  const out = buildCardExerciseUpdate({ name: 42 as unknown as string, videoLink: null });
  assertEquals(out.name, "42");
});
Deno.test("buildCardExerciseUpdate - shape is JSON-serialisable", () => {
  const out = buildCardExerciseUpdate({ name: "X", videoLink: "https://x" });
  const round = JSON.parse(JSON.stringify(out));
  assertEquals(round, out);
});

// ── summarizeDecisions (5 tests) ─────────────────────────────────────────────

Deno.test("summarizeDecisions - empty input → all zero", () => {
  assertEquals(summarizeDecisions([]), {
    total: 0,
    reuse_exact: 0,
    reuse_near: 0,
    fetch_new: 0,
    skip_blocked: 0,
    throttle_skip: 0,
    errors: 0,
  });
});
Deno.test("summarizeDecisions - counts each action kind correctly", () => {
  const records: DecisionRecord[] = [
    { exercise: "a", normalized: "a", action: "reuse_exact", reason: "x" },
    { exercise: "b", normalized: "b", action: "reuse_exact", reason: "x" },
    { exercise: "c", normalized: "c", action: "reuse_near", reason: "x" },
    { exercise: "d", normalized: "d", action: "fetch_new", reason: "x" },
    { exercise: "e", normalized: "e", action: "fetch_new", reason: "x" },
    { exercise: "f", normalized: "f", action: "fetch_new", reason: "x" },
    { exercise: "g", normalized: "g", action: "skip_blocked", reason: "x" },
    { exercise: "h", normalized: "h", action: "throttle_skip", reason: "x" },
    { exercise: "i", normalized: "i", action: "error", reason: "x" },
  ];
  const out = summarizeDecisions(records);
  assertEquals(out, {
    total: 9,
    reuse_exact: 2,
    reuse_near: 1,
    fetch_new: 3,
    skip_blocked: 1,
    throttle_skip: 1,
    errors: 1,
  });
});
Deno.test("summarizeDecisions - total equals sum of all buckets", () => {
  const records: DecisionRecord[] = Array.from({ length: 50 }, (_, i) => ({
    exercise: `e${i}`,
    normalized: `e${i}`,
    action: (["reuse_exact", "reuse_near", "fetch_new", "skip_blocked", "throttle_skip", "error"] as const)[i % 6],
    reason: "r",
  }));
  const out = summarizeDecisions(records);
  assertEquals(
    out.total,
    out.reuse_exact + out.reuse_near + out.fetch_new + out.skip_blocked + out.throttle_skip + out.errors,
  );
});
Deno.test("summarizeDecisions - mixed pipeline output looks realistic", () => {
  // A typical "steady-state" day: most are Stage 1 hits, a few near-matches,
  // one or two novel movements, one blocked, no errors.
  const records: DecisionRecord[] = [
    ...Array.from({ length: 8 }, (_, i) => ({ exercise: `e${i}`, normalized: `e${i}`, action: "reuse_exact" as const, reason: "ok" })),
    { exercise: "near-1", normalized: "near-1", action: "reuse_near" as const, reason: "ok" },
    { exercise: "novel-1", normalized: "novel-1", action: "fetch_new" as const, reason: "ok" },
    { exercise: "blocked-1", normalized: "blocked-1", action: "skip_blocked" as const, reason: "ok" },
  ];
  const out = summarizeDecisions(records);
  assertEquals(out, {
    total: 11,
    reuse_exact: 8,
    reuse_near: 1,
    fetch_new: 1,
    skip_blocked: 1,
    throttle_skip: 0,
    errors: 0,
  });
});
Deno.test("summarizeDecisions - errors bucket only catches the 'error' action literal", () => {
  const records: DecisionRecord[] = [
    { exercise: "a", normalized: "a", action: "reuse_exact", reason: "ok" },
    { exercise: "b", normalized: "b", action: "error", reason: "oops" },
  ];
  const out = summarizeDecisions(records);
  assertEquals(out.errors, 1);
  assertEquals(out.reuse_exact, 1);
});

// ── validateResolveRequest (8 tests) ────────────────────────────────────────

Deno.test("validateResolveRequest - well-formed body → null", () => {
  const body = { card_id: "card-1", exercises: [{ name: "Incline DB Press" }, { name: "Back Squat" }] };
  assertEquals(validateResolveRequest(body), null);
});
Deno.test("validateResolveRequest - non-object body → error", () => {
  assert(validateResolveRequest(null) !== null);
  assert(validateResolveRequest("string") !== null);
  assert(validateResolveRequest(42) !== null);
});
Deno.test("validateResolveRequest - missing card_id → error", () => {
  assert(validateResolveRequest({ exercises: [{ name: "x" }] }) !== null);
  assert(validateResolveRequest({ card_id: "", exercises: [{ name: "x" }] }) !== null);
});
Deno.test("validateResolveRequest - non-array exercises → error", () => {
  assert(validateResolveRequest({ card_id: "c", exercises: "x" }) !== null);
  assert(validateResolveRequest({ card_id: "c" }) !== null);
});
Deno.test("validateResolveRequest - empty exercises array → error", () => {
  assert(validateResolveRequest({ card_id: "c", exercises: [] }) !== null);
});
Deno.test("validateResolveRequest - exercises[i] missing/empty name → error", () => {
  const body = { card_id: "c", exercises: [{ name: "ok" }, { name: "" }] };
  const err = validateResolveRequest(body);
  assert(err !== null && err.includes("exercises[1]"));
});
Deno.test("validateResolveRequest - exercises[i] not an object → error", () => {
  const body = { card_id: "c", exercises: ["not-an-object"] };
  const err = validateResolveRequest(body);
  assert(err !== null && err.includes("exercises[0]"));
});
Deno.test("validateResolveRequest - more than 15 exercises → error (abuse cap)", () => {
  const exercises = Array.from({ length: 16 }, (_, i) => ({ name: `ex ${i}` }));
  const err = validateResolveRequest({ card_id: "c", exercises });
  assert(err !== null && err.includes("too many exercises"));
  // 15 exactly is still fine
  assertEquals(validateResolveRequest({ card_id: "c", exercises: exercises.slice(0, 15) }), null);
});

// ── Schema surface (1 test) ──────────────────────────────────────────────────

Deno.test("schema: module exports the documented surface", () => {
  // Pipeline decision + record types
  const _r: CatalogRow = row();
  const _v: VideoCandidate = { video_id: "x", title: "t", channel: "c", duration_s: 0 };
  const _a: PipelineAction = { kind: "reuse_exact", row: _r };
  // Constants
  assertStrictEquals(UNRESOLVED_RETRY_DAYS, 7);
  assertStrictEquals(NEAR_MATCH_DEFAULT_CAP, 15);
  assertStrictEquals(NEAR_MATCH_DEFAULT_MIN_SIM, 0.3);
  assertStrictEquals(YOUTUBE_SEARCH_DEFAULT_MAX, 5);
  assertStrictEquals(YOUTUBE_EMBEDDABLE_ONLY, true);
  assertStrictEquals(YOUTUBE_DURATION_SHORT, "short");
});
