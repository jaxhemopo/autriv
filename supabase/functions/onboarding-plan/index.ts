// onboarding-plan — the blocking onboarding plan generator.
//
// The app AWAITS this call at the end of onboarding:
//   POST { user_id, eventText?, weaknessText?, freeText?, dry_run? }
//
// Pipeline (each step independently null-safe — warn + continue):
//   1. BRAIN     readUserProfile + assembleTrainingProfile + active injuries
//                (biomechanics_ledger) + active memories (agent_coach_memories)
//   2. GOAL      one flash-lite JSON call → agent_goals (drop existing actives,
//                insert ONE primary) + merge {goal_archetype} into
//                user_profiles.onboarding_tags. Model failure → one retry,
//                then deterministic rescueGoalFromText on the athlete's own
//                typed text (never blocks, never loses a typed event).
//   3. WEAKNESS  optional flash-lite classify: niggle → biomechanics_ledger
//                (severity 'note'); focus → secondary agent_goals row.
//                Failure/none → skip quietly.
//   4. PLAN      one gemini-2.5-pro JSON call → agent_program_state (archive
//                existing actives, insert one) + today's card via
//                saveCardWithSafety (belt: checkViolations strip first;
//                braces: saveCardWithSafety re-checks — a rejection drops the
//                card, never the plan). Pro failure → buildFallbackPlan
//                skeleton; plan_exists is ALWAYS true.
//   5. RESPONSE  200 {status, goal, program, split, today_card, warnings}.
//
// Contract: blocking but NEVER 500s with internals. Total failure returns
// 200 {status:'partial'|'failed', ...} the app can proceed past.
//
// Auth mirrors onboarding-intake exactly: service-role key trusted as-is;
// otherwise the bearer JWT must resolve to user.id === body.user_id
// (401/403 otherwise). DB writes use SUPABASE_SERVICE_ROLE_KEY.
//
// Dry-run (?dry_run=1 or {dry_run:true}): full pipeline INCLUDING model calls,
// zero writes; the response carries dry_run:true.
//
// NOT deployed by this build — deploy is a Jax action:
//   supabase functions deploy onboarding-plan --project-ref obxooyvmaxyypvdnqpgd

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import {
  assembleTrainingProfile,
  checkViolations,
  computeSafetyHints,
  levelIntToText,
  loadSevereRestrictions,
  readUserProfile,
  saveCardWithSafety,
  type Supa,
} from "../_shared/coach.ts";
import {
  buildFallbackPlan,
  buildGoalPrompt,
  buildPlanPrompt,
  buildProgramStateInsert,
  buildWeaknessPrompt,
  clampWeeks,
  deriveSeedCardType,
  forceSplitLength,
  getUrlDryRun,
  goalModality,
  mergeOnboardingTags,
  normalizeDays,
  normalizePlanText,
  parseGoalResponse,
  parsePlanResponse,
  parseWeaknessResponse,
  rescueGoalFromText,
  resolveDryRun,
  stripViolatingExercises,
  validatePlanBody,
  type GoalResult,
  type ProgramStatePlan,
  type TodayCard,
  type WeaknessResult,
} from "./pure.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

// ── Model wrappers ────────────────────────────────────────────────────────────

// Flash-Lite, JSON mode, temperature 0, thinking off — mirrors callIntakeModel
// (onboarding-intake/index.ts) / callMemoryModel (_shared/memory_write.ts).
const CHEAP_MODEL = "gemini-2.5-flash-lite";

