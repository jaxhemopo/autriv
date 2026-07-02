// check-budget-alerts-v2 — M-020 wiring: v2 wrapper around the MV-first RPC
//                            + M-028 closure: v1/v2 row-count divergence logging
//
// Admin tool: fires idempotent per-user weekly budget alerts via the
// MV-first RPC and returns the current alert state for the rolling
// 7-day window. The MV-first path is the O(1) fast lane; live aggregation
// is the cold-start fallback when the MV is empty.
//
// This function is a PURE ADDITIVE companion to check-budget-alerts (v1).
// v1 continues to call fire_weekly_budget_alerts (live aggregation). v2
// calls fire_weekly_budget_alerts_v2 (MV-first with fallback). The two
// are byte-for-byte identical except for the RPC name; v1 is untouched.
//
// M-028 — v1/v2 row-count divergence logging:
//   After firing v2, this function ALSO fires v1 (in a try/catch so a v1
//   error never breaks the v2 response) and logs a single comparison line:
//
//     [check-budget-alerts-v2] v1_count=X v2_count=Y divergence=Z
//
//   where Z = v2_count - v1_count (signed; positive = v2 sees more users
//   over the threshold than v1, negative = fewer). The two counts are
//   also surfaced in the JSON response under `v1_count` + `v2_count` +
//   `divergence`. This makes divergence visible in Supabase logs (and in
//   any caller parsing the response) the moment Jackson flips the
//   canonical firing function from v1 to v2, without needing a separate
//   A/B test cycle.
//
//   Why parallel v1 call is safe:
//     - Both v1 and v2 RPCs are idempotent (ON CONFLICT DO NOTHING on
//       the (user_id, week_start) PK), so calling both is safe — the
//       second call sees all rows already inserted by the first.
//     - v1 only ever inserts MISSING rows (the PK prevents duplicate
//       inserts), so re-firing v1 is a no-op once v2's set is complete.
//     - v1's count tracks "live aggregation" — same semantics as today.
//     - Doubles the RPC cost per call on the v2 path; acceptable because
//       the v2 path is admin-only and called at most a few times per
//       week. If Jackson ever fires v2 in a tight loop, the cost is
//       still bounded by the RPC's index lookup speed (~ms per call).
//
// Why a separate function (not a refactor of v1):
//   Hard constraint: "never remove or refactor existing production code
//   paths. New code goes in alongside." v1 is a production code path;
//   v2 sits alongside it as the candidate replacement. A future cycle
//   (with Jackson sign-off) can flip the canonical firing function from
//   v1 to v2 by either:
//     (a) renaming check-budget-alerts → check-budget-alerts-legacy
//         (or vice versa) at the routing layer, or
//     (b) making v1 a one-line alias for v2 inside the same function,
//     (c) updating any cron / dashboard to call the v2 function name.
//
// HTTP surface:
//   POST /check-budget-alerts-v2
//   Headers: Authorization: Bearer <user-jwt>     (admin only)
//   Body: { threshold?: number }                  (optional, default 5_000_000)
//
// Response (200): same shape as v1 — see check-budget-alerts/index.ts.
// Notification design, auth posture, and the deploy-order notes are also
// inherited from v1 — see that file for the full prose.
//
// Schema is purely additive: zero existing tables, columns, constraints,
// policies, or stored procedures are touched. The MV was shipped in
// 20260702_coach_usage_user_rolling_7d_mv.sql; the v2 RPC was shipped in
// 20260702_coach_usage_mv_wired_v2.sql. Both are independent of v1.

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

    // Call the v2 RPC. MV-first with live fallback when MV is empty.
    // Returns the same row shape as v1 — identical response parsing.
    const { data: rows, error: rpcError } = await supabase.rpc(
      "fire_weekly_budget_alerts_v2",
      { p_threshold_tokens: threshold },
    );

    if (rpcError) {
      console.error("[check-budget-alerts-v2] RPC error:", rpcError);
      return json({ error: "Failed to fire budget alerts", detail: rpcError.message }, 500);
    }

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

    // M-028: also fire v1 in parallel and compare row counts. v1 errors
    // must NOT break the v2 response — the v2 alerts above are the
    // authoritative payload; divergence is observational only.
    let v1Count: number | null = null;
    let v1Error: string | null = null;
    try {
      const { data: v1Rows, error: v1RpcError } = await supabase.rpc(
        "fire_weekly_budget_alerts",
        { p_threshold_tokens: threshold },
      );
      if (v1RpcError) {
        v1Error = v1RpcError.message;
        console.warn(
          `[check-budget-alerts-v2] v1 RPC error (non-fatal): ${v1RpcError.message}`,
        );
      } else {
        v1Count = (v1Rows ?? []).length;
      }
    } catch (e) {
      v1Error = (e as Error)?.message ?? "unknown";
      console.warn(
        `[check-budget-alerts-v2] v1 unexpected error (non-fatal): ${v1Error}`,
      );
    }

    const v2Count = alerts.length;
    const divergence = v1Count === null ? null : v2Count - v1Count;

    // Single comparison line — grep-friendly. Format:
    //   v1_count=X v2_count=Y divergence=Z
    // where Z is signed (v2 - v1); "NA" when v1 was unavailable.
    const divergenceLabel = divergence === null ? "NA" : String(divergence);
    const v1CountLabel = v1Count === null ? "ERROR" : String(v1Count);
    console.log(
      `[check-budget-alerts-v2] threshold=${threshold} week_start=${weekStart} v1_count=${v1CountLabel} v2_count=${v2Count} divergence=${divergenceLabel} (MV-first; fallback when MV empty)`,
    );

    return json(
      {
        threshold_tokens: threshold,
        week_start: weekStart,
        alerts,
        count: alerts.length,
        // M-028: surface the divergence so JSON-parsing callers (Jackson's
        // dashboard, future A/B tooling) can read it without scraping logs.
        v1_count: v1Count,
        v2_count: v2Count,
        divergence,
        v1_error: v1Error,
      },
      200,
    );
  } catch (error) {
    console.error("[check-budget-alerts-v2] unhandled error:", error);
    return json({ error: (error as Error).message || "Internal server error" }, 500);
  }
});
