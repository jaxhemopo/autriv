// Pure pipeline logic for the `resolve-exercise-demo` edge function
// (design doc §6.2). This module has ZERO external imports (repo pattern:
// cost.ts, safety.ts, exercise_state.ts) so every helper is exhaustively
// unit-testable under `deno test --no-config`.
//
// The strong-model-owned prompt/parse logic lives in `_shared/demo_match.ts`;
// Titan imports (not re-implements) the prompt builders + parsers. The pure
// helpers here cover the *routing* + *shape* decisions the function needs to
// make per exercise, in order:
//   1. Stage 1 exact cache hit / miss classification
//   2. Stage 2 near-match candidate selection (trigram-style similarity)
//   3. Stage 3 fetch-row builder, YouTube URL builder, response normaliser,
//      catalog resolve-patch builder
//   4. 7-day throttle gate on unresolved rows
//   5. Dry-run decision-record aggregation
//
// What is NOT in this file (per the brief):
//   - Any network I/O (no fetch, no Supabase)
//   - Any prompt building / parsing (use _shared/demo_match.ts)
//   - Any Deno.env reads (the entrypoint reads the env and passes values in)
//
// The entrypoint (index.ts) wires these helpers to the Supabase client and
// the Flash-Lite / YouTube APIs.

export const UNRESOLVED_RETRY_DAYS = 7;          // design §6.2 Stage 3 throttle
export const RESOLVE_MAX_EXERCISES = 15;         // abuse cap — no real card has more
export const NEAR_MATCH_DEFAULT_CAP = 15;        // design §6.2 Stage 2 top-N
export const NEAR_MATCH_DEFAULT_MIN_SIM = 0.3;   // design §6.2 Stage 2 trigram floor
export const YOUTUBE_SEARCH_DEFAULT_MAX = 5;     // design §6.2 Stage 3 top results
export const YOUTUBE_EMBEDDABLE_ONLY = true;
export const YOUTUBE_DURATION_SHORT = "short";   // < 4 min per YouTube API spec
// YouTube's search endpoint doesn't return `duration_s` (only the videos
// endpoint does). We set the candidate's duration_s to the API's `short`
// ceiling (4 min = 240 s) so demo_match's filterVideoCandidates (20–360 s
// bounds) accepts it — every search result is already API-bound to < 240 s,
// so 240 is a correct upper-bound sentinel, not a guess. See cycle 61
// (agent-changelog) for the no_candidates_after_filter bug this fixes.
export const YOUTUBE_SEARCH_RESULT_DURATION_S = 240;

// Catalog row shape we care about for the pipeline. The function does the real
// Supabase query; the pure helper tests the decision against this shape.
export interface CatalogRow {
  id: string;
  normalized_name: string;
  display_name: string;
  aliases: string[];
  demo_url: string | null;
  demo_status: "unresolved" | "resolved" | "flagged" | "blocked";
  demo_meta: { channel?: string; duration_s?: number; title?: string; video_id?: string; rejected?: string[]; picked_at?: string; picked_by_model?: boolean };
  flag_count: number;
  usage_count: number;
  updated_at: string;
}

// Exercise name from the card's exercises jsonb. We only need `name` to drive
// the pipeline; the rest of the row is preserved through the patch.
export interface CardExerciseLite { name: string; }

// Pipeline stage decision (returned by `decidePipelineAction`). The entrypoint
// pattern-matches on `kind` to wire the right I/O path. All five branches are
// pure: a given (row, candidates, today) tuple yields the same action.
export type PipelineAction =
  | { kind: "reuse_exact"; row: CatalogRow }                                          // Stage 1 hit
  | { kind: "reuse_near"; candidates: CatalogRow[]; primary: CatalogRow | null }     // Stage 2
  | { kind: "fetch_new"; reason: "absent" | "flagged" | "stale_unresolved" }         // Stage 3
  | { kind: "skip_blocked"; row: CatalogRow }                                         // status=blocked
  | { kind: "throttle_skip"; row: CatalogRow };                                       // unresolved + recent

