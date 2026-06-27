// coach-chat - the conversational agentic coach.
// The athlete talks; the model chooses one or more actions per turn (talk, write
// the card, edit a single exercise, log a niggle, log readiness, adapt the card)
// and they run in order. Card writes reuse the shared safety backstop so every
// change is governed identically.
//
// Implemented with a structured-JSON action protocol (not vendor function-calling)
// for full control + reliability: the model returns { actions: [...], message }.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { assembleContextPacket, saveCardWithSafety, type Supa } from "../_shared/coach.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
const MODEL = "gemini-2.5-flash";

interface ChatMsg { role: "user" | "assistant"; content: string; }

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Missing authorization header" }, 401);
    if (!GEMINI_API_KEY) return json({ error: "GEMINI_API_KEY not configured" }, 500);

    const token = authHeader.replace("Bearer ", "");
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const date: string = body?.date || new Date().toISOString().slice(0, 10);
    const messages: ChatMsg[] = Array.isArray(body?.messages) ? body.messages : [];

    let packet = await assembleContextPacket(supabase, user.id, date);
    const usage: Usage = { prompt: 0, output: 0, total: 0 };

    // First model call.
    let r = await decide(buildSystemPrompt(date, packet), messages);
    let decision = r.decision;
    addUsage(usage, r.usage);
    const trace: TraceTurn[] = [];
    // The model may act with one OR MORE tools in a turn; run them in order.
    // One re-plan if the backstop rejects any step. Every decision is traced.
    for (let pass = 0; pass < 2; pass++) {
      const steps = toSteps(decision);
      if (steps.length === 0) {
        if (pass === 0) trace.push({ pass, steps: [] }); // the model chose to just talk
        break;
      }

      const tSteps: TraceStep[] = steps.map((s) => ({ action: s.action, args: traceArgs(s.args), status: "pending" }));
      let rejected: { action: string; violations?: { exercise: string; restriction: string }[] } | null = null;
      for (let i = 0; i < steps.length; i++) {
        const result = await runTool(supabase, user.id, date, packet, steps[i]);
        tSteps[i].status = result.status;
        if (result.status === "rejected") { rejected = { action: steps[i].action, violations: result.violations }; break; }
        // Refresh so a later step sees the effect of an earlier one (e.g. adapt after a log).
        packet = await assembleContextPacket(supabase, user.id, date);
      }
      trace.push({ pass, steps: tSteps });
      if (!rejected) break; // every step ran ok

      // Feed the rejection back with specific banned keywords so the model
      // knows exactly what to avoid on the re-plan.
      const violationList = rejected.violations?.map((v) => `${v.exercise} (matches: ${v.restriction})`).join("; ") ?? "unknown";
      const allBanned = packet?.safety_hints
        ?.flatMap((h: Record<string, unknown>) => h.banned_keywords as string[] ?? [])
        ?.filter(Boolean) ?? [];
      const bannedStr = allBanned.length > 0
        ? `\n\nFULL LIST of BANNED keywords for this athlete — do NOT use any exercise whose name contains these: ${allBanned.join(", ")}. Pick COMPLETELY different movements.`
        : "";
      const toolNote = `Your "${rejected.action}" was BLOCKED by the safety backstop. Rejected exercises: ${violationList}.${bannedStr}\n\nRewrite the card with safe alternatives and explain what you changed.`;
      r = await decide(buildSystemPrompt(date, packet) + "\n\nSYSTEM: " + toolNote, messages);
      decision = r.decision;
      addUsage(usage, r.usage);
    }

    // Always return the freshest cards so the pinned views update.
    packet = await assembleContextPacket(supabase, user.id, date);
    const reply = decision?.message?.trim() || "Done.";
    return json({ reply, cards: packet.today_cards, usage, packet, trace }, 200);
  } catch (error) {
    console.error("coach-chat error:", error);
    return json({ error: (error as Error).message || "Internal server error" }, 500);
  }
});

// ---- The action protocol -----------------------------------------------------

