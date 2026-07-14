// memory-maintenance — the episode rollover edge function (Phase 2 brief T12).
// Spec: titan-brief-memory-map.md §T12.
//
// Fire-and-forget invoke: input { user_id: string, date?: string }.
// Runs the T5 episode writer's lazy week/month rollover checks (upsertWeekEpisode
// + upsertMonthEpisode from _shared/episodes.ts).
//
// Also the host for daily plan continuity (D3, docs/plan-alive-system.md §1):
//   - "retire":     server-side stale-card retire (planned + card_date < today
//                   → skipped; belt+braces mirror of services/AgentCardHygiene.js)
//   - "today_card": if today is a training day per the DERIVED split position,
//                   generate a card for each of today's modalities that lacks a
//                   non-skipped card of that type — one gemini-2.5-flash call
//                   per missing modality through saveCardWithSafety. A COMPOUND
//                   slot ("upper + conditioning") names up to two modalities;
//                   each gets its own SEPARATE card (never blended), so a
//                   compound day costs up to 2 flash calls. Rest days and
//                   existing cards no-op. Lazy, not cron: fires only for
//                   active users (TrainingScreen invokes on load).
//
// This is the non-reserved host for episode writing — coach-chat wiring later
// adds ONE fire-and-forget invoke. T-FINAL wires it in.
//
// Every failure path returns 200-noop: the card is already saved, a noop here
// never blocks the athlete. Never throw.
//
// Dry-run mode (no writes):
//   Query param: ?dry_run=1
//   Body override: { ..., dry_run: true }
//
// Who can call: server-to-server only. The Authorization header is validated
// (any non-empty value accepted; the caller is coach-chat which already auth'd).
// DB writes use SUPABASE_SERVICE_ROLE_KEY (service-role access).
//
// NOT deployed in this cycle (T12 build-only, per the brief).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { upsertWeekEpisode, upsertMonthEpisode } from "../_shared/episodes.ts";
import { foldLoggedIntoState, type ExerciseState } from "../_shared/exercise_state.ts";
import {
  buildConsolidatePrompt,
  CONSOLIDATE_MIN_ACTIVE_ROWS,
  parseConsolidateResponse,
  type LedgerRowForReview,
} from "../_shared/ledger_consolidate.ts";
import { callMemoryModel } from "../_shared/memory_write.ts";
import { deriveCurrentWeek, derivePhaseFor } from "../_shared/plan_clock.ts";
import {
  checkViolations,
  computeSafetyHints,
  levelIntToText,
  loadSevereRestrictions,
  readUserProfile,
  saveCardWithSafety,
} from "../_shared/coach.ts";
import {
  getUrlDryRun,
  resolveDate,
  resolveDryRun,
  splitSlotModalities,
  validateInvokeBody,
} from "./pure.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

