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
import { foldLoggedIntoState, type ExerciseState } from "../_shared/exercise_state.ts";
import {
  buildConsolidatePrompt,
  CONSOLIDATE_MIN_ACTIVE_ROWS,
  parseConsolidateResponse,
  type LedgerRowForReview,
} from "../_shared/ledger_consolidate.ts";
import { callMemoryModel } from "../_shared/memory_write.ts";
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

  // ── Auth hardening (2026-07-05, mirrors onboarding-intake) ────────────────
  // Two accepted callers: coach-chat server-to-server with the service key,
  // or a signed-in client whose JWT must match body.user_id. Without this,
  // any non-empty header could trigger maintenance for arbitrary user_ids
  // (compute abuse; derived writes stay own-data so no leak — still wrong).
  const bearer = authHeader.replace("Bearer ", "").trim();
  if (bearer !== SUPABASE_SERVICE_KEY) {
    const authClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    const { data: { user: caller }, error: callerErr } = await authClient.auth.getUser(bearer);
    if (callerErr || !caller) return json({ error: "Unauthorized" }, 401);
    if (caller.id !== b.user_id) {
      console.warn(`[memory-maintenance] user_id mismatch: jwt=${caller.id} body=${b.user_id}`);
      return json({ error: "Forbidden: user_id does not match caller" }, 403);
    }
  }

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
  const [weekResult, monthResult, foldResult] = await Promise.all([
    callSafe("week", () =>
      upsertWeekEpisode({ supabase, userId: b.user_id, today: date, anchor: null }),
    ),
    callSafe("month", () =>
      upsertMonthEpisode({ supabase, userId: b.user_id, today: date }),
    ),
    callSafe("fold", () => foldRecentLoggedCards(supabase, b.user_id, date, dryRun)),
  ]);
  const consolidateResult = await callSafe("consolidate", () =>
    consolidateLedger(supabase, b.user_id, date, dryRun),
  );

  return json(
    {
      status: dryRun ? "dry_run" : "ok",
      date,
      week: weekResult,
      month: monthResult,
      fold: foldResult,
      consolidate: consolidateResult,
    },
    200,
  );
});

// ── Ledger consolidation (2026-07-05) ────────────────────────────────────────
// Near-duplicate + stale-transient cleanup for biomechanics_ledger. Runs only
// when the athlete's non-severe active rows exceed the threshold (cheap gate,
// no model call otherwise). SEVERE rows are never shown to the model and never
// auto-resolved — deterministic safety floor lives in parseConsolidateResponse.
// deno-lint-ignore no-explicit-any
async function consolidateLedger(supabase: any, userId: string, date: string, dryRun: boolean) {
  const { data: rows, error } = await supabase
    .from("biomechanics_ledger")
    .select("id, body_part, severity, restriction_type, description, created_at")
    .eq("user_id", userId)
    .eq("status", "active")
    .neq("severity", "severe");
  if (error) return { resolved: 0, reason: error.message };
  if ((rows?.length ?? 0) < CONSOLIDATE_MIN_ACTIVE_ROWS) {
    return { resolved: 0, reason: "under_threshold" };
  }

  const todayMs = Date.parse(`${date}T00:00:00Z`);
  const review: LedgerRowForReview[] = (rows as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    body_part: String(r.body_part ?? ""),
    severity: String(r.severity ?? "active"),
    restriction_type: (r.restriction_type as string) ?? null,
    description: String(r.description ?? ""),
    age_days: Math.max(0, Math.floor((todayMs - Date.parse(String(r.created_at))) / 86400000)),
  }));

  const { system, user } = buildConsolidatePrompt(review);
  const raw = await callMemoryModel(system, user);
  if (raw === null) return { resolved: 0, reason: "model_call_failed" };

  const toResolve = parseConsolidateResponse(raw, review);
  if (toResolve.length === 0) return { resolved: 0, reason: "nothing_qualified" };

  if (!dryRun) {
    const { error: updErr } = await supabase
      .from("biomechanics_ledger")
      .update({ status: "resolved" })
      .eq("user_id", userId)
      .in("id", toResolve);
    if (updErr) return { resolved: 0, reason: updErr.message };
  }
  return { resolved: toResolve.length };
}

// ── Exercise-state fold (M2 wiring — added 2026-07-05) ──────────────────────
// foldLoggedIntoState (T1) was built and tested but never CALLED — logged
// weights reached the card jsonb and stopped there; agent_exercise_state
// stayed empty and the coach kept re-deriving progress from raw cards. This
// pass folds the last 3 days of cards (any status — athletes log as they go
// without hitting "done") into per-exercise derived state. Safe to run every
// turn: the fold is same-day idempotent by design (branch 2 of the helper).
// deno-lint-ignore no-explicit-any
async function foldRecentLoggedCards(supabase: any, userId: string, date: string, dryRun: boolean) {
  const sinceMs = Date.parse(`${date}T00:00:00Z`) - 2 * 86400000;
  if (Number.isNaN(sinceMs)) return { folded: 0, reason: "bad date" };
  const since = new Date(sinceMs).toISOString().slice(0, 10);

  const { data: cards, error } = await supabase
    .from("agent_workout_cards")
    .select("card_date, exercises")
    .eq("user_id", userId)
    .gte("card_date", since)
    .lte("card_date", date);
  if (error) return { folded: 0, reason: error.message };

  let folded = 0;
  for (const c of cards ?? []) {
    if (!Array.isArray(c.exercises)) continue;
    for (const e of c.exercises as Record<string, unknown>[]) {
      const logged = e?.logged;
      const cid = typeof e?.canonical_id === "string" ? e.canonical_id : null;
      if (logged == null || logged === "" || !cid) continue;

      const { data: prevRow } = await supabase
        .from("agent_exercise_state")
        .select("last_logged, prev_logged, best_logged, sessions_count, last_seen_date, display_name")
        .eq("user_id", userId)
        .eq("canonical_id", cid)
        .maybeSingle();

      const next = foldLoggedIntoState(
        (prevRow ?? null) as ExerciseState | null,
        logged,
        String(e?.name ?? ""),
        String(c.card_date),
      );
      if (!dryRun) {
        await supabase.from("agent_exercise_state").upsert({
          user_id: userId,
          canonical_id: cid,
          ...next,
          updated_at: new Date().toISOString(),
        }, { onConflict: "user_id,canonical_id" });
      }
      folded += 1;
    }
  }
  return { folded };
}

// ── Safe wrapper ─────────────────────────────────────────────────────────────

/**
 * Wraps an async writer call so it never throws. Matches the fire-and-forget
 * contract: the caller (coach-chat) never sees a 5xx from this function.
 * Returns a structured result so the response can be informative.
 */
async function callSafe<T extends Record<string, unknown>>(
  label: "week" | "month" | "fold" | "consolidate",
  fn: () => Promise<T>,
): Promise<T | { written: boolean; reason: string }> {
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