// ── Name normalisation (local copy — keeps this module zero-import) ───────────
// Same shape as coach.ts `normalizeName` + memory.ts usage. Deliberately
// matches the SQL `pg_trgm` tokenisation direction: lowercase, single-spaced.
// Non-string inputs (numbers, null, undefined, booleans, objects) collapse to
// the empty string — they're never valid exercise names, and the rest of the
// pipeline treats "" as a fatal signal that short-circuits to noop.
export function normalizeName(s: unknown): string {
  if (typeof s !== "string") return "";
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

// ── Trigram-style similarity (Jaccard on 3-gram shingles) ─────────────────────
// Pure JS approximation of Postgres `pg_trgm.similarity()`. NOT byte-for-byte
// equivalent but ranks approximately the same for short exercise names — and
// crucially is testable offline without a database. The function uses the
// real `pg_trgm` index at the DB layer; this helper exists for (a) the
// post-DB rank/cap stage and (b) offline candidate ranking in tests.
export function nameSimilarity(a: unknown, b: unknown): number {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const aGrams = trigramsOf(na);
  const bGrams = trigramsOf(nb);
  if (aGrams.length === 0 || bGrams.length === 0) return 0;
  const aSet = new Set(aGrams);
  const bSet = new Set(bGrams);
  let intersect = 0;
  for (const t of aSet) if (bSet.has(t)) intersect++;
  const union = aSet.size + bSet.size - intersect;
  return union === 0 ? 0 : intersect / union;
}

// 3-gram shingle set. Edge-padded with spaces so "abc" → ["  a", " ab", "abc",
// "bc "] (matches Postgres' pg_trgm default `pad` behaviour). Short strings
// (< 3 chars) collapse to a single shingle so a 2-char input still ranks > 0
// only against a matching 2-char input.
function trigramsOf(s: string): string[] {
  if (s.length < 1) return [];
  if (s.length < 3) return [s];
  const padded = `  ${s}  `;
  const out: string[] = [];
  for (let i = 0; i + 3 <= padded.length; i++) out.push(padded.slice(i, i + 3));
  return out;
}

// ── Stage 2 candidate ranking (post-DB trigram prefilter) ────────────────────
// Caller already trigram-prefiltered via Postgres (similarity > 0.3) and has
// the top ~15 rows; this helper sorts + caps for the model prompt. Pure: no
// fetch, no env.
export function pickNearMatchCandidates(
  rows: CatalogRow[],
  newName: string,
  opts?: { cap?: number; minSimilarity?: number },
): CatalogRow[] {
  const cap = opts?.cap ?? NEAR_MATCH_DEFAULT_CAP;
  const minSim = opts?.minSimilarity ?? NEAR_MATCH_DEFAULT_MIN_SIM;
  return rows
    .map((r) => ({ row: r, sim: nameSimilarity(r.normalized_name, newName) }))
    .filter((x) => x.sim >= minSim)
    .sort((a, b) => b.sim - a.sim || (a.row.display_name < b.row.display_name ? -1 : a.row.display_name > b.row.display_name ? 1 : 0))
    .slice(0, cap)
    .map((x) => x.row);
}

// ── 7-day throttle for unresolved rows (Stage 3 retry) ────────────────────────
// Returns true when an unresolved row is old enough to retry the YouTube
// fetch. Garbage / missing `updated_at` is treated as "retry now" (the
// conservative direction — don't silently keep an unresolved row forever
// because the timestamp is broken).
export function shouldRetryUnresolved(row: { demo_status: string; updated_at: string }, now: string): boolean {
  if (row.demo_status !== "unresolved") return false;
  const last = Date.parse(row.updated_at);
  const n = Date.parse(now);
  if (Number.isNaN(last) || Number.isNaN(n)) return true;
  const ageDays = (n - last) / 86400000;
  return ageDays >= UNRESOLVED_RETRY_DAYS;
}

// ── The pipeline decision router ──────────────────────────────────────────────
// Pure: given (exact row, near candidates, today) returns the action. The
// routing matches design §6.2 — Stage 2 is ONLY consulted on exact miss
// (the brief is explicit: "near-match (one Flash-Lite call, only on exact
// miss)"). A flagged or stale-unresolved exact row goes straight to Stage 3
// (re-fetch with the rejected list), not to Stage 2.
export function decidePipelineAction(input: {
  exactRow: CatalogRow | null;
  nearCandidates: CatalogRow[];
  todayIso: string;
}): PipelineAction {
  const { exactRow, nearCandidates, todayIso } = input;
  if (exactRow) {
    const r = exactRow;
    if (r.demo_status === "resolved") return { kind: "reuse_exact", row: r };
    if (r.demo_status === "blocked") return { kind: "skip_blocked", row: r };
    if (r.demo_status === "unresolved") {
      if (!shouldRetryUnresolved(r, todayIso)) return { kind: "throttle_skip", row: r };
      return { kind: "fetch_new", reason: "stale_unresolved" };
    }
    // flagged → re-fetch (Stage 3) with rejected list
    return { kind: "fetch_new", reason: "flagged" };
  }
  if (nearCandidates.length > 0) {
    return { kind: "reuse_near", candidates: nearCandidates, primary: nearCandidates[0] };
  }
  return { kind: "fetch_new", reason: "absent" };
}

// ── Catalog row builders (Stage 1 / 2 / 3 writes) ─────────────────────────────
// First-write row for a never-seen movement (Stage 3 entry step). The
// `normalized_name` unique constraint provides the poor-man's lock — a
// concurrent request for the same movement will see a conflict and back off
// (the entrypoint handles the 409 by re-reading the now-existing row).
export function buildCatalogInsert(input: {
  normalizedName: string;
  displayName: string;
  todayIso: string;
}): {
  normalized_name: string;
  display_name: string;
  demo_status: "unresolved";
  demo_meta: Record<string, never>;
  aliases: string[];
  created_at: string;
  updated_at: string;
} {
  return {
    normalized_name: input.normalizedName,
    display_name: input.displayName,
    demo_status: "unresolved",
    demo_meta: {},
    aliases: [],
    created_at: input.todayIso,
    updated_at: input.todayIso,
  };
}

// Stage 1 / 2 resolve patch — composed from the prior row + the picked video
// metadata. `aliases` gains the new normalized name on Stage 2 matches (not
// Stage 1, since the exact match already keys on it). `flag_count` resets on
// a successful re-resolve so a fixed video doesn't stay flagged forever.
export interface CatalogResolvePatch {
  demo_url: string;
  demo_status: "resolved";
  demo_meta: Record<string, unknown>;
  aliases: string[];
  display_name: string;
  flag_count: number;
  updated_at: string;
}
export function buildCatalogResolvePatch(input: {
  prior: CatalogRow;
  newNormalizedName: string;
  newDisplayName?: string;
  videoUrl: string;
  videoMeta: { channel: string; duration_s: number; title: string; video_id: string };
  resetFlags?: boolean;          // true after successful re-resolve (Stage 4)
  todayIso: string;
  isStage2NearMatch?: boolean;   // alias growth only happens on Stage 2
}): CatalogResolvePatch {
  const priorMeta = input.prior.demo_meta ?? {};
  const aliases = input.isStage2NearMatch
    ? dedupeAppend(input.prior.aliases, [input.newNormalizedName])
    : dedupeAppend(input.prior.aliases, []);
  return {
    demo_url: input.videoUrl,
    demo_status: "resolved",
    demo_meta: {
      ...priorMeta,
      channel: input.videoMeta.channel,
      duration_s: input.videoMeta.duration_s,
      title: input.videoMeta.title,
      video_id: input.videoMeta.video_id,
      picked_by_model: true,
      picked_at: input.todayIso,
    },
    aliases,
    display_name: input.newDisplayName ?? input.prior.display_name,
    flag_count: input.resetFlags ? 0 : input.prior.flag_count,
    updated_at: input.todayIso,
  };
}

function dedupeAppend(existing: string[], additions: string[]): string[] {
  if (additions.length === 0) return existing.slice();
  const set = new Set(existing.filter((a) => typeof a === "string" && a.length > 0));
  for (const a of additions) if (typeof a === "string" && a.length > 0) set.add(a);
  return Array.from(set);
}

// ── YouTube URL + response helpers (Stage 3 fetch) ────────────────────────────
// Build the YouTube Data API v3 search URL. Pure: api key passed in. The
// `videoEmbeddable=true` + `videoDuration=short` filters mirror the spec's
// prefilter; the model still picks the winner from whatever remains.
export function buildYouTubeSearchUrl(query: string, apiKey: string, opts?: { maxResults?: number }): string | null {
  if (typeof apiKey !== "string" || apiKey.trim() === "") return null;
  const q = String(query ?? "").trim();
  if (q === "") return null;
  const u = new URL("https://www.googleapis.com/youtube/v3/search");
  u.searchParams.set("part", "snippet");
  u.searchParams.set("type", "video");
  u.searchParams.set("q", q + " exercise form");
  u.searchParams.set("videoEmbeddable", "true");
  u.searchParams.set("videoDuration", YOUTUBE_DURATION_SHORT);
  u.searchParams.set("maxResults", String(opts?.maxResults ?? YOUTUBE_SEARCH_DEFAULT_MAX));
  u.searchParams.set("key", apiKey);
  return u.toString();
}

// Normalise a YouTube Data API search response into VideoCandidate[]. Pure:
// the response shape is fixed by the API spec, we just project + length-safe.
// YouTube's search endpoint doesn't return `duration_s` (only the videos
// endpoint does). We set it to YOUTUBE_SEARCH_RESULT_DURATION_S (the API's
// `short` ceiling — every result is already < 4 min) so the downstream
// filterVideoCandidates (20–360 s) check passes. Without this sentinel, every
// search result was rejected and the demo_url never resolved.
export interface VideoCandidate {
  video_id: string;
  title: string;
  channel: string;
  duration_s: number;
}
export function parseYouTubeSearchResponse(json: unknown): VideoCandidate[] {
  if (!json || typeof json !== "object") return [];
  const items = (json as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  const out: VideoCandidate[] = [];
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const obj = it as Record<string, unknown>;
    const id = obj.id;
    if (!id || typeof id !== "object") continue;
    const idObj = id as Record<string, unknown>;
    const videoId = idObj.videoId;
    if (typeof videoId !== "string" || videoId === "") continue;
    const snippet = obj.snippet;
    if (!snippet || typeof snippet !== "object") continue;
    const snippetObj = snippet as Record<string, unknown>;
    const title = typeof snippetObj.title === "string" ? snippetObj.title : "";
    const channel = typeof snippetObj.channelTitle === "string" ? snippetObj.channelTitle : "";
    out.push({ video_id: videoId, title, channel, duration_s: YOUTUBE_SEARCH_RESULT_DURATION_S });
  }
  return out;
}

// Extract the rejected video-id list from a prior row's `demo_meta.rejected[]`.
// Used by the entrypoint to feed `filterVideoCandidates` (in demo_match.ts) on
// the Stage 3 re-resolve path (Stage 4 self-healing). Pure.
export function extractRejectedIds(row: CatalogRow | null | undefined): string[] {
  if (!row || typeof row !== "object") return [];
  const meta = row.demo_meta;
  if (!meta || typeof meta !== "object") return [];
  const r = (meta as { rejected?: unknown }).rejected;
  if (!Array.isArray(r)) return [];
  return r.filter((x): x is string => typeof x === "string" && x.length > 0);
}

// ── Card-side per-exercise update (Stage 1 write-back) ────────────────────────
// Pure shape: when Stage 1 hits, we update the card's `exercises[i].video_link`
// (a UI-only field, stripped from packets). The function does the actual
// jsonb merge against the card row.
export interface CardExercisePatch {
  name: string;
  video_link: string | null;
}
export function buildCardExerciseUpdate(input: { name: string; videoLink: string | null }): CardExercisePatch {
  return { name: String(input.name ?? ""), video_link: input.videoLink ?? null };
}

// ── Dry-run decision record aggregation ──────────────────────────────────────
// The `--dry-run` mode (query param or env var) returns a list of per-exercise
// decisions + a summary count, and makes no writes. The entrypoint builds a
// `DecisionRecord` per exercise; this helper summarises them.
export interface DecisionRecord {
  exercise: string;
  normalized: string;
  action: PipelineAction["kind"] | "error";
  reason: string;
  videoUrl?: string | null;
  candidateCount?: number;
  rejectedCount?: number;
  detail?: string;
}

export interface DecisionSummary {
  total: number;
  reuse_exact: number;
  reuse_near: number;
  fetch_new: number;
  skip_blocked: number;
  throttle_skip: number;
  errors: number;
}

export function summarizeDecisions(records: DecisionRecord[]): DecisionSummary {
  const out: DecisionSummary = {
    total: records.length,
    reuse_exact: 0,
    reuse_near: 0,
    fetch_new: 0,
    skip_blocked: 0,
    throttle_skip: 0,
    errors: 0,
  };
  for (const r of records) {
    if (r.action === "reuse_exact") out.reuse_exact++;
    else if (r.action === "reuse_near") out.reuse_near++;
    else if (r.action === "fetch_new") out.fetch_new++;
    else if (r.action === "skip_blocked") out.skip_blocked++;
    else if (r.action === "throttle_skip") out.throttle_skip++;
    else out.errors++;
  }
  return out;
}

// ── Sanity: input shape for the entrypoint ────────────────────────────────────
// We don't validate the request body here (the entrypoint does that with
// specific 4xx/5xx semantics) — but we export the expected shape so tests
// can construct realistic requests and the entrypoint can document its API.
export interface ResolveRequest {
  card_id: string;
  exercises: { name: string }[];
  dry_run?: boolean;
}

// Lightweight validator that returns an error string (or null) for the most
// common shape issues. Used by the entrypoint to short-circuit obvious bugs
// without throwing — the function still returns 200-noop on validation
// failure (fire-and-forget contract).
export function validateResolveRequest(body: unknown): string | null {
  if (!body || typeof body !== "object") return "request body must be an object";
  const b = body as Record<string, unknown>;
  if (typeof b.card_id !== "string" || b.card_id === "") return "card_id must be a non-empty string";
  if (!Array.isArray(b.exercises)) return "exercises must be an array";
  if (b.exercises.length === 0) return "exercises must contain at least one item";
  if (b.exercises.length > RESOLVE_MAX_EXERCISES) return "too many exercises";
  for (let i = 0; i < b.exercises.length; i++) {
    const e = (b.exercises as unknown[])[i];
    if (!e || typeof e !== "object") return `exercises[${i}] must be an object`;
    if (typeof (e as Record<string, unknown>).name !== "string" || (e as Record<string, unknown>).name === "") {
      return `exercises[${i}].name must be a non-empty string`;
    }
  }
  return null;
}
