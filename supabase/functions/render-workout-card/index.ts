// render-workout-card — Phase 0 tool foundation
// Creates/replaces today's workout card in agent_workout_cards.
// Every card passes the deterministic safety backstop before persist (see _shared/coach.ts).
// On a severe-restriction hit it REJECTS (caller regenerates); it never silently edits.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { saveCardWithSafety } from "../_shared/coach.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Missing authorization header" }, 401);

    const token = authHeader.replace("Bearer ", "");
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    const card = await req.json().catch(() => null);
    if (!card || typeof card !== "object") {
      return json({ error: "Request body must be a WorkoutCard object" }, 400);
    }
    if (!Array.isArray(card.exercises) || card.exercises.length === 0) {
      return json({ error: "Card must contain at least one exercise" }, 400);
    }

    const result = await saveCardWithSafety(supabase, user.id, card);
    return json(result, 200);
  } catch (error) {
    console.error("render-workout-card error:", error);
    return json({ error: (error as Error).message || "Internal server error" }, 500);
  }
});