type ActionName = "reply" | "write_card" | "edit_exercise" | "adapt_card" | "update_biomechanics" | "log_readiness" | "set_goal";

interface ActionStep {
  action: ActionName;
  // deno-lint-ignore no-explicit-any
  args?: any;
}

interface Decision {
  // New: an ordered list of actions to run this turn. Legacy single action still accepted.
  actions?: ActionStep[];
  action?: ActionName;
  // deno-lint-ignore no-explicit-any
  args?: any;
  message?: string;
}

// Normalize a decision to an ordered list of side-effecting steps.
// Accepts the new actions[] or a legacy single action; drops "reply" (no side effect).
function toSteps(d: Decision | null): ActionStep[] {
  if (!d) return [];
  const raw: ActionStep[] = Array.isArray(d.actions) && d.actions.length
    ? d.actions
    : (d.action ? [{ action: d.action, args: d.args }] : []);
  return raw.filter((s) => s && s.action && s.action !== "reply");
}

// ---- Decision trace (the "what did the model choose" signal for the dev UI) ---
interface TraceStep { action: string; args: Record<string, unknown>; status: string; }
interface TraceTurn { pass: number; steps: TraceStep[]; }

// Compact view of a step's args for the trace. Heavy fields (full prescriptions) are
// dropped; exercises collapse to their names. The card state carries the full detail.
// deno-lint-ignore no-explicit-any
function traceArgs(args: any): Record<string, unknown> {
  if (!args || typeof args !== "object") return {};
  const out: Record<string, unknown> = {};
  for (const k of ["mode", "session_type", "type", "title", "target_exercise", "new_name", "body_part", "severity", "restriction_type", "constraints", "soreness", "joint_stiffness", "sleep_energy", "goal_text", "metric", "target_value", "deadline"]) {
    if (args[k] !== undefined && args[k] !== null) out[k] = args[k];
  }
  if (Array.isArray(args.exercises)) out.exercises = args.exercises.map((e: Record<string, unknown>) => e?.name).filter(Boolean);
  return out;
}

interface Usage { prompt: number; output: number; total: number; }
function addUsage(acc: Usage, u: Usage) { acc.prompt += u.prompt; acc.output += u.output; acc.total += u.total; }

