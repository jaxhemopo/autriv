// check-budget-alerts — B-014: Per-user weekly token budget + alert
//
// Admin tool: fires idempotent per-user weekly budget alerts and returns
// the current alert state for the rolling 7-day window. Read-only monitor;
// never touches coach_usage_log, never touches production coach-chat code.
//
// Two layers, both purely additive:
//   1. SQL side: public.fire_weekly_budget_alerts(threshold bigint) RPC.
//      Idempotent via PK (user_id, week_start); ON CONFLICT DO NOTHING.
//      Migration: supabase/migrations/20260702_coach_budget_alerts.sql.
//   2. This edge function: thin wrapper around the RPC. Accepts an optional
//      threshold override, calls the RPC, returns the current alert state.
//
// HTTP surface:
//   POST /check-budget-alerts
//   Headers: Authorization: Bearer <user-jwt>     (admin only)
//   Body: { threshold?: number }                  (optional, default 5_000_000)
//
// Response (200):
//   {
//     threshold_tokens: number,
//     week_start: string (ISO date),
//     alerts: [
//       {
//         user_id: string,
//         week_start: string,
//         threshold_tokens: number,
//         total_tokens: number,
//         estimated_cost_usd: number,
//         fired_at: string (ISO timestamp)
//       }, ...
//     ],
//     count: number
//   }
//
// Notification design:
//   This cycle returns alerts as JSON + logs them to console. A future cycle
//   (with Jackson's sign-off + a destination URL) can wire the alerts to a
//   webhook / Slack / email. The SQL-side structure is already in place —
//   the firing is decoupled from notification delivery.
//
// Authorization:
//   Service-role client is used (the RPC writes to a service-role-only
//   table). The Authorization header is still required and validated to
//   gate access to a real authenticated user. Only admins should call
//   this. Role-gate (M-019) checks user.app_metadata.role === 'admin'.
//
// Schema is purely additive: zero existing tables, columns, constraints,
// policies, or stored procedures are touched.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const DEFAULT_THRESHOLD_TOKENS = 5_000_000;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Missing authorization header" }, 401);

    const token = authHeader.replace("Bearer ", "");
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

    // Validate the caller's JWT — a real authenticated user is required.
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    // Admin role-gate (M-019): require caller to have admin role in JWT.
    // Supabase stores the role claim in user.app_metadata.role.
    // If Jackson's account doesn't have role='admin' set in the JWT, update it via:
    //   supabase.auth.admin.updateUserById(id, { app_metadata: { role: 'admin' } })
    // or via the Supabase dashboard → Authentication → Users → edit metadata.
    const isAdmin = (user.app_metadata as Record<string, unknown>)?.role === 'admin';
    if (!isAdmin) return json({ error: "Forbidden: admin only" }, 403);

    const body = await req.json().catch(() => ({}));
    const threshold = Number.isFinite(body?.threshold)
      ? Math.max(0, Math.floor(body.threshold))
      : DEFAULT_THRESHOLD_TOKENS;

    // Call the RPC. Returns the full set of alerts for the current week
    // (both newly-fired and pre-existing).
    const { data: rows, error: rpcError } = await supabase.rpc(
      "fire_weekly_budget_alerts",
      { p_threshold_tokens: threshold },
    );

    if (rpcError) {
      console.error("[check-budget-alerts] RPC error:", rpcError);
      return json({ error: "Failed to fire budget alerts", detail: rpcError.message }, 500);
    }

    // Normalize the rows. Supabase RPC returns rows as plain objects;
    // the column types come back as the SQL types (numeric → string for
    // some Postgres clients, but @supabase/supabase-js v2 returns them
    // as numbers for numeric columns). We pass through and trust the
    // server-side contract.
    const alerts = (rows ?? []).map((r: Record<string, unknown>) => ({
      user_id: r.user_id,
      week_start: r.week_start,
      threshold_tokens: Number(r.threshold_tokens),
      total_tokens: Number(r.total_tokens),
      estimated_cost_usd: Number(r.estimated_cost_usd),
      fired_at: r.fired_at,
    }));

    const weekStart = alerts[0]?.week_start
      ?? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    console.log(
      `[check-budget-alerts] threshold=${threshold} week_start=${weekStart} count=${alerts.length}`,
    );

    return json(
      {
        threshold_tokens: threshold,
        week_start: weekStart,
        alerts,
        count: alerts.length,
      },
      200,
    );
  } catch (error) {
    console.error("[check-budget-alerts] unhandled error:", error);
    return json({ error: (error as Error).message || "Internal server error" }, 500);
  }
});