async function callCheapModel(system: string, user: string): Promise<string | null> {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${CHEAP_MODEL}:generateContent?key=${key}`,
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
      console.error("[onboarding-plan] cheap model error", res.status, await res.text());
      return null;
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === "string" ? text : null;
  } catch (err) {
    console.error("[onboarding-plan] cheap model threw", err);
    return null;
  }
}

// Live-fire 2026-07: a SINGLE transient flash-lite failure ("model unavailable"
// → null) killed goal extraction while the pro plan call in the same request
// succeeded — the outage class here is a per-request blip, not a sustained
// provider outage. One retry after a short fixed delay recovers that class
// with no dependency and bounded latency (+1.5s worst case per cheap call); a
// second consecutive null is treated as real and falls through to the
// deterministic path (rescueGoalFromText for the goal, skip for weakness).
const CHEAP_RETRY_DELAY_MS = 1500;

async function callCheapModelWithRetry(
  system: string,
  user: string,
  label: string,
): Promise<string | null> {
  const first = await callCheapModel(system, user);
  if (first !== null) return first;
  console.warn(
    `[onboarding-plan] ${label}: cheap model returned null — retrying once in ${CHEAP_RETRY_DELAY_MS}ms`,
  );
  await new Promise((resolve) => setTimeout(resolve, CHEAP_RETRY_DELAY_MS));
  return await callCheapModel(system, user);
}

// The one expensive call: gemini-2.5-pro, JSON mode, 4096 output tokens.
// NO thinkingConfig field — pro may reject thinkingBudget 0; omit entirely.
const PLAN_MODEL = "gemini-2.5-pro";

async function callPlanModel(system: string, user: string): Promise<string | null> {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${PLAN_MODEL}:generateContent?key=${key}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 4096,
            responseMimeType: "application/json",
          },
        }),
      },
    );
    if (!res.ok) {
      console.error("[onboarding-plan] plan model error", res.status, await res.text());
      return null;
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === "string" ? text : null;
  } catch (err) {
    console.error("[onboarding-plan] plan model threw", err);
    return null;
  }
}

// ── Entrypoint ────────────────────────────────────────────────────────────────

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Missing authorization header" }, 401);

  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    console.error("[onboarding-plan] missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    return failed(["server misconfigured"]);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return failed(["invalid JSON body"]);
  }

  const validationError = validatePlanBody(body);
  if (validationError) {
    console.warn("[onboarding-plan] validation failed:", validationError);
    return failed([validationError]);
  }

  const b = body as {
    user_id: string;
    eventText?: string;
    weaknessText?: string;
    freeText?: string;
    dry_run?: boolean;
  };

  // ── Auth (mirrors onboarding-intake exactly) ───────────────────────────────
  // Two accepted callers:
  //   1. The just-onboarded athlete (supabase.functions.invoke sends their
  //      JWT): resolve it and require user.id === body.user_id.
  //   2. Server-to-server with the service-role key itself: trusted as-is.
  const bearer = authHeader.replace("Bearer ", "").trim();
  if (bearer !== SUPABASE_SERVICE_KEY) {
    const authClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    const { data: { user: caller }, error: callerErr } = await authClient.auth.getUser(bearer);
    if (callerErr || !caller) return json({ error: "Unauthorized" }, 401);
    if (caller.id !== b.user_id) {
      console.warn(`[onboarding-plan] user_id mismatch: jwt=${caller.id} body=${b.user_id}`);
      return json({ error: "Forbidden: user_id does not match caller" }, 403);
    }
  }

  const dryRun = resolveDryRun(b.dry_run, getUrlDryRun(req.url));
  const eventText = normalizePlanText(b.eventText);
  const weaknessText = normalizePlanText(b.weaknessText);
  const freeText = normalizePlanText(b.freeText);
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);

  const warnings: string[] = [];
  const warn = (msg: string) => {
    console.warn(`[onboarding-plan] ${msg}`);
    warnings.push(msg);
  };

  // The whole pipeline is wrapped: this function is blocking, so a crash here
  // must degrade to a 200 the app can proceed past — never a 500 with internals.
  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY) as Supa;

    // ── 1. BRAIN (every read null-safe) ──────────────────────────────────────
    let profile: Record<string, unknown> | null = null;
    try {
      profile = await readUserProfile(supabase, b.user_id);
    } catch (err) {
      warn(`profile read failed: ${msg(err)}`);
    }
    const trainingProfile = assembleTrainingProfile(profile);

    let injuries: { body_part: string; description: string; severity: string }[] = [];
    try {
      const { data, error } = await supabase
        .from("biomechanics_ledger")
        .select("body_part, description, severity, restriction_type")
        .eq("user_id", b.user_id)
        .eq("status", "active");
      if (error) warn(`injuries read failed: ${error.message}`);
      else {
        injuries = (data ?? []).map((r: Record<string, unknown>) => ({
          body_part: String(r.body_part ?? ""),
          description: String(r.description ?? ""),
          severity: String(r.severity ?? ""),
        }));
      }
    } catch (err) {
      warn(`injuries read threw: ${msg(err)}`);
    }

    let memories: { category: string; content: string }[] = [];
    try {
      const { data, error } = await supabase
        .from("agent_coach_memories")
        .select("category, content")
        .eq("user_id", b.user_id)
        .eq("status", "active")
        .order("salience", { ascending: false })
        .limit(12);
      if (error) warn(`memories read failed: ${error.message}`);
      else {
        memories = (data ?? []).map((r: Record<string, unknown>) => ({
          category: String(r.category ?? ""),
          content: String(r.content ?? ""),
        }));
      }
    } catch (err) {
      warn(`memories read threw: ${msg(err)}`);
    }

    let severeRows: { restriction_type: string | null; body_part: string; description: string }[] = [];
    try {
      severeRows = await loadSevereRestrictions(supabase, b.user_id);
    } catch (err) {
      warn(`severe restrictions read threw: ${msg(err)}`);
    }
    const safetyHints = computeSafetyHints(severeRows);

    const profileGoal = typeof profile?.goal === "string" ? profile.goal : "";
    const days = normalizeDays(
      trainingProfile?.days_per_week ??
        (typeof profile?.training_days_per_week === "number" ? profile.training_days_per_week : null),
    );
    const sessionMinutes = trainingProfile?.preferred_session_minutes ??
      (typeof profile?.preferred_session_minutes === "number" ? profile.preferred_session_minutes : null);
    const level = trainingProfile?.level ??
      levelIntToText(typeof profile?.level === "number" ? profile.level : null);
    const equipment = trainingProfile?.equipment_access ??
      (typeof profile?.equipment_access === "string" ? profile.equipment_access : null);

    // ── 2. GOAL (one flash-lite call, retried once; deterministic rescue) ────
    let goal: GoalResult;
    {
      const { system, user } = buildGoalPrompt({ eventText, freeText, profileGoal, todayIso: nowIso });
      const raw = await callCheapModelWithRetry(system, user, "goal extraction");
      const parsed = raw === null ? null : parseGoalResponse(raw, nowIso);
      if (parsed && parsed.ok) {
        goal = parsed.result;
      } else {
        // Deterministic rescue from the athlete's own typed text — never the
        // bare profile.goal when they typed an event ("Bronco fitness test on
        // 2026-09-07, need sub 5:00" must survive a model outage).
        warn(
          `goal extraction fell back: deterministic rescue from event text (${
            parsed ? parsed.error : "model unavailable"
          })`,
        );
        goal = rescueGoalFromText(eventText, freeText, profileGoal, nowIso);
      }
    }

    let goalWritten = false;
    if (!dryRun) {
      // One primary goal after onboarding: drop existing actives, insert one.
      try {
        const { error: dropErr } = await supabase
          .from("agent_goals")
          .update({ status: "dropped" })
          .eq("user_id", b.user_id)
          .eq("status", "active");
        if (dropErr) warn(`existing goals drop failed: ${dropErr.message}`);

        const { error: insErr } = await supabase.from("agent_goals").insert({
          user_id: b.user_id,
          goal_text: goal.goal_text,
          metric: goal.metric,
          target_value: goal.target_value,
          deadline: goal.deadline,
          status: "active",
        });
        if (insErr) warn(`goal insert failed: ${insErr.message}`);
        else goalWritten = true;
      } catch (err) {
        warn(`goal write threw: ${msg(err)}`);
      }

      // Read-merge-write {goal_archetype} into onboarding_tags (intake stash
      // convention). The read already happened via readUserProfile.
      try {
        const merged = mergeOnboardingTags(profile?.onboarding_tags, goal.archetype);
        const { error } = await supabase
          .from("user_profiles")
          .update({ onboarding_tags: merged })
          .eq("user_id", b.user_id);
        if (error) warn(`onboarding_tags merge failed: ${error.message}`);
      } catch (err) {
        warn(`onboarding_tags merge threw: ${msg(err)}`);
      }
    }

    // ── 3. WEAKNESS (optional cheap call; failure/none → skip quietly) ───────
    let weakness: WeaknessResult | null = null;
    if (weaknessText) {
      const { system, user } = buildWeaknessPrompt(weaknessText);
      // Same transient-null retry as goal extraction (shared cheap-model wrapper).
      const raw = await callCheapModelWithRetry(system, user, "weakness classification");
      const parsed = raw === null ? null : parseWeaknessResponse(raw);
      if (parsed && parsed.ok && parsed.result.kind !== "none") {
        weakness = parsed.result;
      }

      if (weakness && !dryRun) {
        if (weakness.kind === "niggle") {
          try {
            const { error } = await supabase.from("biomechanics_ledger").insert({
              user_id: b.user_id,
              body_part: weakness.body_part,
              description: weakness.description ?? weaknessText,
              severity: "note",
              status: "active",
              tactical_adjustment: "Prioritise mobility/prehab for this area",
            });
            if (error) warn(`niggle insert failed: ${error.message}`);
          } catch (err) {
            warn(`niggle insert threw: ${msg(err)}`);
          }
        } else if (weakness.kind === "focus") {
          try {
            const { error } = await supabase.from("agent_goals").insert({
              user_id: b.user_id,
              goal_text: weakness.focus_text,
              metric: null,
              target_value: null,
              deadline: null,
              status: "active",
            });
            if (error) warn(`focus goal insert failed: ${error.message}`);
          } catch (err) {
            warn(`focus goal insert threw: ${msg(err)}`);
          }
        }
      }
    }

    const hasWeakness = weakness !== null || weaknessText.length > 0;
    const weaknessNote = weakness
      ? (weakness.kind === "niggle"
        ? `niggle: ${weakness.body_part} — ${weakness.description ?? weaknessText}`
        : `focus: ${weakness.focus_text}`)
      : (weaknessText ? `athlete note: ${weaknessText}` : null);

    // ── 4. PLAN (one gemini-2.5-pro call; deterministic skeleton fallback) ───
    let plan: ProgramStatePlan;
    let card: TodayCard | null = null;
    {
      // D4 goal-fit: derive the modality MIX from archetype+metric BEFORE the
      // call so a running-test goal can never receive a lifter's split.
      const modality = goalModality(goal.goal_text, goal.metric);
      const { system, user } = buildPlanPrompt({
        todayIso: nowIso,
        goal,
        level,
        equipment,
        days,
        sessionMinutes,
        injuries,
        safetyHints,
        memories,
        weaknessNote,
        modality,
      });
      const raw = await callPlanModel(system, user);
      const parsed = raw === null ? null : parsePlanResponse(raw);
      if (parsed && parsed.ok) {
        plan = {
          program_length_weeks: clampWeeks(parsed.result.program_length_weeks, goal.deadline, nowIso),
          phases: parsed.result.phases,
          split: forceSplitLength(parsed.result.split, days),
          coach_rationale: parsed.result.coach_rationale,
        };
        card = parsed.result.today_card;
        // Honest seed type (live-fire fix 2026-07-14): the card's workout_type
        // is DERIVED from split[0]; the model's type is only consulted on a
        // compound slot. Type honesty = the label matches what the system
        // tracks — a content mismatch (e.g. conditioning movements on an
        // 'upper' slot) is deliberately NOT corrected here.
        if (card) card = { ...card, type: deriveSeedCardType(plan.split, card.type) };
      } else {
        warn(`plan generation fell back to skeleton: ${parsed ? parsed.error : "model unavailable"}`);
        const fb = buildFallbackPlan(days, clampWeeks(null, goal.deadline, nowIso), hasWeakness);
        plan = fb; // plan_exists ALWAYS true; no card seed in fallback
        card = null;
      }
    }

    // Card safety belt: strip deterministic violations BEFORE saving.
    // saveCardWithSafety re-checks (braces) via the exercise resolver +
    // backstop; if IT rejects, the card drops gracefully — plan still writes.
    let cardSaved = false;
    if (card) {
      const { kept, stripped } = stripViolatingExercises(
        card.exercises,
        checkViolations(card.exercises as unknown as Record<string, unknown>[], severeRows),
      );
      if (stripped.length > 0) warn(`stripped unsafe exercises from today's card: ${stripped.join(", ")}`);
      if (kept.length === 0) {
        warn("today's card dropped: no exercises survived the safety check");
        card = null;
      } else {
        card = { ...card, exercises: kept };
        if (!dryRun) {
          try {
            const res = await saveCardWithSafety(supabase, b.user_id, {
              when: today,
              type: card.type,
              title: card.title,
              coach_note: card.coach_note,
              exercises: card.exercises,
            });
            if (res.status === "ok") {
              cardSaved = true;
              // Condition screen (safety_screen.ts inside saveCardWithSafety)
              // may have stripped exercises the local belt didn't know about
              // (note-severity conditions like diastasis). Log, keep the card.
              if (res.removed?.length) {
                warn(`condition safety screen removed: ${
                  res.removed.map((r) => `${r.name} (${r.reason})`).join("; ")
                }`);
              }
            } else {
              warn(`today's card rejected by safety backstop: ${res.violations.map((v) => v.exercise).join(", ")}`);
              card = null;
            }
          } catch (err) {
            warn(`today's card save threw: ${msg(err)}`);
            card = null;
          }
        }
      }
    }

    // agent_program_state: archive existing actives, insert the new plan.
    let planWritten = false;
    if (!dryRun) {
      try {
        const { error: archErr } = await supabase
          .from("agent_program_state")
          .update({ status: "archived", updated_at: nowIso })
          .eq("user_id", b.user_id)
          .eq("status", "active");
        if (archErr) warn(`program state archive failed: ${archErr.message}`);

        const row = buildProgramStateInsert(b.user_id, plan, goal.deadline, nowIso);
        const { error: insErr } = await supabase.from("agent_program_state").insert(row);
        if (insErr) warn(`program state insert failed: ${insErr.message}`);
        else planWritten = true;
      } catch (err) {
        warn(`program state write threw: ${msg(err)}`);
      }
    }

    // ── 5. RESPONSE ───────────────────────────────────────────────────────────
    const firstPhase = plan.phases[0] ?? null;
    const status = dryRun
      ? (warnings.length === 0 ? "ok" : "partial")
      : (goalWritten && planWritten
        ? (warnings.length === 0 ? "ok" : "partial")
        : (goalWritten || planWritten ? "partial" : "failed"));

    return json({
      status,
      ...(dryRun ? { dry_run: true, note: "dry_run: full pipeline ran, zero writes" } : {}),
      goal: {
        text: goal.goal_text,
        metric: goal.metric,
        target: goal.target_value,
        deadline: goal.deadline,
        archetype: goal.archetype,
      },
      program: {
        length_weeks: plan.program_length_weeks,
        phase_name: firstPhase?.phase_name ?? null,
        block_intent: firstPhase?.block_intent ?? null,
        rationale: plan.coach_rationale,
        target_date: goal.deadline,
      },
      split: plan.split,
      today_card: card
        ? {
          title: card.title,
          type: card.type,
          exercises_count: card.exercises.length,
          ...(dryRun ? {} : { saved: cardSaved }),
        }
        : null,
      warnings,
    }, 200);
  } catch (err) {
    // Absolute backstop: the app is awaiting this response — degrade, don't 500.
    console.error("[onboarding-plan] pipeline threw", err);
    warnings.push("plan generation failed unexpectedly");
    return failed(warnings);
  }
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function msg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Blocking contract: total failure still returns 200 with a shape the app can
// proceed past (no goal / no program — the Today 'Build' state covers it).
function failed(warnings: string[]) {
  return json({
    status: "failed",
    goal: null,
    program: null,
    split: [],
    today_card: null,
    warnings,
  }, 200);
}
