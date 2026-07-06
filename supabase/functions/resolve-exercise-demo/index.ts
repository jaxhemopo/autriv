// resolve-exercise-demo — the demo-link pipeline edge function (design doc §6.2).
// Fire-and-forget after `saveCardWithSafety` returns. Input:
//   { card_id: string, exercises: [{ name: string }], dry_run?: boolean }
//
// The card is already saved and rendering before this fires; a noop or error
// here never blocks the athlete. Every failure path returns 200-noop.
//
// Pipeline per exercise (pure helpers in `./pure.ts`, prompts from _shared/demo_match.ts):
//   Stage 1 — exact cache hit: write video_link + bump usage_count
//   Stage 2 — near-match: Flash-Lite picks best fit; write alias + video_link
//   Stage 3 — YouTube search + Flash-Lite pick; upsert catalog row + write video_link
//   skip / throttle — noop, logged in the decision record
//
// How to dry-run (no writes):
//   Query param: ?dry_run=1
//   Env override (deploy-time): DRY_RUN=1 (fallback when no query param)
//
// Who can call: coach-chat server-to-server (service key) or a signed-in
// client whose JWT owns the card (checked against agent_workout_cards).
// DB writes use SUPABASE_SERVICE_ROLE_KEY (service-role access).
//
// NOT deployed in this cycle (T4 build-only, per the brief).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import {
  buildCardExerciseUpdate,
  buildCatalogInsert,
  buildCatalogResolvePatch,
  buildYouTubeSearchUrl,
  decidePipelineAction,
  extractRejectedIds,
  normalizeName,
  parseYouTubeSearchResponse,
  pickNearMatchCandidates,
  summarizeDecisions,
  validateResolveRequest,
  type CardExercisePatch,
  type CatalogRow,
  type DecisionRecord,
  type PipelineAction,
  type VideoCandidate,
} from "./pure.ts";
import {
  buildNearMatchPrompt,
  buildVideoPickPrompt,
  demoUrlFor,
  filterVideoCandidates,
  parseNearMatchResponse,
  parseVideoPickResponse,
  type VideoCandidate as DemoVideoCandidate,
} from "../_shared/demo_match.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const YOUTUBE_API_KEY = Deno.env.get("YOUTUBE_API_KEY") || "";
const RESOLVER_MODEL = "gemini-2.5-flash-lite";

// ── Entrypoint ────────────────────────────────────────────────────────────────

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Missing authorization header" }, 401);
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    // Config error — still return 200-noop per the fire-and-forget contract.
    console.error("[resolve-exercise-demo] missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    return json({ status: "noop", error: "server misconfigured", decisions: [] }, 200);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ status: "noop", error: "invalid JSON body", decisions: [] }, 200);
  }

  const validationError = validateResolveRequest(body);
  if (validationError) {
    // Validation failure — still 200-noop (fire-and-forget).
    console.warn("[resolve-exercise-demo] validation failed:", validationError);
    return json({ status: "noop", error: validationError, decisions: [] }, 200);
  }

  const { card_id, exercises, dry_run: urlDryRun } = body as {
    card_id: string;
    exercises: { name: string }[];
    dry_run?: boolean;
  };

  // ── Auth hardening (2026-07-06, mirrors memory-maintenance) ───────────────
  // Two accepted callers: coach-chat server-to-server with the service key,
  // or a signed-in client whose JWT must own the card. Without this, any
  // non-empty header could burn YouTube/Flash-Lite quota and write video
  // links onto arbitrary users' cards.
  const bearer = authHeader.replace("Bearer ", "").trim();
  if (bearer !== SUPABASE_SERVICE_KEY) {
    const authClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    const { data: { user: caller }, error: callerErr } = await authClient.auth.getUser(bearer);
    if (callerErr || !caller) return json({ error: "Unauthorized" }, 401);
    const { data: cardRow } = await authClient
      .from("agent_workout_cards")
      .select("user_id")
      .eq("id", card_id)
      .maybeSingle();
    if (!cardRow) {
      // Missing card — 200-noop (fire-and-forget contract, same as validation).
      console.warn("[resolve-exercise-demo] card not found for ownership check:", card_id);
      return json({ status: "noop", error: "card not found", decisions: [] }, 200);
    }
    if (cardRow.user_id !== caller.id) {
      console.warn(`[resolve-exercise-demo] card ownership mismatch: jwt=${caller.id} card=${card_id}`);
      return json({ error: "Forbidden: card does not belong to caller" }, 403);
    }
  }

  // DRY_RUN env var is a deploy-time flag (set it to "1" to disable all writes).
  const dryRun = urlDryRun === true || Deno.env.get("DRY_RUN") === "1";
  const todayIso = new Date().toISOString();

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
  const decisions: DecisionRecord[] = [];

  for (const exercise of exercises) {
    // Contract: never 500. A throw on one exercise records an error decision
    // and the loop continues with the rest.
    try {
      const normName = normalizeName(exercise.name);
      if (!normName) {
        decisions.push({ exercise: exercise.name, normalized: normName, action: "error", reason: "empty name after normalisation" });
        continue;
      }

      const decision = await resolveExercise(supabase, {
        cardId: card_id,
        exerciseName: exercise.name,
        normalizedName: normName,
        dryRun,
        todayIso,
        decisions,
      });
      decisions.push(decision);
    } catch (err) {
      console.warn("[resolve-exercise-demo] resolveExercise threw:", (err as Error).message);
      decisions.push({ exercise: exercise.name, normalized: normalizeName(exercise.name), action: "error", reason: "uncaught_exception" });
    }
  }

  const summary = summarizeDecisions(decisions);
  return json({ status: dryRun ? "dry_run" : "ok", summary, decisions }, 200);
});

