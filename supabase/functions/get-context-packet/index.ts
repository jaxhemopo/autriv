// get-context-packet — Phase 0 tool foundation
// Read-only assembly of the bounded context packet the coach reasons over.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { assembleContextPacket } from "../_shared/coach.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Missing authorization header" }, 401);

    const token = authHeader.replace("Bearer ", "");
    // Service-role client bypasses RLS — assembly is scoped by user.id manually.
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const date: string = body?.date || new Date().toISOString().slice(0, 10);

    const packet = await assembleContextPacket(supabase, user.id, date);
    return json(packet, 200);
  } catch (error) {
    console.error("get-context-packet error:", error);
    return json({ error: (error as Error).message || "Internal server error" }, 500);
  }
});