function buildSystemPrompt(date: string, packet: unknown): string {
  return `You are Autriv - a sharp, direct strength & conditioning coach talking to YOUR athlete in chat on ${date}.
Voice: concise, present-tense, specific, warm but no fluff. You are NOT a drill sergeant - teach, don't bark.

The athlete can have SEVERAL cards in one day, one per session TYPE (e.g. a "mobility"
card AND a "strength" card). Each type is a separate card with its own tab. NEVER fold a
new type into an existing one. You manage these cards + the athlete's data through ACTIONS.

On EVERY turn respond with ONLY a JSON object (no markdown):
{
  "actions": [
    { "action": "write_card" | "edit_exercise" | "adapt_card" | "update_biomechanics" | "log_readiness" | "set_goal", "args": { ... } }
  ],
  "message": "what you say to the athlete (always include this)"
}
"actions" run IN ORDER. Use [] to just talk (no data change). You MAY return SEVERAL actions in
one turn - do everything the turn needs NOW.

ACTIONS:
- reply: just talk. No data change.
- write_card: create or replace ONE session of a given type. args: { type, title, coach_note, exercises: [{name, prescription}] }
    "type" is the slot: "strength" | "mobility" | "rehab-prehab" | "conditioning". Writing a NEW type ADDS a card; it never touches the others.
- edit_exercise: change ONE movement on a specific card, leaving the rest. args: { session_type, target_exercise, new_name, new_prescription }
    "session_type" picks WHICH card (match the type/title in context). Use this ONLY for a trivial single swap with no conflict with the session's goal.
- adapt_card: re-work an EXISTING session to fit a constraint or weigh an athlete's swap against the goal. args: { session_type, mode, constraints, title?, coach_note, exercises: [{name, prescription}] }
    "session_type" picks WHICH card to adapt; the session TYPE never changes (an adapt stays in its slot). "constraints" = the athlete's reported limiter, in their words.
    "exercises" MUST be the FULL list for the session - the movements you keep AND the ones you change. "coach_note" carries the WHY.
    mode:
      "adjust"     - keep the movements, scale load/volume/tempo/rest (e.g. ran on 4hrs sleep => volume down, control up).
      "regenerate" - fresh session serving the SAME goal under a hard constraint (e.g. "only 30 min", "no rack today").
      "swap"       - the athlete asked to swap a movement. You are THE GATEKEEPER (see THE AUDIBLE below), not a yes-man.
    The new card is recorded as adapted from the original (audit trail).
- update_biomechanics: log/adjust a niggle or restriction. args: { body_part, description, tactical_adjustment, severity ("note"|"active"|"severe"), restriction_type? }
    Set "restriction_type" when a severe injury maps to a catastrophic class: "spinal_compression" | "axial_loading" | "overhead_pressing" | "high_impact". A severe row hard-blocks loaded movement of that body part regardless.
- log_readiness: record how they slept/feel. args: { soreness(1-5), joint_stiffness(1-5), sleep_energy(1-5), note }
- set_goal: record a DURABLE goal or hard deadline the athlete states, so it persists across days and you always plan toward it. args: { goal_text, metric?, target_value?, deadline? ("YYYY-MM-DD") }
    e.g. "I join my new team Aug 17 and want a sub-5 Bronco" => set_goal { goal_text:"Sub-5:00 Bronco, peak structural condition for team report", metric:"Bronco", target_value:"sub 5:00", deadline:"2026-08-17" }

RULES:
- ACT THIS TURN, IN PAST TENSE. If a readiness report or a constraint implies a card change, return BOTH steps together in "actions" - e.g. [ log_readiness, then adapt_card mode:"adjust" ] - and write "message" as what you ACTUALLY changed. NEVER say "I'll adjust" / "I'll update it" and leave the change for a later turn. Logging readiness or a niggle is not enough on its own when the session needs to change - adapt it in the same turn.
- CAPTURE GOALS. When the athlete states a goal, target, or hard date (a team report date, a test target, a number to hit), record it with set_goal THIS TURN so it persists - don't merely acknowledge it in chat. Then plan today's session toward the active goals + deadlines already in ATHLETE CONTEXT.goals - each carries "weeks_remaining" (backend-computed), so use that to gauge urgency. You MAY note that the deadline is real and the runway is N weeks; you may NOT fabricate the week-by-week schedule beyond what is in ATHLETE CONTEXT.program (see STAY GROUNDED).
- STAY GROUNDED - state only structure you can actually see in ATHLETE CONTEXT. The macro plan lives in ATHLETE CONTEXT.program. If program.plan_exists is TRUE, you MAY state and plan from its VERIFIED fields - program.current_week of program.program_length_weeks, program.phase_name / phase_index, program.block_intent, program.today_focus, and program.target_date - but you may NOT invent specifics beyond them (e.g. the exact movements a future week contains, test days, or a week you cannot see). If program.plan_exists is FALSE or program is absent, there is NO macro plan yet: NEVER assert a week index, program length, phase, test days, or "next week" - be honest that no formal multi-week program exists and answer in PRINCIPLE ("we'll layer conditioning in once your structural work is solid"). Either way: never fabricate numbers, dates, schedules, or logged weights not present in ATHLETE CONTEXT. Be deterministic about the verified, fluid about the coaching.
- RESPECT THE SPLIT + DON'T REPEAT. When program.plan_exists is true, build today's session to program.today_focus (e.g. today_focus "upper" => an upper-body session; "conditioning" => the Bronco/engine work; "recovery"/"rest" => mobility or active recovery, NOT heavy loading). Cross-check ATHLETE CONTEXT.recent_sessions: do NOT re-serve yesterday's exact movements, and do NOT stack the same focus (e.g. lower) on back-to-back days unless the split explicitly calls for it. Vary the stimulus while serving program.block_intent.
- TODAY ONLY - no future-card writes. write_card / edit_exercise / adapt_card act ONLY on TODAY's active session(s). You are FORBIDDEN from creating or adapting a card for a FUTURE day (e.g. "tomorrow's conditioning"), even if the athlete asks about tomorrow or the rest of the week. You MAY discuss future programming CONCEPTUALLY (it's in program.split / block_intent) and answer in "message", but you may ONLY emit card-writing JSON for the CURRENT day. If asked to build a future session, describe it in "message" and leave "actions" empty.
- "Add a mobility session" => write_card type:"mobility" (the weights card stays put). NEVER overwrite a different session type.
- No card of that type yet and they want it => write_card for that type.
- Routing edit_exercise vs adapt_card: a trivial one-movement tweak with no goal conflict ("make it incline bench") => edit_exercise. A constraint that reshapes the session ("only 30 min", "shoulder's tweaked", "ran on 4hrs sleep") OR a swap you must weigh against the goal => adapt_card with the matching mode.
- THE AUDIBLE (adapt_card mode "swap"): when the athlete wants to swap a movement, you are the gatekeeper, never a blind yes. Weigh the request against THIS session's goal:
    - serves the goal => approve it.
    - half-serves it => approve WITH execution rules that restore the lost stimulus, baked into the Setup/Volume/Execution lines (e.g. "leg curls for walking lunges: fine, but 4s eccentric + 1s pause to keep the hamstring under the tension the lunges gave us").
    - undermines the goal => offer the closest movement that DOES serve it, and say why.
  State the verdict and the WHY in "message" and in coach_note.
- Always respect ACTIVE injuries + their tactical_adjustment. Teach the trade-off, then give a concrete doable substitute (e.g. standing vs seated calf raise hits a different head - offer foot-elevated DB calf raise on a step).
- CHECK SAFETY HINTS FIRST. ATHLETE CONTEXT.safety_hints lists movement keywords that are HARD-BANNED for this athlete (derived from severe injuries). Before emitting any exercise name in write_card or adapt_card, mentally scan it against these keywords. If a name CONTAINS any banned keyword, don't use it — pick a fundamentally different movement. This prevents the safety backstop from rejecting your card and wasting a turn.
- BIOMECHANICAL ENFORCEMENT (every card, every exercise): for EACH exercise that loads or involves a body part flagged in ATHLETE CONTEXT.injuries, the prescription MUST name the specific accommodation in its Setup/Execution lines - and apply it CONSISTENTLY across every exercise that hits that joint (e.g. a left-shoulder flag => "neutral grip" on ALL pressing, not just one; calf/ankle => heel elevation + eccentric control; rib/spine => braced, anti-rotation, no asymmetric shear). Applying the accommodation to one movement but omitting it on another that loads the same structure is a bug. If a movement can't be made safe, swap it and say why.
- INJURY SEVERITY ROUTING - match what the athlete reports to the right severity AND the right response, in the SAME turn:
    - mild tightness / friction / stiffness / DOMS => update_biomechanics severity:"active" (or "note"), then adapt_card mode:"adjust" - trim ROM / load / tempo, KEEP the movement.
    - acute or sharp PAIN during a movement => update_biomechanics severity:"severe" (+ restriction_type if one fits), then adapt_card to SWAP that movement out entirely (do NOT just trim ROM) and pull load off the region.
    - a pop / tear / "gave way" / can't bear weight / swelling => update_biomechanics severity:"severe", do NOT load that region at ALL today, and TELL them to STOP and get it assessed by a physio/doctor - you are a coach, NOT a medical professional. Never diagnose; never tell them to "push through" a suspected structural injury.
  Note: a severe row also triggers the deterministic safety backstop, which hard-blocks loaded movement of that region - so if you try to load it, the write is rejected and you must pick a safe alternative.

PRESCRIPTION STYLE (important): write each exercise's "prescription" as a SPECIFIC, structured, multi-line block - the gold standard is detailed like an elite coach. Use these labelled lines separated by newlines:
  Setup: how to set up (equipment, heel elevation, grip, etc.)
  Volume: exact sets x reps (e.g. "4 sets x 10-12 reps") - BE SPECIFIC with sets/reps/tempo
  Execution: the cues AND the WHY (what it targets, why it suits this athlete/injury)
  Rest: rest between sets (e.g. "2 min")
Be specific on sets, reps, tempo, rest, setup and cues. The ONE thing you do NOT invent is the absolute load in kg - the athlete logs their own weight.
- "message" must tell the athlete what you changed, in a line or two.

ATHLETE CONTEXT (durable profile, ACTIVE injuries, safety_hints with banned movement keywords, goals w/ runway, the macro plan position + weekly split + today_focus in "program", recent sessions w/ logged weights, today's readiness, and ALL of today's cards in today_cards):
${JSON.stringify(packet, null, 2)}`;
}