// ── Per-exercise pipeline ─────────────────────────────────────────────────────

interface ResolveInput {
  cardId: string;
  exerciseName: string;
  normalizedName: string;
  dryRun: boolean;
  todayIso: string;
  decisions: DecisionRecord[];
}

async function resolveExercise(
  supabase: ReturnType<typeof createClient>,
  input: ResolveInput,
): Promise<DecisionRecord> {
  const { cardId, exerciseName, normalizedName, dryRun, todayIso } = input;

  // ── Stage 1: exact lookups (normalized_name + aliases) ──────────────────
  // Two queries in parallel: direct match + alias hit. Dedupe by id after.
  const [exactByName, exactByAlias] = await Promise.all([
    supabase
      .from("exercise_catalog")
      .select("*")
      .eq("normalized_name", normalizedName)
      .maybeSingle(),
    supabase
      .from("exercise_catalog")
      .select("*")
      .ilike("aliases", `"${normalizedName}"`) // containment via ilike; PostgREST array syntax
      .maybeSingle(),
  ]);

  const exactRow: CatalogRow | null =
    (exactByName.data as CatalogRow | null) ||
    (exactByAlias.data as CatalogRow | null) ||
    null;

  // ── Stage 2: near-match candidates (only on exact miss) ─────────────────
  let nearCandidates: CatalogRow[] = [];
  if (!exactRow) {
    nearCandidates = await findNearCandidates(supabase, normalizedName);
  }

  // ── Pipeline decision ───────────────────────────────────────────────────
  const action = decidePipelineAction({
    exactRow,
    nearCandidates,
    todayIso,
  });

  // ── Execute action ───────────────────────────────────────────────────────
  switch (action.kind) {
    case "reuse_exact": {
      const { row } = action;
      if (!dryRun) {
        await bumpCatalogUsage(supabase, row.id);
        await patchCardExercise(supabase, cardId, exerciseName, row.demo_url);
      }
      return {
        exercise: exerciseName,
        normalized: normalizedName,
        action: "reuse_exact",
        reason: "exact cache hit",
        videoUrl: row.demo_url ?? null,
      };
    }

    case "reuse_near": {
      // Stage 2: call Flash-Lite to ask "does any candidate's demo teach the new movement?"
      const { candidates } = action;
      const candidateNames = candidates.map((r) => r.normalized_name);
      const { system, user } = buildNearMatchPrompt(exerciseName, candidateNames);
      const matchName = await callFlashLite(system, user);
      const matchedCandidate = candidates.find(
        (c) => normalizeName(c.normalized_name) === normalizeName(matchName ?? null),
      );

      if (!matchedCandidate) {
        // Model said "none match" — fall through to Stage 3 (fetch new).
        return await executeFetchNew(supabase, { ...input, reason: "near_match_no", priorCandidates: candidates });
      }

      // Model matched this candidate's demo as a valid fit for the new movement.
      const { system: pickSys, user: pickUser } = buildVideoPickPrompt(exerciseName, [
        { video_id: extractVideoId(matchedCandidate.demo_url) ?? "", title: matchedCandidate.demo_meta?.title ?? "", channel: matchedCandidate.demo_meta?.channel ?? "", duration_s: matchedCandidate.demo_meta?.duration_s ?? 0 },
      ]);
      const pickResult = await callFlashLite(pickSys, pickUser);
      const pickIdx = parseVideoPickResponse(pickResult, 1);
      const videoUrl = matchedCandidate.demo_url;
      const patch = buildCatalogResolvePatch({
        prior: matchedCandidate,
        newNormalizedName: normalizedName,
        videoUrl: videoUrl ?? "",
        videoMeta: {
          channel: matchedCandidate.demo_meta?.channel ?? "",
          duration_s: matchedCandidate.demo_meta?.duration_s ?? 0,
          title: matchedCandidate.demo_meta?.title ?? "",
          video_id: extractVideoId(videoUrl) ?? "",
        },
        todayIso,
        isStage2NearMatch: true,
      });

      if (!dryRun) {
        await supabase.from("exercise_catalog").update(patch).eq("id", matchedCandidate.id);
        await patchCardExercise(supabase, cardId, exerciseName, videoUrl);
      }
      return {
        exercise: exerciseName,
        normalized: normalizedName,
        action: "reuse_near",
        reason: `matched: ${matchedCandidate.normalized_name}`,
        videoUrl,
        candidateCount: candidates.length,
      };
    }

    case "fetch_new": {
      return await executeFetchNew(supabase, { ...input, reason: action.reason });
    }

    case "skip_blocked": {
      return {
        exercise: exerciseName,
        normalized: normalizedName,
        action: "skip_blocked",
        reason: `demo_status=blocked on row ${action.row.id}`,
      };
    }

    case "throttle_skip": {
      return {
        exercise: exerciseName,
        normalized: normalizedName,
        action: "throttle_skip",
        reason: `unresolved row updated ${action.row.updated_at} — retry in ${7} days`,
      };
    }
  }
}

