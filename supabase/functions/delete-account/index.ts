// delete-account — full account deletion (Apple App Review 5.1.1(v)).
//
// POST, no body trusted: the ONLY identity input is the caller's JWT. The
// function resolves the caller via auth.getUser, deletes their rows from every
// user-keyed public table, then deletes the auth user itself via the Admin API
// (the client cannot do this — hence this function).
//
// Ordering contract:
//   1. Table wipes run first, each individually try/caught — a missing table
//      or per-table error is logged and skipped, never aborts the deletion.
//   2. auth.admin.deleteUser runs LAST. If it fails we return 500 so the
//      client does NOT sign out pretending the account is gone.
//
// Who can call: a signed-in client with their own JWT. DB writes use
// SUPABASE_SERVICE_ROLE_KEY (service-role access) so RLS can't leave orphans.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

// Every user-keyed table in public, deleted by user_id. Order is roughly
// child-before-parent but nothing here has cross-table FK cascades we rely on.
// workout_folder_items is handled separately (keyed by folder_id, not user_id).
const USER_KEYED_TABLES = [
  "biomechanics_ledger",
  "readiness_check",
  "agent_workout_cards",
  "agent_goals",
  "agent_program_state",
  "agent_coach_memories",
  "agent_exercise_state",
  "agent_episodes",
  "coach_usage_log",
  "coach_usage_log_archive",
  "coach_budget_alerts",
  "usage_limits",
  "meal_history",
  "nutrition_targets",
  "bodyweights",
  "body_part_tracking",
  "training_sessions",
  "user_created_workouts",
  "user_favorite_workouts",
  "user_planned_workouts",
  "workout_folders",
  "user_achievements",
  "weekly_reviews",
  "user_profiles",
  "users",
];

// ── Entrypoint ────────────────────────────────────────────────────────────────

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Missing authorization header" }, 401);
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    console.error("[delete-account] missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    return json({ error: "deletion failed" }, 500);
  }

  // Resolve the caller from the JWT — no body fields are trusted (or read).
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
  const bearer = authHeader.replace("Bearer ", "").trim();
  const { data: { user: caller }, error: callerErr } = await admin.auth.getUser(bearer);
  if (callerErr || !caller) return json({ error: "Unauthorized" }, 401);
  const callerId = caller.id;

  console.log("[delete-account] deletion requested by user:", callerId);

  // ── 1. workout_folder_items (keyed via folder ownership, delete first) ─────
  await deleteSafe("workout_folder_items", async () => {
    const { data: folders, error: folderErr } = await admin
      .from("workout_folders")
      .select("id")
      .eq("user_id", callerId);
    if (folderErr) throw folderErr;
    const folderIds = (folders ?? []).map((f: { id: string }) => f.id);
    if (folderIds.length === 0) return;
    const { error } = await admin.from("workout_folder_items").delete().in("folder_id", folderIds);
    if (error) throw error;
  });

  // ── 2. Every user_id-keyed table ───────────────────────────────────────────
  for (const table of USER_KEYED_TABLES) {
    await deleteSafe(table, async () => {
      const { error } = await admin.from(table).delete().eq("user_id", callerId);
      if (error) throw error;
    });
  }

  // ── 3. The auth user itself — LAST, and a failure here is a real 500 ───────
  // (the client must not sign out claiming success if the account still exists).
  try {
    const { error: deleteUserErr } = await admin.auth.admin.deleteUser(callerId);
    if (deleteUserErr) throw deleteUserErr;
  } catch (err) {
    console.error("[delete-account] auth.admin.deleteUser failed:", (err as Error).message);
    return json({ error: "deletion failed" }, 500);
  }

  console.log("[delete-account] account deleted:", callerId);
  return json({ status: "deleted" }, 200);
});

// ── Safe per-table delete ─────────────────────────────────────────────────────

/**
 * Runs one table wipe and never throws. A missing table (env drift between
 * environments) or a per-table RLS/FK error is logged and skipped — the rest
 * of the deletion must still proceed.
 */
async function deleteSafe(table: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.warn(`[delete-account] delete from ${table} failed (continuing):`, (err as Error).message);
  }
}