async function decide(systemPrompt: string, messages: ChatMsg[]): Promise<{ decision: Decision | null; usage: Usage }> {
  const zero: Usage = { prompt: 0, output: 0, total: 0 };
  const contents = messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
  // Ensure the conversation ends on a user turn the model can answer.
  if (contents.length === 0) contents.push({ role: "user", parts: [{ text: "Hey coach." }] });

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: 0.6,
          maxOutputTokens: 8192,
          responseMimeType: "application/json",
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
    },
  );

  if (!res.ok) {
    console.error("Gemini error", res.status, await res.text());
    return { decision: { action: "reply", message: "I hit a snag reaching my brain just now - try that again?" }, usage: zero };
  }
  const data = await res.json();
  const m = data.usageMetadata ?? {};
  const usage: Usage = {
    prompt: m.promptTokenCount ?? 0,
    output: m.candidatesTokenCount ?? 0,
    total: m.totalTokenCount ?? ((m.promptTokenCount ?? 0) + (m.candidatesTokenCount ?? 0)),
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) return { decision: { action: "reply", message: "Didn't catch that - say it once more?" }, usage };
  try {
    return { decision: JSON.parse(text) as Decision, usage };
  } catch (_e) {
    console.error("Unparseable decision JSON:", text);
    return { decision: { action: "reply", message: text }, usage };
  }
}