// ── Stage 3: fetch new demo from YouTube ─────────────────────────────────────

interface FetchNewInput extends ResolveInput {
  reason: "absent" | "near_match_no" | "flagged" | "stale_unresolved";
  priorCandidates?: CatalogRow[];
}

async function executeFetchNew(
  supabase: ReturnType<typeof createClient>,
  input: FetchNewInput,
): Promise<DecisionRecord> {
  const { cardId, exerciseName, normalizedName, dryRun, todayIso, reason, priorCandidates } = input;

  // Step A: upsert the catalog row (unresolved). On conflict, re-read the
  // now-existing row and use that (another request already wrote it).
  let catalogRow: CatalogRow;
  if (!dryRun) {
    const insert = buildCatalogInsert({ normalizedName, displayName: exerciseName, todayIso });
    const { data: upserted, error: upsertErr } = await supabase
      .from("exercise_catalog")
      .upsert(insert as Record<string, unknown>, { onConflict: "normalized_name" })
      .select()
      .maybeSingle();
    if (upsertErr) {
      console.warn("[resolve-exercise-demo] upsert conflict (concurrent write, using existing):", upsertErr.message);
    }
    // Re-read to get the canonical row (either what we wrote or what won the conflict).
    const { data: reRead } = await supabase
      .from("exercise_catalog")
      .select("*")
      .eq("normalized_name", normalizedName)
      .maybeSingle();
    catalogRow = reRead as CatalogRow;
  } else {
    // Dry-run: fabricate a plausible unresolved row for logging purposes.
    catalogRow = {
      id: "dry-run-id",
      normalized_name: normalizedName,
      display_name: exerciseName,
      aliases: [],
      demo_url: null,
      demo_status: "unresolved",
      demo_meta: {},
      flag_count: 0,
      usage_count: 0,
      updated_at: todayIso,
    };
  }

  // Step B: YouTube Data API search
  if (!YOUTUBE_API_KEY) {
    console.warn("[resolve-exercise-demo] YOUTUBE_API_KEY not configured — skipping fetch");
    return {
      exercise: exerciseName,
      normalized: normalizedName,
      action: "fetch_new",
      reason: `no_api_key (${reason})`,
      rejectedCount: 0,
    };
  }

  const searchUrl = buildYouTubeSearchUrl(exerciseName, YOUTUBE_API_KEY, { maxResults: 5 });
  if (!searchUrl) {
    return {
      exercise: exerciseName,
      normalized: normalizedName,
      action: "fetch_new",
      reason: `youtube_url_build_failed (${reason})`,
      rejectedCount: 0,
    };
  }

  let candidates: VideoCandidate[] = [];
  try {
    const searchRes = await fetch(searchUrl);
    if (!searchRes.ok) {
      console.warn("[resolve-exercise-demo] YouTube search failed:", searchRes.status, await searchRes.text());
    } else {
      const searchJson = await searchRes.json();
      candidates = parseYouTubeSearchResponse(searchJson);
    }
  } catch (err) {
    console.warn("[resolve-exercise-demo] YouTube fetch threw:", (err as Error).message);
  }

  // Step C: extract rejected ids from prior attempts (Stage 4 self-healing path)
  const rejectedIds = extractRejectedIds(catalogRow);
  const filteredCandidates = filterVideoCandidates(
    candidates.map((c) => ({ ...c, video_id: c.video_id })) as DemoVideoCandidate[],
    rejectedIds,
  );

  if (filteredCandidates.length === 0) {
    return {
      exercise: exerciseName,
      normalized: normalizedName,
      action: "fetch_new",
      reason: `no_candidates_after_filter (${reason}; rejected=${rejectedIds.length})`,
      rejectedCount: rejectedIds.length,
    };
  }

  // Step D: Flash-Lite picks the best video
  const { system, user } = buildVideoPickPrompt(exerciseName, filteredCandidates);
  const pickResult = await callFlashLite(system, user);
  const pickIdx = parseVideoPickResponse(pickResult, filteredCandidates.length);

  if (pickIdx === null) {
    // Model said "none" — row stays unresolved; try again in 7 days.
    return {
      exercise: exerciseName,
      normalized: normalizedName,
      action: "fetch_new",
      reason: `model_pick_none (${reason})`,
      candidateCount: filteredCandidates.length,
      rejectedCount: rejectedIds.length,
    };
  }

  const picked = filteredCandidates[pickIdx];
  const videoUrl = demoUrlFor(picked.video_id);
  if (!videoUrl) {
    return {
      exercise: exerciseName,
      normalized: normalizedName,
      action: "fetch_new",
      reason: `invalid_video_id (${reason})`,
      candidateCount: filteredCandidates.length,
      rejectedCount: rejectedIds.length,
    };
  }

  // Step E: update catalog row with resolved demo
  const patch = buildCatalogResolvePatch({
    prior: catalogRow,
    newNormalizedName: normalizedName,
    videoUrl,
    videoMeta: {
      channel: picked.channel,
      duration_s: picked.duration_s,
      title: picked.title,
      video_id: picked.video_id,
    },
    todayIso,
    isStage2NearMatch: false,
    resetFlags: catalogRow.demo_status === "flagged",
  });

  if (!dryRun) {
    await supabase.from("exercise_catalog").update(patch as unknown as Record<string, unknown>).eq("id", catalogRow.id);
    await patchCardExercise(supabase, cardId, exerciseName, videoUrl);
  }

  return {
    exercise: exerciseName,
    normalized: normalizedName,
    action: "fetch_new",
    reason: `resolved (${reason})`,
    videoUrl,
    candidateCount: filteredCandidates.length,
    rejectedCount: rejectedIds.length,
  };
}