// ── Entrypoint ────────────────────────────────────────────────────────────────

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Missing authorization header" }, 401);

  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    // Config error — still return 200-noop per the fire-and-forget contract.
    console.error("[memory-maintenance] missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    return json({ status: "noop", error: "server misconfigured", week: null, month: null }, 200);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ status: "noop", error: "invalid JSON body", week: null, month: null }, 200);
  }

  const validationError = validateInvokeBody(body);
  if (validationError) {
    // Validation failure — still 200-noop (fire-and-forget).
    console.warn("[memory-maintenance] validation failed:", validationError);
    return json({ status: "noop", error: validationError, week: null, month: null }, 200);
  }

  const b = body as { user_id: string; date?: string; dry_run?: boolean };

  // ── Auth hardening (2026-07-05, mirrors onboarding-intake) ────────────────
  // Two accepted callers: coach-chat server-to-server with the service key,
  // or a signed-in client whose JWT must match body.user_id. Without this,
  // any non-empty header could trigger maintenance for arbitrary user_ids
  // (compute abuse; derived writes stay own-data so no leak — still wrong).
  const bearer = authHeader.replace("Bearer ", "").trim();
  if (bearer !== SUPABASE_SERVICE_KEY) {
    const authClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    const { data: { user: caller }, error: callerErr } = await authClient.auth.getUser(bearer);
    if (callerErr || !caller) return json({ error: "Unauthorized" }, 401);
    if (caller.id !== b.user_id) {
      console.warn(`[memory-maintenance] user_id mismatch: jwt=${caller.id} body=${b.user_id}`);
      return json({ error: "Forbidden: user_id does not match caller" }, 403);
    }
  }

  // ── Resolve date ────────────────────────────────────────────────────────────
  // If date is absent or invalid, default to today. Using the passed date
  // preserves the context of what triggered the invoke (the card completion date).
  const date = resolveDate(b.date) ?? todayIso();

  // ── Resolve dry_run ─────────────────────────────────────────────────────────
  const urlDry = getUrlDryRun(req.url);
  const dryRun = resolveDryRun(b.dry_run, urlDry);

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

  // ── Call T5 episode writer ───────────────────────────────────────────────────
  // Both calls are independent and run concurrently. Each is already fire-and-
  // forget internally (returns { written, reason }); we wrap each in try/catch
  // so an uncaught exception never surfaces as a 5xx to the caller.
  const [weekResult, monthResult, foldResult, retireResult] = await Promise.all([
    callSafe("week", () =>
      upsertWeekEpisode({ supabase, userId: b.user_id, today: date, anchor: null }),
    ),
    callSafe("month", () =>
      upsertMonthEpisode({ supabase, userId: b.user_id, today: date }),
    ),
    callSafe("fold", () => foldRecentLoggedCards(supabase, b.user_id, date, dryRun)),
    // Retire runs in the first batch so ensureTodayCard's "exists" check below
    // never counts a stale planned card from a previous day (different date, so
    // strictly belt+braces — the check is date-scoped anyway).
    callSafe("retire", () => retireStalePlannedCards(supabase, b.user_id, date, dryRun)),
  ]);
  const [consolidateResult, todayCardResult] = await Promise.all([
    callSafe("consolidate", () =>
      consolidateLedger(supabase, b.user_id, date, dryRun),
    ),
    callSafe("today_card", () => ensureTodayCard(supabase, b.user_id, date, dryRun)),
  ]);

  return json(
    {
      status: dryRun ? "dry_run" : "ok",
      date,
      week: weekResult,
      month: monthResult,
      fold: foldResult,
      consolidate: consolidateResult,
      retire: retireResult,
      today_card: todayCardResult,
    },
    200,
  );
});

// ── Ledger consolidation (2026-07-05) ────────────────────────────────────────
// Near-duplicate + stale-transient cleanup for biomechanics_ledger. Runs only
// when the athlete's non-severe active rows exceed the threshold (cheap gate,
// no model call otherwise). SEVERE rows are never shown to the model and never
// auto-resolved — deterministic safety floor lives in parseConsolidateResponse.
// deno-lint-ignore no-explicit-any
async function consolidateLedger(supabase: any, userId: string, date: string, dryRun: boolean) {
  const { data: rows, error } = await supabase
    .from("biomechanics_ledger")
    .select("id, body_part, severity, restriction_type, description, created_at")
    .eq("user_id", userId)
    .eq("status", "active")
    .neq("severity", "severe");
  if (error) return { resolved: 0, reason: error.message };
  if ((rows?.length ?? 0) < CONSOLIDATE_MIN_ACTIVE_ROWS) {
    return { resolved: 0, reason: "under_threshold" };
  }

  const todayMs = Date.parse(`${date}T00:00:00Z`);
  const review: LedgerRowForReview[] = (rows as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    body_part: String(r.body_part ?? ""),
    severity: String(r.severity ?? "active"),
    restriction_type: (r.restriction_type as string) ?? null,
    description: String(r.description ?? ""),
    age_days: Math.max(0, Math.floor((todayMs - Date.parse(String(r.created_at))) / 86400000)),
  }));

  const { system, user } = buildConsolidatePrompt(review);
  const raw = await callMemoryModel(system, user);
  if (raw === null) return { resolved: 0, reason: "model_call_failed" };

  const toResolve = parseConsolidateResponse(raw, review);
  if (toResolve.length === 0) return { resolved: 0, reason: "nothing_qualified" };

  if (!dryRun) {
    const { error: updErr } = await supabase
      .from("biomechanics_ledger")
      .update({ status: "resolved" })
      .eq("user_id", userId)
      .in("id", toResolve);
    if (updErr) return { resolved: 0, reason: updErr.message };
  }
  return { resolved: toResolve.length };
}

