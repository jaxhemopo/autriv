// generate-workout-card — Phase 1 (the first taste of the coach)
// Assembles the context packet, asks the model to WRITE a workout card, runs it
// through the deterministic safety backstop, and persists. If the backstop rejects,
// it regenerates ONCE with the violation fed back (the forced-regeneration loop, spec §5).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { assembleContextPacket, saveCardWithSafety, type ContextPacket, type Violation } from "../_shared/coach.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");

// Session writing is the reasoning-heavy job — should be the strong tier (spec §7).
// gemini-2.0-flash-exp was retired by Google; gemini-2.5-flash is the current GA flash tier.
// Swap to a stronger model (e.g. gemini-3.x) when the coaching-quality A/B calls for it.
const MODEL = "gemini-2.5-flash";
const MAX_ATTEMPTS = 2;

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
    const focus: string | undefined = body?.focus;          // optional hint ("lower body", "30 min")
    const constraints: string | undefined = body?.constraints; // optional ("only dumbbells", "tight hips")

    const packet = await assembleContextPacket(supabase, user.id, date);

    let lastViolations: Violation[] | null = null;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const prompt = buildPrompt(packet, date, focus, constraints, lastViolations);
      const card = await callModel(prompt);
      if (!card) return json({ error: "Model did not return a valid card" }, 502);
      card.when = date; // enforce the requested date regardless of model output

      const result = await saveCardWithSafety(supabase, user.id, card);
      if (result.status === "ok") {
        return json({ status: "ok", card_id: result.card_id, card: { ...card, exercises: result.exercises } }, 200);
      }
      lastViolations = result.violations; // rejected — feed back and regenerate
    }

    return json({
      status: "rejected",
      violations: lastViolations,
      note: "Safety backstop rejected the card after regeneration. Review the active severe restriction.",
    }, 200);
  } catch (error) {
    console.error("generate-workout-card error:", error);
    return json({ error: (error as Error).message || "Internal server error" }, 500);
  }
});

function buildPrompt(
  packet: ContextPacket,
  date: string,
  focus: string | undefined,
  constraints: string | undefined,
  lastViolations: Violation[] | null,
): string {
  const retry = lastViolations?.length
    ? `\n\nIMPORTANT — your previous attempt was REJECTED by the safety system for these movements: ${
        lastViolations.map((v) => `"${v.exercise}" (violates ${v.restriction})`).join(", ")
      }. Regenerate the session avoiding those movements and any close variants entirely.`
    : "";

  return `You are an elite strength & conditioning coach writing a single training session for ${date}.

Here is the athlete's context (their durable profile, ACTIVE injuries, goals, recent sessions with logged weights, and today's readiness). Reason over it like a real coach.

CONTEXT:
${JSON.stringify(packet, null, 2)}

${focus ? `Requested focus: ${focus}\n` : ""}${constraints ? `Constraints today: ${constraints}\n` : ""}
RULES:
- NEVER prescribe a movement that loads or aggravates an ACTIVE injury. Respect every injury card and its tactical_adjustment.
- Adapt to readiness: poor sleep/high soreness => lower volume/intensity, bias control and quality.
- Prescriptions are QUALITATIVE, not exact numbers: e.g. "3x8-10, controlled, 3s eccentric, leave 2 in reserve". Do not invent precise loads.
- coach_note is ONE short line explaining WHY today looks the way it does.
- Pick movements from your own knowledge (good movement quality, stabilising and mobility work where useful). You are not limited to any fixed exercise list.${retry}

Return ONLY valid JSON in exactly this shape (no markdown, no commentary):
{
  "type": "strength | mobility | rehab-prehab | conditioning",
  "title": "short session title",
  "coach_note": "one line on why today looks like this",
  "status": "planned",
  "exercises": [
    { "name": "exercise name", "prescription": "qualitative prescription with cues", "video_link": null }
  ]
}`;
}

// deno-lint-ignore no-explicit-any
async function callModel(prompt: string): Promise<any | null> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 8192,
          responseMimeType: "application/json",
          // gemini-2.5-flash is a thinking model; left on, "thinking" eats the
          // output budget and truncates the JSON. Disable it for deterministic cards.
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
    },
  );

  if (!res.ok) {
    console.error("Gemini error", res.status, await res.text());
    return null;
  }
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (_e) {
    console.error("Failed to parse model JSON:", text);
    return null;
  }
}