// ── DB helpers ────────────────────────────────────────────────────────────────

// Near-match candidate lookup via trigram similarity. Uses a raw RPC call to
// the match_exercise_candidates SQL function (defined in the migrations).
// Returns top 15 candidates with similarity > 0.3, ordered by similarity desc.
async function findNearCandidates(
  supabase: ReturnType<typeof createClient>,
  normalizedName: string,
): Promise<CatalogRow[]> {
  try {
    const { data, error } = await supabase.rpc("match_exercise_candidates", {
      search_name: normalizedName,
      similarity_threshold: 0.3,
      max_results: 15,
    });
    if (error) {
      // If the RPC doesn't exist yet (pre-migration), fall back to an empty list.
      // This is the null-safe design: the function degrades gracefully if the
      // catalog table / RPC isn't there yet.
      if (error.message.includes("does not exist") || error.code === "42883") {
        console.warn("[resolve-exercise-demo] match_exercise_candidates RPC not found — skipping Stage 2");
        return [];
      }
      console.warn("[resolve-exercise-demo] match_exercise_candidates RPC error:", error.message);
      return [];
    }
    return (data as CatalogRow[]) ?? [];
  } catch (err) {
    console.warn("[resolve-exercise-demo] findNearCandidates threw:", (err as Error).message);
    return [];
  }
}

