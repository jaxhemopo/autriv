// weekly-review — the server-side Sunday review (replaces the client-side
// SundayStrategistService flow on StatsScreen).
//
//   POST { user_id, date?: 'YYYY-MM-DD', check_only?: boolean }
//
// Pipeline:
//   1. ELIGIBILITY  anchor = created_at of the most recent weekly_reviews row;
//                   if none, the active agent_program_state.created_at; if none,
//                   ineligible with reason 'no_program'. A review unlocks when
//                   ≥ 7 full days have elapsed since the anchor (date-only
//                   math — see pure.ts computeEligibility). Locked or
//                   check_only ⇒ { eligible, days_remaining, unlock_date,
//                   last_review_at } and NOTHING is generated.
//   2. GATHER       last 7 days ([date-6, date]): workout cards (exercise
//                   titles only), active goals, bodyweights (+ latest before
//                   the window for trend), meal_history folded to per-day
//                   macro totals, latest nutrition_targets, readiness
//                   check-ins, active injuries, program position via the
//                   derived plan clock. Every read null-safe (warn + continue).
//   3. REVIEW       one gemini-2.5-pro JSON call (same model constant and
//                   request shape as onboarding-plan — deliberately NO
//                   thinkingConfig field). Parse + hard-guard (counts forced
//                   to deterministic facts). Failure ⇒ one retry after a short
//                   delay; a second failure ⇒ deterministic fallback review
//                   (honest overview, load_verdict 'about_right').
//   4. PERSIST      upsert weekly_reviews on (user_id, week_start_date) with
//                   week_start_date = date-6, week_end_date = date,
//                   data_snapshot + analysis_payload (tagged generated_by +
//                   version). Persist failure warns, never drops the review.
//   5. RESPONSE     200 { eligible: true, review, week_start_date,
//                   week_end_date, warnings }.
//
// Auth mirrors memory-maintenance/onboarding-plan exactly: the service-role
// key is trusted as-is; otherwise the bearer JWT must resolve to
// user.id === body.user_id (401/403 otherwise). DB access uses
// SUPABASE_SERVICE_ROLE_KEY.
//
// NOT deployed by this build — deploy is a Jax action:
//   supabase functions deploy weekly-review --project-ref obxooyvmaxyypvdnqpgd

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { deriveCurrentWeek, derivePhaseFor } from "../_shared/plan_clock.ts";
import {
  addDaysStr,
  adherenceCounts,
  bodyweightPayload,
  bodyweightTrend,
  buildFallbackReview,
  buildReviewPrompt,
  computeEligibility,
  foldMealDays,
  parseReviewResponse,
  resolveDate,
  validateReviewBody,
  type ReviewFacts,
  type ReviewPayload,
} from "./pure.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

// ── Model wrapper ─────────────────────────────────────────────────────────────
// The one expensive call: gemini-2.5-pro, JSON mode, 4096 output tokens.
// Mirrors callPlanModel (onboarding-plan/index.ts) exactly — NO thinkingConfig
// field: pro may reject thinkingBudget 0; omit entirely.
const REVIEW_MODEL = "gemini-2.5-pro";