// ── Exercise-state fold (M2 wiring — added 2026-07-05) ──────────────────────
// foldLoggedIntoState (T1) was built and tested but never CALLED — logged
// weights reached the card jsonb and stopped there; agent_exercise_state
// stayed empty and the coach kept re-deriving progress from raw cards. This
// pass folds the last 3 days of cards (any status — athletes log as they go
// without hitting "done") into per-exercise derived state. Safe to run every
// turn: the fold is same-day idempotent by design (branch 2 of the helper).
// deno-lint-ignore no-explicit-any
async function foldRecentLoggedCards(supabase: any, userId: string, date: string, dryRun: boolean) {
  const sinceMs = Date.parse(`${date}T00:00:00Z`) - 2 * 86400000;
  if (Number.isNaN(sinceMs)) return { folded: 0, reason: "bad date" };
  const since = new Date(sinceMs).toISOString().slice(0, 10);

  const { data: cards, error } = await supabase
    .from("agent_workout_cards")
    .select("card_date, exercises")
    .eq("user_id", userId)
    .gte("card_date", since)
    .lte("card_date", date);
  if (error) return { folded: 0, reason: error.message };

  let folded = 0;
  for (const c of cards ?? []) {
    if (!Array.isArray(c.exercises)) continue;
    for (const e of c.exercises as Record<string, unknown>[]) {
      const logged = e?.logged;
      const cid = typeof e?.canonical_id === "string" ? e.canonical_id : null;
      if (logged == null || logged === "" || !cid) continue;

      const { data: prevRow } = await supabase
        .from("agent_exercise_state")
        .select("last_logged, prev_logged, best_logged, sessions_count, last_seen_date, display_name")
        .eq("user_id", userId)
        .eq("canonical_id", cid)
        .maybeSingle();

      const next = foldLoggedIntoState(
        (prevRow ?? null) as ExerciseState | null,
        logged,
        String(e?.name ?? ""),
        String(c.card_date),
      );
      if (!dryRun) {
        await supabase.from("agent_exercise_state").upsert({
          user_id: userId,
          canonical_id: cid,
          ...next,
          updated_at: new Date().toISOString(),
        }, { onConflict: "user_id,canonical_id" });
      }
      folded += 1;
    }
  }
  return { folded };
}