// Bump usage_count on a resolved catalog row after a Stage 1 hit.
async function bumpCatalogUsage(supabase: ReturnType<typeof createClient>, rowId: string): Promise<void> {
  try {
    await supabase
      .from("exercise_catalog")
      .update({ usage_count: supabase.sql`usage_count + 1` } as unknown as Record<string, unknown>)
      .eq("id", rowId);
  } catch (err) {
    console.warn("[resolve-exercise-demo] bumpCatalogUsage failed:", (err as Error).message);
  }
}

// Patch a single exercise entry in the card's exercises jsonb to add video_link.
// The card's exercises is: [{ name, canonical_id, prescription, logged, video_link }]
async function patchCardExercise(
  supabase: ReturnType<typeof createClient>,
  cardId: string,
  exerciseName: string,
  videoUrl: string | null,
): Promise<void> {
  try {
    // Read the current card
    const { data: card, error: cardErr } = await supabase
      .from("agent_workout_cards")
      .select("exercises")
      .eq("id", cardId)
      .maybeSingle();
    if (cardErr || !card) {
      console.warn("[resolve-exercise-demo] patchCardExercise: card not found:", cardId);
      return;
    }

    const exercises: Record<string, unknown>[] = Array.isArray(card.exercises) ? card.exercises : [];
    const patched = exercises.map((e) => {
      if (String(e?.name ?? "") === exerciseName) {
        return { ...e, video_link: videoUrl };
      }
      return e;
    });

    await supabase
      .from("agent_workout_cards")
      .update({ exercises: patched } as unknown as Record<string, unknown>)
      .eq("id", cardId);
  } catch (err) {
    console.warn("[resolve-exercise-demo] patchCardExercise failed:", (err as Error).message);
  }
}

// ── Flash-Lite model call ─────────────────────────────────────────────────────

async function callFlashLite(system: string, user: string): Promise<string | null> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${RESOLVER_MODEL}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 1024,
            responseMimeType: "application/json",
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      },
    );
    if (!res.ok) {
      console.warn("[resolve-exercise-demo] Flash-Lite error:", res.status, await res.text());
      return null;
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === "string" ? text : null;
  } catch (err) {
    console.warn("[resolve-exercise-demo] Flash-Lite fetch threw:", (err as Error).message);
    return null;
  }
}

// ── String helpers ────────────────────────────────────────────────────────────

function extractVideoId(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.hostname === "youtu.be") return u.pathname.slice(1) || null;
    if (u.hostname.includes("youtube.com")) return u.searchParams.get("v");
    return null;
  } catch {
    return null;
  }
}
