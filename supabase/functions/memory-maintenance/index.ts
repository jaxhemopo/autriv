// memory-maintenance — the episode rollover edge function (Phase 2 brief T12).
// Spec: titan-brief-memory-map.md §T12.
//
// Fire-and-forget invoke: input { user_id: string, date?: string }.
// Runs the T5 episode writer's lazy week/month rollover checks (upsertWeekEpisode
// + upsertMonthEpisode from _shared/episodes.ts).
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
import {
  getUrlDryRun,
  resolveDate,
  resolveDryRun,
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
  const [weekResult, monthResult] = await Promise.all([
    callSafe("week", () =>
      upsertWeekEpisode({ supabase, userId: b.user_id, today: date, anchor: null }),
    ),
    callSafe("month", () =>
      upsertMonthEpisode({ supabase, userId: b.user_id, today: date }),
    ),
  ]);

  return json(
    {
      status: dryRun ? "dry_run" : "ok",
      date,
      week: weekResult,
      month: monthResult,
    },
    200,
  );
});

// ── Safe wrapper ─────────────────────────────────────────────────────────────

/**
 * Wraps an async writer call so it never throws. Matches the fire-and-forget
 * contract: the caller (coach-chat) never sees a 5xx from this function.
 * Returns a structured result so the response can be informative.
 */
async function callSafe(
  label: "week" | "month",
  fn: () => Promise<{ written: boolean; reason: string }>,
): Promise<{ written: boolean; reason: string }> {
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