// Demo-link pipeline prompt logic (design doc §6.2, Stages 2–3). Strong-model-
// owned: the match bias and pick criteria are deliberate decisions — Titan
// imports and tests this module but does not edit it.
//
// THIS FILE MUST HAVE ZERO EXTERNAL IMPORTS. Network + Supabase live in the
// resolve-exercise-demo function; this is pure prompt/parse logic.

// ── Stage 2: near-match against the catalog ─────────────────────────────────
// Bias: toward MATCH — the opposite of the exercise identity resolver. A
// slightly-off demo video is recoverable (flag flow, Stage 4) and merging
// grows the alias vocabulary; the resolver's wrong-merge risk (corrupted
// weight history) does not exist here. Do not reuse the resolver prompt.

export function buildNearMatchPrompt(
  newName: string,
  candidates: string[],
): { system: string; user: string } {
  const system =
    `You match exercise names to cached form-demo videos. Decide whether a demo video of one of the EXISTING movements would correctly teach an athlete the NEW movement.
MATCH requires the same implement and the same movement pattern. Minor variations are fine for a demo: stance or grip width, tempo, pause, small angle changes, unilateral cueing on a bilateral demo.
NO MATCH if the implement differs (barbell vs dumbbell vs cable vs machine vs bodyweight) or the pattern differs (hinge vs squat, press vs raise, horizontal vs vertical pull).
When it is a close call, MATCH — a near-enough demo helps the athlete now and can be corrected later.`;
  const user =
    `EXISTING movements with cached demos:\n${candidates.map((c) => `- ${c}`).join("\n")}\n\n` +
    `NEW movement: ${newName}\n\n` +
    `Respond with ONLY JSON: {"match": "<existing name exactly as listed>"} or {"match": null}.`;
  return { system, user };
}

// Hallucination guard mirrors the resolver: a returned name not in the
// candidate list → null (fall through to Stage 3 search).
export function parseNearMatchResponse(text: unknown, candidates: string[]): string | null {
  if (typeof text !== "string" || text.trim() === "") return null;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const m = parsed?.match;
    if (typeof m !== "string") return null;
    const norm = m.toLowerCase().replace(/\s+/g, " ").trim();
    const hit = candidates.find((c) => c.toLowerCase().replace(/\s+/g, " ").trim() === norm);
    return hit ?? null;
  } catch {
    return null;
  }
}

// ── Stage 3: pick the best video from search results ────────────────────────

export interface VideoCandidate {
  video_id: string;
  title: string;
  channel: string;
  duration_s: number;
}

// Deterministic prefilter BEFORE the model sees candidates: hard bounds that
// need no judgment. 20s floor kills Shorts-style clips with no teaching; 6min
// ceiling kills essays. Rejected list = Stage 4 blocklist.
export const DEMO_MIN_DURATION_S = 20;
export const DEMO_MAX_DURATION_S = 360;

export function filterVideoCandidates(
  candidates: VideoCandidate[],
  rejectedIds: string[],
): VideoCandidate[] {
  const rejected = new Set(rejectedIds);
  return candidates.filter((c) =>
    c &&
    typeof c.video_id === "string" && c.video_id !== "" && !rejected.has(c.video_id) &&
    typeof c.duration_s === "number" &&
    c.duration_s >= DEMO_MIN_DURATION_S && c.duration_s <= DEMO_MAX_DURATION_S
  );
}

export function buildVideoPickPrompt(
  exerciseName: string,
  candidates: VideoCandidate[],
): { system: string; user: string } {
  const system =
    `You pick the single best form-demonstration video for an exercise, for an athlete who just needs to see how the movement is performed.
PICK the video most likely to be: a short, clear demonstration of exactly this movement, from a reputable strength/physio/coaching channel.
REJECT: vlogs, workout-along videos, compilations, "top N exercises" videos, reaction or commentary content, and videos whose title suggests a different movement or a broad routine.
If none qualify, say none — no video is better than a wrong or confusing one.`;
  const user =
    `Exercise: ${exerciseName}\n\nCandidates:\n` +
    candidates
      .map((c, i) => `${i}: [${c.duration_s}s] ${c.channel} — ${c.title}`)
      .join("\n") +
    `\n\nRespond with ONLY JSON: {"pick": <index>} or {"pick": null}.`;
  return { system, user };
}

// Parse the pick. Guard: non-integer / out-of-range index → null (stay
// unresolved). "No video" is always the safe landing.
export function parseVideoPickResponse(text: unknown, candidateCount: number): number | null {
  if (typeof text !== "string" || text.trim() === "") return null;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const p = parsed?.pick;
    return typeof p === "number" && Number.isInteger(p) && p >= 0 && p < candidateCount ? p : null;
  } catch {
    return null;
  }
}

// Canonical embed-safe URL from a picked candidate. Only youtube.com/watch URLs
// are ever stored (design §6: YouTube only, v1) — the client can trust the shape.
export function demoUrlFor(videoId: string): string | null {
  // YouTube ids are 11 chars of [A-Za-z0-9_-]; reject anything else so a
  // malformed API response can never write an arbitrary URL into the catalog.
  return /^[A-Za-z0-9_-]{11}$/.test(videoId)
    ? `https://www.youtube.com/watch?v=${videoId}`
    : null;
}