async function callReviewModel(system: string, user: string): Promise<string | null> {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${REVIEW_MODEL}:generateContent?key=${key}`,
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
      console.error("[weekly-review] review model error", res.status, await res.text());
      return null;
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === "string" ? text : null;
  } catch (err) {
    console.error("[weekly-review] review model threw", err);
    return null;
  }
}

// Retry-once pattern (onboarding-plan's callCheapModelWithRetry stance): the
// observed outage class is a per-request blip, not a sustained provider
// outage. One retry after a short fixed delay; a second failure — null OR
// unparseable — is treated as real and falls through to the deterministic
// fallback review.
const REVIEW_RETRY_DELAY_MS = 1500;

// Payload caps for the snapshot (the prompt carries titles, never full jsonb).
const SNAPSHOT_MAX_EXERCISES_PER_CARD = 10;
const SNAPSHOT_NAME_MAX = 80;

// ── Entrypoint ────────────────────────────────────────────────────────────────

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Missing authorization header" }, 401);

  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    console.error("[weekly-review] missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    return json({ error: "server misconfigured" }, 500);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid JSON body" }, 400);
  }

  const validationError = validateReviewBody(body);
  if (validationError) {
    console.warn("[weekly-review] validation failed:", validationError);
    return json({ error: validationError }, 400);
  }

  const b = body as { user_id: string; date?: string; check_only?: boolean };

  // ── Auth (mirrors memory-maintenance exactly) ──────────────────────────────
  // Two accepted callers: server-to-server with the service-role key itself
  // (trusted as-is), or a signed-in athlete whose JWT must resolve to
  // user.id === body.user_id.
  const bearer = authHeader.replace("Bearer ", "").trim();
  if (bearer !== SUPABASE_SERVICE_KEY) {
    const authClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    const { data: { user: caller }, error: callerErr } = await authClient.auth.getUser(bearer);
    if (callerErr || !caller) return json({ error: "Unauthorized" }, 401);
    if (caller.id !== b.user_id) {
      console.warn(`[weekly-review] user_id mismatch: jwt=${caller.id} body=${b.user_id}`);
      return json({ error: "Forbidden: user_id does not match caller" }, 403);
    }
  }

  const date = resolveDate(b.date) ?? new Date().toISOString().slice(0, 10);
  const checkOnly = b.check_only === true;

  const warnings: string[] = [];
  const warn = (m: string) => {
    console.warn(`[weekly-review] ${m}`);
    warnings.push(m);
  };

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

    // ── 1. ELIGIBILITY ─────────────────────────────────────────────────────────
    // Anchor precedence: most recent weekly_reviews.created_at, else the active
    // agent_program_state.created_at, else 'no_program'.
    let lastReviewAt: string | null = null;
    try {
      const { data, error } = await supabase
        .from("weekly_reviews")
        .select("created_at")
        .eq("user_id", b.user_id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) warn(`last review read failed: ${error.message}`);
      else if (data && typeof data.created_at === "string") lastReviewAt = data.created_at;
    } catch (err) {
      warn(`last review read threw: ${msg(err)}`);
    }

    let programCreatedAt: string | null = null;
    if (!lastReviewAt) {
      try {
        const { data, error } = await supabase
          .from("agent_program_state")
          .select("created_at")
          .eq("user_id", b.user_id)
          .eq("status", "active")
          .maybeSingle();
        if (error) warn(`program state read failed: ${error.message}`);
        else if (data && typeof data.created_at === "string") programCreatedAt = data.created_at;
      } catch (err) {
        warn(`program state read threw: ${msg(err)}`);
      }
    }

    const anchor = lastReviewAt ?? programCreatedAt;
    const eligibility = computeEligibility(anchor, date);

    if (!eligibility.eligible || checkOnly) {
      // check_only NEVER generates — even when eligible.
      return json({
        eligible: eligibility.eligible,
        ...(eligibility.reason ? { reason: eligibility.reason } : {}),
        days_remaining: eligibility.days_remaining,
        unlock_date: eligibility.unlock_date,
        last_review_at: lastReviewAt,
      }, 200);
    }

    // ── 2. GATHER the week ([date-6, date]) ────────────────────────────────────
    const weekStart = addDaysStr(date, -6) ?? date;
    const windowStartTs = `${weekStart}T00:00:00Z`;

    const [cards, goals, weights, weightBefore, meals, targets, readiness, injuries, prog] =
      await Promise.all([
        quiet(warn, "cards", () =>
          supabase
            .from("agent_workout_cards")
            .select("card_date, workout_type, title, status, exercises")
            .eq("user_id", b.user_id)
            .gte("card_date", weekStart)
            .lte("card_date", date)
            .order("card_date", { ascending: true })),
        quiet(warn, "goals", () =>
          supabase
            .from("agent_goals")
            .select("goal_text, metric, target_value, deadline")
            .eq("user_id", b.user_id)
            .eq("status", "active")
            .limit(6)),
        quiet(warn, "bodyweights", () =>
          supabase
            .from("bodyweights")
            .select("weight, timestamp")
            .eq("user_id", b.user_id)
            .gte("timestamp", windowStartTs)
            .order("timestamp", { ascending: true })
            .limit(30)),
        quiet(warn, "bodyweight before", () =>
          supabase
            .from("bodyweights")
            .select("weight, timestamp")
            .eq("user_id", b.user_id)
            .lt("timestamp", windowStartTs)
            .order("timestamp", { ascending: false })
            .limit(1)
            .maybeSingle()),
        quiet(warn, "meals", () =>
          supabase
            .from("meal_history")
            .select("created_at, total_calories, total_protein, total_carbs, total_fat, ingredients")
            .eq("user_id", b.user_id)
            .gte("created_at", windowStartTs)
            .limit(200)),
        quiet(warn, "nutrition targets", () =>
          supabase
            .from("nutrition_targets")
            .select("calorie_target, protein_target, carbs_target, fat_target")
            .eq("user_id", b.user_id)
            .order("active_from", { ascending: false })
            .limit(1)
            .maybeSingle()),
        quiet(warn, "readiness", () =>
          supabase
            .from("readiness_check")
            .select("check_date, soreness, joint_stiffness, sleep_energy, note")
            .eq("user_id", b.user_id)
            .gte("check_date", weekStart)
            .lte("check_date", date)
            .order("check_date", { ascending: true })),
        quiet(warn, "injuries", () =>
          supabase
            .from("biomechanics_ledger")
            .select("body_part, description, severity")
            .eq("user_id", b.user_id)
            .eq("status", "active")),
        quiet(warn, "program", () =>
          supabase
            .from("agent_program_state")
            .select("plan_exists, program_length_weeks, week_anchor_date, phases, phase_name, block_intent, split")
            .eq("user_id", b.user_id)
            .eq("status", "active")
            .maybeSingle()),
      ]);

    // Cards → titles-only snapshot rows (cap the exercises payload hard).
    const cardRows = (Array.isArray(cards) ? cards : []).map((c: Record<string, unknown>) => ({
      card_date: String(c.card_date ?? ""),
      workout_type: typeof c.workout_type === "string" ? c.workout_type : null,
      title: typeof c.title === "string" ? c.title.slice(0, SNAPSHOT_NAME_MAX) : null,
      status: String(c.status ?? ""),
      exercises: (Array.isArray(c.exercises) ? c.exercises : [])
        .slice(0, SNAPSHOT_MAX_EXERCISES_PER_CARD)
        .map((e: unknown) =>
          e && typeof e === "object" && typeof (e as Record<string, unknown>).name === "string"
            ? String((e as Record<string, unknown>).name).slice(0, SNAPSHOT_NAME_MAX)
            : null
        )
        .filter((n): n is string => n !== null),
    }));

    const mealDays = foldMealDays(meals);
    const bwTrend = bodyweightTrend(
      weights,
      weightBefore && typeof weightBefore === "object" ? weightBefore : null,
    );
    const adherence = adherenceCounts(cardRows);

    // Derived plan clock (never the stored snapshot).
    const p = (prog ?? null) as Record<string, unknown> | null;
    const lengthWeeks = typeof p?.program_length_weeks === "number" ? p.program_length_weeks : null;
    const anchorDate = typeof p?.week_anchor_date === "string" ? p.week_anchor_date : null;
    const derivedWeek = deriveCurrentWeek(anchorDate, date, lengthWeeks);
    const derivedPhase = derivePhaseFor(derivedWeek, p?.phases ?? null, lengthWeeks);

    const facts: ReviewFacts = {
      sessions_done: adherence.sessions_done,
      sessions_planned: adherence.sessions_planned,
      recorded_days: mealDays.length,
      bodyweight: bodyweightPayload(bwTrend),
    };

    const snapshot: Record<string, unknown> = {
      window: { start: weekStart, end: date },
      cards: cardRows,
      goals: Array.isArray(goals) ? goals : [],
      bodyweight: {
        readings: (Array.isArray(weights) ? weights : []).map((w: Record<string, unknown>) => ({
          weight: w.weight,
          date: typeof w.timestamp === "string" ? w.timestamp.slice(0, 10) : null,
        })),
        baseline_before_window: weightBefore && typeof weightBefore === "object"
          ? (weightBefore as Record<string, unknown>).weight ?? null
          : null,
        trend: bwTrend,
      },
      nutrition: {
        daily_totals: mealDays,
        recorded_days: mealDays.length,
        targets: targets ?? null,
      },
      readiness: Array.isArray(readiness) ? readiness : [],
      injuries: Array.isArray(injuries) ? injuries : [],
      program: {
        plan_exists: p?.plan_exists === true,
        program_length_weeks: lengthWeeks,
        current_week: derivedWeek,
        phase_name: derivedPhase?.phase_name ??
          (typeof p?.phase_name === "string" ? p.phase_name : null),
        block_intent: derivedPhase?.block_intent ??
          (typeof p?.block_intent === "string" ? p.block_intent : null),
        split: Array.isArray(p?.split) ? p?.split : [],
      },
      adherence,
    };

    // ── 3. REVIEW (one pro call, one retry, deterministic fallback) ───────────
    const { system, user } = buildReviewPrompt({
      todayIso: date,
      weekStart,
      weekEnd: date,
      snapshot,
      facts,
    });

    let payload: ReviewPayload | null = null;
    let generatedBy = `weekly-review@${REVIEW_MODEL}`;
    for (let attempt = 1; attempt <= 2 && payload === null; attempt++) {
      if (attempt === 2) {
        console.warn(
          `[weekly-review] first model attempt failed — retrying once in ${REVIEW_RETRY_DELAY_MS}ms`,
        );
        await new Promise((resolve) => setTimeout(resolve, REVIEW_RETRY_DELAY_MS));
      }
      const raw = await callReviewModel(system, user);
      const parsed = raw === null ? null : parseReviewResponse(raw, facts);
      if (parsed && parsed.ok) payload = parsed.result;
      else if (attempt === 2) {
        warn(
          `review generation fell back to deterministic summary (${
            parsed ? parsed.error : "model unavailable"
          })`,
        );
      }
    }
    if (payload === null) {
      payload = buildFallbackReview(facts);
      generatedBy = "weekly-review@fallback";
    }

    const analysisPayload = { ...payload, generated_by: generatedBy, version: 1 };

    // ── 4. PERSIST (upsert on user_id + week_start_date) ───────────────────────
    try {
      const { error } = await supabase.from("weekly_reviews").upsert({
        user_id: b.user_id,
        week_start_date: weekStart,
        week_end_date: date,
        data_snapshot: snapshot,
        analysis_payload: analysisPayload,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id,week_start_date" });
      if (error) warn(`review persist failed: ${error.message}`);
    } catch (err) {
      warn(`review persist threw: ${msg(err)}`);
    }

    // ── 5. RESPONSE ────────────────────────────────────────────────────────────
    return json({
      eligible: true,
      review: analysisPayload,
      week_start_date: weekStart,
      week_end_date: date,
      warnings,
    }, 200);
  } catch (err) {
    console.error("[weekly-review] pipeline threw", err);
    return json({ error: "weekly review failed unexpectedly" }, 500);
  }
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function msg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Quiet read: any error/throw warns and returns null — a partial snapshot
 * still produces a review (the prompt grounds on what is present). */
// deno-lint-ignore no-explicit-any
async function quiet(
  warn: (m: string) => void,
  label: string,
  run: () => any,
): Promise<unknown> {
  try {
    const { data, error } = await run();
    if (error) {
      warn(`${label} read failed: ${error.message}`);
      return null;
    }
    return data;
  } catch (err) {
    warn(`${label} read threw: ${msg(err)}`);
    return null;
  }
}