// ── Server-side stale-card retire (D3 belt+braces) ───────────────────────────
// Mirrors services/AgentCardHygiene.js exactly: any card still 'planned' with a
// card_date before today is quietly retired to 'skipped'. The client runs the
// same pass on TrainingScreen load; this server pass covers chat-only users who
// never open that screen, so "planned" always means today-or-future.
// deno-lint-ignore no-explicit-any
async function retireStalePlannedCards(supabase: any, userId: string, date: string, dryRun: boolean) {
  if (dryRun) return { retired: 0, reason: "dry_run" };
  const { data, error } = await supabase
    .from("agent_workout_cards")
    .update({ status: "skipped", updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("status", "planned")
    .lt("card_date", date)
    .select("id");
  if (error) return { retired: 0, reason: error.message };
  return { retired: Array.isArray(data) ? data.length : 0 };
}

// ── Daily card continuity (D3, docs/plan-alive-system.md §1) ─────────────────
// If today is a training day per the DERIVED split position and no non-skipped
// card of today's type exists, generate one with a single gemini-2.5-flash call
// and persist it through saveCardWithSafety (resolver + deterministic safety
// backstop). Rest days write nothing; any failure degrades to Today's existing
// "Build" fallback — this pass never blocks the athlete.

const DAILY_CARD_MODEL = "gemini-2.5-flash";
const DAILY_CARD_LOG_TYPES = ["weight_reps", "distance_time", "time", "reps", "none"];
const DAILY_CARD_MAX_EXERCISES = 10; // parser ceiling; the prompt asks for 4–7
const DAILY_CARD_EXERCISE_STATE_N = 8;

// Split slots may be strings ("Push", "rest", or a COMPOUND "upper + conditioning")
// or objects ({ focus: 'Push', ... }). splitSlotModalities (./pure.ts, copied from
// onboarding-plan/pure.ts) handles both shapes and returns ≤ 2 modalities.

// Rest-like modality? A compound slot is a rest day only when ALL its
// modalities are rest-like; a lone rest-like half is simply not generated.
const REST_LIKE_RE = /rest|recovery|off/i;

// Slot focus → agent_workout_cards.workout_type (honest type; the model's own
// `type` field is ignored — the mapping is deterministic server truth).
function slotWorkoutType(label: string): string {
  const l = label.toLowerCase();
  if (/conditioning|engine|run/.test(l)) return "conditioning";
  if (/mobility/.test(l)) return "mobility";
  if (/rehab/.test(l)) return "rehab-prehab";
  return "strength";
}

// One flash call: mirrors callPlanModel (onboarding-plan) / callMemoryModel
// (_shared/memory_write.ts) — Gemini JSON-mode, temperature 0, thinking off —
// but on gemini-2.5-flash with 2048 output tokens (daily-frequency cost; the
// pro-authored plan constrains it tightly).
async function callDailyCardModel(system: string, user: string): Promise<string | null> {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${DAILY_CARD_MODEL}:generateContent?key=${key}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 2048,
            responseMimeType: "application/json",
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      },
    );
    if (!res.ok) {
      console.error("[memory-maintenance] daily card model error", res.status, await res.text());
      return null;
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === "string" ? text : null;
  } catch (err) {
    console.error("[memory-maintenance] daily card model threw", err);
    return null;
  }
}