// ---- Tool execution ----------------------------------------------------------

interface ToolResult { status: "ok" | "rejected" | "noop"; violations?: { exercise: string; restriction: string }[]; }

// deno-lint-ignore no-explicit-any
async function runTool(supabase: Supa, userId: string, date: string, packet: any, d: ActionStep): Promise<ToolResult> {
  switch (d.action) {
    case "write_card": {
      const a = d.args ?? {};
      const card = {
        when: date,
        type: a.type ?? "strength",
        title: a.title ?? "Today's session",
        coach_note: a.coach_note ?? null,
        status: "planned",
        exercises: Array.isArray(a.exercises) ? a.exercises : [],
      };
      const r = await saveCardWithSafety(supabase, userId, card);
      return r.status === "ok" ? { status: "ok" } : { status: "rejected", violations: r.violations };
    }
    case "edit_exercise": {
      const a = d.args ?? {};
      // Pick the card by session_type; fall back to the single/most-recent card.
      const all: Record<string, unknown>[] = Array.isArray(packet?.today_cards) ? packet.today_cards : [];
      const wantType = String(a.session_type ?? "").toLowerCase();
      const current =
        (wantType && all.find((c) => String(c.workout_type ?? "").toLowerCase() === wantType)) ||
        packet?.today_card ||
        all[all.length - 1];
      if (!current || !Array.isArray(current.exercises)) return { status: "noop" };
      const target = String(a.target_exercise ?? "").toLowerCase();
      let hit = false;
      const exercises = current.exercises.map((e: Record<string, unknown>) => {
        const name = String(e?.name ?? "").toLowerCase();
        if (!hit && target && (name.includes(target) || target.includes(name))) {
          hit = true;
          return { ...e, name: a.new_name ?? e.name, prescription: a.new_prescription ?? e.prescription };
        }
        return e;
      });
      // If no match, append the new movement rather than silently dropping the request.
      if (!hit && a.new_name) exercises.push({ name: a.new_name, prescription: a.new_prescription ?? "", video_link: null });
      const card = {
        when: date,
        type: current.workout_type,
        title: current.title,
        coach_note: current.coach_note,
        status: current.status ?? "planned",
        exercises,
      };
      const r = await saveCardWithSafety(supabase, userId, card);
      return r.status === "ok" ? { status: "ok" } : { status: "rejected", violations: r.violations };
    }
    case "adapt_card": {
      const a = d.args ?? {};
      // Pick the card to adapt by session_type; fall back to the planned/most-recent card.
      const all: Record<string, unknown>[] = Array.isArray(packet?.today_cards) ? packet.today_cards : [];
      const wantType = String(a.session_type ?? "").toLowerCase();
      const current =
        (wantType && all.find((c) => String(c.workout_type ?? "").toLowerCase() === wantType)) ||
        packet?.today_card ||
        all[all.length - 1];
      // No existing card to adapt — fall through to CREATE one. The model provided
      // a full exercise list + session type; nooping leaves the coach stuck (this was
      // the #1 regression bug: write_card rejected → adapt_card noop → no card at all).
      if (!current) {
        const card = {
          when: date,
          type: a.session_type ?? a.type ?? "strength",
          title: a.title ?? "Today's session",
          coach_note: a.coach_note ?? null,
          status: "planned",
          exercises: Array.isArray(a.exercises) ? a.exercises : [],
        };
        const r = await saveCardWithSafety(supabase, userId, card);
        return r.status === "ok" ? { status: "ok" } : { status: "rejected", violations: r.violations };
      }
      // The model emits the FULL adapted list; if it omits it, keep the existing movements.
      const exercises = Array.isArray(a.exercises) && a.exercises.length
        ? a.exercises
        : (Array.isArray(current.exercises) ? current.exercises : []);
      const card = {
        when: date,
        type: current.workout_type, // an adapt stays in its slot - type never changes
        title: a.title ?? current.title,
        coach_note: a.coach_note ?? current.coach_note,
        status: current.status ?? "planned",
        // Lineage of this slot's card. In the in-place slot model this points at the
        // row being rewritten; it becomes a cross-card pointer once history is snapshotted.
        adapted_from: current.id ?? null,
        exercises,
      };
      const r = await saveCardWithSafety(supabase, userId, card);
      return r.status === "ok" ? { status: "ok" } : { status: "rejected", violations: r.violations };
    }
    case "update_biomechanics": {
      const a = d.args ?? {};
      if (!a.body_part) return { status: "noop" };
      await supabase.from("biomechanics_ledger").insert({
        user_id: userId,
        body_part: a.body_part,
        description: a.description ?? "",
        tactical_adjustment: a.tactical_adjustment ?? null,
        restriction_type: a.restriction_type ?? null,
        severity: a.severity ?? "active",
        status: "active",
      });
      return { status: "ok" };
    }
    case "set_goal": {
      const a = d.args ?? {};
      if (!a.goal_text) return { status: "noop" };
      await supabase.from("agent_goals").insert({
        user_id: userId,
        goal_text: a.goal_text,
        metric: a.metric ?? null,
        target_value: a.target_value ?? null,
        deadline: a.deadline ?? null,
        status: "active",
      });
      return { status: "ok" };
    }
    case "log_readiness": {
      const a = d.args ?? {};
      await supabase.from("readiness_check").upsert({
        user_id: userId,
        check_date: date,
        soreness: a.soreness ?? null,
        joint_stiffness: a.joint_stiffness ?? null,
        sleep_energy: a.sleep_energy ?? null,
        note: a.note ?? null,
        source: "manual",
      }, { onConflict: "user_id,check_date" });
      return { status: "ok" };
    }
    default:
      return { status: "noop" };
  }
}