// Defensive parse of the daily-card JSON. Invalid shape ⇒ null (the caller
// reports model_invalid and today falls back to "Build"). The model's `type`
// is deliberately not read — workout_type is forced to the mapped slot type.
function parseDailyCard(
  raw: string,
): { title: string; coach_note: string; exercises: Record<string, unknown>[] } | null {
  let cleaned = raw.trim();
  const fenceOpen = cleaned.match(/^```(?:json)?\s*\n/);
  if (fenceOpen) cleaned = cleaned.slice(fenceOpen[0].length);
  const fenceClose = cleaned.match(/\n```\s*$/);
  if (fenceClose) cleaned = cleaned.slice(0, cleaned.length - fenceClose[0].length);

  let obj: unknown;
  try {
    obj = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;

  const title = typeof o.title === "string" ? o.title.trim().slice(0, 120) : "";
  if (!title) return null;

  const exercises: Record<string, unknown>[] = [];
  if (Array.isArray(o.exercises)) {
    for (const e of o.exercises) {
      if (exercises.length >= DAILY_CARD_MAX_EXERCISES) break;
      if (!e || typeof e !== "object" || Array.isArray(e)) continue;
      const ee = e as Record<string, unknown>;
      const name = typeof ee.name === "string" ? ee.name.trim().slice(0, 120) : "";
      if (!name) continue;
      const prescription = typeof ee.prescription === "string"
        ? ee.prescription.trim().slice(0, 600)
        : "";
      const logRaw = typeof ee.log_type === "string" ? ee.log_type.trim().toLowerCase() : "";
      const log_type = DAILY_CARD_LOG_TYPES.includes(logRaw) ? logRaw : null;
      exercises.push(log_type ? { name, prescription, log_type } : { name, prescription });
    }
  }
  if (exercises.length === 0) return null;

  const coach_note = typeof o.coach_note === "string" ? o.coach_note.trim().slice(0, 400) : "";
  return { title, coach_note, exercises };
}

// deno-lint-ignore no-explicit-any
async function ensureTodayCard(supabase: any, userId: string, date: string, dryRun: boolean) {
  // Uniform noop shape: { written, generated: [types], skipped: [types], reason }.
  const none = (reason: string, skipped: string[] = []) => ({
    written: false,
    generated: [] as string[],
    skipped,
    reason,
  });

  // 1. Active plan. No plan → nothing to continue.
  const { data: prog, error: progErr } = await supabase
    .from("agent_program_state")
    .select("plan_exists, program_length_weeks, week_anchor_date, phases, phase_name, block_intent, split")
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  if (progErr) return none(progErr.message);
  if (!prog || prog.plan_exists !== true) return none("no_plan");

  const split = Array.isArray(prog.split) ? (prog.split as unknown[]) : [];
  const anchor = typeof prog.week_anchor_date === "string" ? prog.week_anchor_date : null;
  if (split.length === 0 || !anchor) return none("no_plan");

  // 2. Today's slot: split[(date − week_anchor_date) mod split.length]
  //    (positive-mod copy of coach.ts's today_focus derivation).
  //    A COMPOUND slot ("upper + conditioning") names up to TWO modalities —
  //    each is its own SEPARATE session today, never blended into one card.
  //    The rest-day check applies to the WHOLE slot only when ALL modalities
  //    are rest-like; a lone rest-like half just doesn't get a card.
  const daysSince = Math.floor((Date.parse(date) - Date.parse(anchor)) / 86400000);
  if (Number.isNaN(daysSince)) return none("no_plan");
  const slot = split[((daysSince % split.length) + split.length) % split.length] ?? null;
  const modalities = splitSlotModalities(slot);
  if (modalities.length === 0) return none("rest_day");
  const trainable = modalities.filter((m) => !REST_LIKE_RE.test(m));
  if (trainable.length === 0) return none("rest_day");

  // 3. Idempotence: one non-skipped card per day per TYPE. Two modalities
  //    mapping to the same workout_type (e.g. "upper + lower" → strength)
  //    collapse to one card.
  const skipped: string[] = [];
  const todo: { modality: string; workoutType: string }[] = [];
  const seenTypes = new Set<string>();
  for (const modality of trainable) {
    const workoutType = slotWorkoutType(modality);
    if (seenTypes.has(workoutType)) continue;
    seenTypes.add(workoutType);
    const { data: existing, error: exErr } = await supabase
      .from("agent_workout_cards")
      .select("id")
      .eq("user_id", userId)
      .eq("card_date", date)
      .eq("workout_type", workoutType)
      .neq("status", "skipped")
      .limit(1);
    if (exErr) return none(exErr.message, skipped);
    if ((existing?.length ?? 0) > 0) {
      skipped.push(workoutType);
      continue;
    }
    todo.push({ modality, workoutType });
  }
  if (todo.length === 0) return none("exists", skipped);

  // 4. Context: derived clock (never the stored snapshot), athlete profile,
  //    injuries + safety hints, recent exercise state. Each read tolerant.
  //    Loaded ONCE and shared by every modality's model call.
  const lengthWeeks = typeof prog.program_length_weeks === "number"
    ? prog.program_length_weeks
    : null;
  const week = deriveCurrentWeek(anchor, date, lengthWeeks);
  const phase = derivePhaseFor(week, prog.phases, lengthWeeks);
  const phaseName = phase?.phase_name ??
    (typeof prog.phase_name === "string" ? prog.phase_name : null);
  const blockIntent = phase?.block_intent ??
    (typeof prog.block_intent === "string" ? prog.block_intent : null);

  let profile: Record<string, unknown> | null = null;
  try {
    profile = await readUserProfile(supabase, userId);
  } catch (err) {
    console.warn("[memory-maintenance] profile read threw:", err instanceof Error ? err.message : String(err));
  }
  const level = levelIntToText(typeof profile?.level === "number" ? profile.level : null);
  const equipment = typeof profile?.equipment_access === "string" ? profile.equipment_access : null;
  const daysPerWeek = typeof profile?.training_days_per_week === "number"
    ? profile.training_days_per_week
    : split.length;

  let injuries: { body_part: string; description: string; severity: string }[] = [];
  try {
    const { data } = await supabase
      .from("biomechanics_ledger")
      .select("body_part, description, severity")
      .eq("user_id", userId)
      .eq("status", "active");
    injuries = (data ?? []).map((r: Record<string, unknown>) => ({
      body_part: String(r.body_part ?? ""),
      description: String(r.description ?? ""),
      severity: String(r.severity ?? ""),
    }));
  } catch (err) {
    console.warn("[memory-maintenance] injuries read threw:", err instanceof Error ? err.message : String(err));
  }

  let severeRows: { restriction_type: string | null; body_part: string; description: string }[] = [];
  try {
    severeRows = await loadSevereRestrictions(supabase, userId);
  } catch (err) {
    console.warn("[memory-maintenance] severe read threw:", err instanceof Error ? err.message : String(err));
  }
  const hints = computeSafetyHints(severeRows);

  let recentState: { name: string; last: unknown; seen: string | null }[] = [];
  try {
    const { data } = await supabase
      .from("agent_exercise_state")
      .select("display_name, last_logged, last_seen_date")
      .eq("user_id", userId)
      .order("last_seen_date", { ascending: false })
      .limit(DAILY_CARD_EXERCISE_STATE_N);
    recentState = (data ?? [])
      .filter((r: Record<string, unknown>) => typeof r.display_name === "string" && r.display_name)
      .map((r: Record<string, unknown>) => ({
        name: String(r.display_name),
        last: r.last_logged ?? null,
        seen: typeof r.last_seen_date === "string" ? r.last_seen_date.slice(0, 10) : null,
      }));
  } catch (err) {
    console.warn("[memory-maintenance] exercise_state read threw:", err instanceof Error ? err.message : String(err));
  }

  // 5. One flash call PER missing modality — on a compound day this is up to
  //    TWO gemini-2.5-flash calls (deliberate cost: the split named two
  //    sessions, and each stays a separate, honest card — never blended).
  const injuriesBlock = injuries.length
    ? injuries.map((i) => `- [${i.severity}] ${i.body_part}: ${i.description}`).join("\n")
    : "(none)";
  const hintsBlock = hints.length
    ? hints.map((h) => `- ${h.body_part}: banned keywords → ${h.banned_keywords.join(", ")}`).join("\n")
    : "(none)";
  const stateBlock = recentState.length
    ? recentState.map((s) =>
      `- ${s.name}: last ${s.last == null ? "(not logged)" : JSON.stringify(s.last)}${s.seen ? ` (${s.seen})` : ""}`
    ).join("\n")
    : "(none yet)";

  const compound = trainable.length > 1;
  const fullSlot = trainable.join(" + ");
  const generated: string[] = [];
  const failures: string[] = [];

  for (const { modality, workoutType } of todo) {
    const system =
      `You are a strength & conditioning coach writing TODAY's session card for one athlete, inside their existing macro plan. Use ONLY the athlete facts given; invent nothing about the athlete.

OUTPUT — respond with ONLY a JSON object (no prose, no markdown fence) with these exact keys:

  type: string — MUST be exactly "${workoutType}". Today's split slot is "${modality}"; the type is honest, never relabelled.

  title: string — a short session title.

  coach_note: string — 1–2 sentences in the coach's voice, tying today's session to the block intent.

  exercises: array of { name: string, prescription: string, log_type: string } — 4–7 exercises.
      log_type tags how EACH exercise is logged: "weight_reps" (loaded lifts) | "distance_time" (running/rowing/cycling/loaded carries) | "time" (holds, Z2 blocks, AMRAP efforts) | "reps" (bodyweight rep work) | "none" (mobility/stretch/activation). NEVER weight_reps on an aerobic or mobility movement.
      Each prescription uses this exact multiline format:
        Setup: <equipment / position>
        Volume: <sets x reps or time/distance>
        Execution: <key cue>
        Rest: <rest between sets/intervals>

HARD RULES:
- Output is JSON only. No prose outside the JSON.
- The session must genuinely be a ${workoutType} session focused on "${modality}".${
        compound
          ? `\n- Today is a COMPOUND day ("${fullSlot}"): this card covers ONLY the "${modality}" session. The other session is a SEPARATE card — do not blend the two.`
          : ""
      }
- NEVER program any exercise containing a banned keyword listed below — they come from active severe injuries. Absolute.
- Respect equipment access: never program gear the athlete doesn't have.
- Match the athlete's level; when recent numbers are shown, progress gently from them — never test maxes.`;

    const user =
      `Today's date: ${date}\n\n` +
      `PLAN POSITION\n` +
      `- week: ${week ?? "?"} of ${lengthWeeks ?? "?"}\n` +
      `- phase: ${phaseName ?? "(unnamed)"}\n` +
      `- block intent: ${blockIntent ?? "(none)"}\n` +
      `- today's split slot: ${modality}${compound ? ` (compound day: "${fullSlot}")` : ""}\n\n` +
      `ATHLETE\n` +
      `- level: ${level ?? "unknown"}\n` +
      `- equipment: ${equipment ?? "unknown"}\n` +
      `- training days per week: ${daysPerWeek}\n\n` +
      `ACTIVE INJURIES\n${injuriesBlock}\n\n` +
      `BANNED EXERCISE KEYWORDS (severe injuries — absolute)\n${hintsBlock}\n\n` +
      `RECENT EXERCISE STATE (most recent first)\n${stateBlock}\n\n` +
      `Respond with ONLY the JSON object described above.`;

    const raw = await callDailyCardModel(system, user);
    if (raw === null) {
      failures.push(`${workoutType}:model_call_failed`);
      continue;
    }
    const card = parseDailyCard(raw);
    if (card === null) {
      failures.push(`${workoutType}:model_invalid`);
      continue;
    }

    // 6. Persist through the ONE write path (resolver + deterministic backstop).
    //    dry_run runs the full pipeline including the deterministic safety
    //    check, but never writes.
    if (dryRun) {
      const violations = checkViolations(card.exercises, severeRows);
      if (violations.length > 0) failures.push(`${workoutType}:safety_rejected`);
      else generated.push(workoutType);
      continue;
    }

    const res = await saveCardWithSafety(supabase, userId, {
      when: date,
      type: workoutType,
      title: card.title,
      coach_note: card.coach_note,
      exercises: card.exercises,
    });
    if (res.status !== "ok") {
      failures.push(`${workoutType}:safety_rejected`);
      continue;
    }
    // Non-interactive path: a card stripped by the condition screen
    // (safety_screen.ts) is fine as-is — record what was removed and move on.
    if (res.removed?.length) {
      failures.push(`${workoutType}:screened(${res.removed.map((r) => r.name).join(", ")})`);
    }
    generated.push(workoutType);
  }

  return {
    written: !dryRun && generated.length > 0,
    generated,
    skipped,
    ...(dryRun
      ? { reason: "dry_run" }
      : failures.length > 0
      ? { reason: failures.join("; ") }
      : {}),
  };
}

// ── Safe wrapper ─────────────────────────────────────────────────────────────

/**
 * Wraps an async writer call so it never throws. Matches the fire-and-forget
 * contract: the caller (coach-chat) never sees a 5xx from this function.
 * Returns a structured result so the response can be informative.
 */
async function callSafe<T extends Record<string, unknown>>(
  label: "week" | "month" | "fold" | "consolidate" | "retire" | "today_card",
  fn: () => Promise<T>,
): Promise<T | { written: boolean; reason: string }> {
  try {
    return await fn();
  } catch (err) {
    console.warn(`[memory-maintenance] ${label} call threw:`, err instanceof Error ? err.message : String(err));
    return { written: false, reason: "uncaught_exception" };
  }
}

// ── Fallback date helper ───────────────────────────────────────────────────────

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}