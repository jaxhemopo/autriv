// onboarding-intake — the conversational-intake host (T14, Phase 2 brief).
// Spec: titan-brief-memory-map.md §T14, docs/onboarding-context-capture.md §4–5,
// extractor: _shared/intake.ts (T8), memory writes: _shared/memory_write.ts (T9).
//
// Fire-and-forget invoke from OnboardingScreen step 7:
//   POST { user_id: string, text: string, dry_run?: boolean }
//
// Pipeline:
//   1. validate → skip-shaped text noops without a model call
//   2. buildIntakePrompt + one Flash-Lite call (llmResolveAliases fetch pattern)
//   3. parseIntakeResponse (T8 parser) → buildIntakeWrites
//   4. writes, each independently null-safe (warn + continue, never block):
//        a. user_profiles ← movement_dislikes / motivation_text / onboarding_tags
//        b. biomechanics_ledger ← injury-shaped 'constraint' memories
//        c. agent_coach_memories ← every memory row, via applyRemember
//           (dedupe + eviction), stamped source='onboarding'
//
// Every failure path returns 200-with-noop: onboarding is already complete by
// the time this runs; a noop here never blocks the athlete. Never throw.
//
// Dry-run (no writes, decisions logged): ?dry_run=1 or { dry_run: true }.
//
// Who can call: server-to-server / authed client, fire-and-forget. The
// Authorization header must be present (any non-empty value; the caller is the
// just-onboarded session). DB writes use SUPABASE_SERVICE_ROLE_KEY.
//
// NOT deployed in this cycle (T14 build-only — deploy is a Jax action):
//   supabase functions deploy onboarding-intake --project-ref obxooyvmaxyypvdnqpgd

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import {
  buildIntakePrompt,
  buildIntakeWrites,
  parseIntakeResponse,
} from "../_shared/intake.ts";
import { applyRemember } from "../_shared/memory_write.ts";
import {
  buildProfileUpdate,
  extractInjuryFromConstraint,
  getUrlDryRun,
  isSkipText,
  normalizeIntakeText,
  resolveDryRun,
  validateIntakeBody,
} from "./pure.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

// Flash-Lite, JSON mode, temperature 0, thinking off — mirrors
// callMemoryModel (_shared/memory_write.ts) / llmResolveAliases (coach.ts:914).
const INTAKE_MODEL = "gemini-2.5-flash-lite";

async function callIntakeModel(
  system: string,
  user: string,
): Promise<string | null> {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${INTAKE_MODEL}:generateContent?key=${key}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 1024,
            responseMimeType: "application/json",
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      },
    );
    if (!res.ok) {
      console.error("[onboarding-intake] model error", res.status, await res.text());
      return null;
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === "string" ? text : null;
  } catch (err) {
    console.error("[onboarding-intake] model threw", err);
    return null;
  }
}

// ── Entrypoint ────────────────────────────────────────────────────────────────

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Missing authorization header" }, 401);

  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    console.error("[onboarding-intake] missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    return noop("server misconfigured");
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return noop("invalid JSON body");
  }

  const validationError = validateIntakeBody(body);
  if (validationError) {
    console.warn("[onboarding-intake] validation failed:", validationError);
    return noop(validationError);
  }

  const b = body as { user_id: string; text?: string; dry_run?: boolean };

  // ── Auth hardening (strong-model review, 2026-07-05) ──────────────────────
  // The body's user_id must belong to the caller. Without this check, ANY
  // authed user (or anyone, if deployed --no-verify-jwt) could write memories
  // and profile fields for an arbitrary user_id — cross-user pollution of the
  // coach's memory. Two accepted callers:
  //   1. The just-onboarded athlete (supabase.functions.invoke sends their
  //      JWT): resolve it and require user.id === body.user_id.
  //   2. Server-to-server with the service-role key itself: trusted as-is.
  const bearer = authHeader.replace("Bearer ", "").trim();
  if (bearer !== SUPABASE_SERVICE_KEY) {
    const authClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    const { data: { user: caller }, error: callerErr } = await authClient.auth.getUser(bearer);
    if (callerErr || !caller) return json({ error: "Unauthorized" }, 401);
    if (caller.id !== b.user_id) {
      console.warn(`[onboarding-intake] user_id mismatch: jwt=${caller.id} body=${b.user_id}`);
      return json({ error: "Forbidden: user_id does not match caller" }, 403);
    }
  }
  const text = normalizeIntakeText(b.text);
  if (isSkipText(text)) {
    // Nothing to extract — the most common shape after Skip-button taps that
    // still fire the invoke, and worth zero model calls.
    return noop("skip-shaped text, nothing to extract");
  }

  const dryRun = resolveDryRun(b.dry_run, getUrlDryRun(req.url));

  // ── 1. Extract ────────────────────────────────────────────────────────────
  const { system, user } = buildIntakePrompt(text);
  const raw = await callIntakeModel(system, user);
  if (raw === null) return noop("model unavailable");

  const parsed = parseIntakeResponse(raw);
  if (!parsed.ok) {
    console.warn("[onboarding-intake] parse failed:", parsed.error);
    return noop(`parse failed: ${parsed.error}`);
  }

  const writes = buildIntakeWrites(parsed.result);
  const nowIso = new Date().toISOString();
  const profileUpdate = buildProfileUpdate(writes, nowIso);
  const injuries = writes.memories
    .filter((m) => m.category === "constraint")
    .map((m) => extractInjuryFromConstraint(m.content))
    .filter((x): x is { body_part: string; description: string } => x !== null);

  if (dryRun) {
    return json({
      status: "dry_run",
      profile_update: profileUpdate,
      injuries,
      memories: writes.memories,
    }, 200);
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

  // ── 2a. user_profiles (null-safe: columns may not exist — warn + continue) ─
  let profileUpdated = false;
  if (profileUpdate) {
    try {
      const { error } = await supabase
        .from("user_profiles")
        .update(profileUpdate)
        .eq("user_id", b.user_id);
      if (error) {
        console.warn("[onboarding-intake] profile update warning:", error.message);
      } else {
        profileUpdated = true;
      }
    } catch (err) {
      console.warn("[onboarding-intake] profile update threw:", err instanceof Error ? err.message : String(err));
    }
  }

  // ── 2b. biomechanics_ledger (injury-shaped constraints; severity mirrors
  //        the step-6 write path in OnboardingScreen.js) ─────────────────────
  let injuriesWritten = 0;
  for (const inj of injuries) {
    try {
      const { error } = await supabase.from("biomechanics_ledger").insert({
        user_id: b.user_id,
        body_part: inj.body_part,
        description: inj.description,
        severity: "active", // FIX: "moderate" violates the severity CHECK (note|active|severe) — inserts silently failed
        status: "active",
      });
      if (error) {
        console.warn("[onboarding-intake] injury insert warning:", error.message);
      } else {
        injuriesWritten++;
      }
    } catch (err) {
      console.warn("[onboarding-intake] injury insert threw:", err instanceof Error ? err.message : String(err));
    }
  }

  // ── 2c. agent_coach_memories via applyRemember (dedupe + 40-cap eviction).
  //        Sequential on purpose: each dedupe call must see the prior insert. ─
  const memoryResults: { category: string; ok: boolean; action?: string }[] = [];
  for (const m of writes.memories) {
    try {
      const res = await applyRemember(
        supabase,
        b.user_id,
        { category: m.category, content: m.content, salience: m.salience },
        undefined,
        { source: "onboarding" },
      );
      memoryResults.push(res.ok ? { category: m.category, ok: true, action: res.action } : { category: m.category, ok: false });
      if (!res.ok) console.warn("[onboarding-intake] applyRemember failed:", res.reason);
    } catch (err) {
      console.warn("[onboarding-intake] applyRemember threw:", err instanceof Error ? err.message : String(err));
      memoryResults.push({ category: m.category, ok: false });
    }
  }

  return json({
    status: "ok",
    profile_updated: profileUpdated,
    injuries_written: injuriesWritten,
    memories: memoryResults,
  }, 200);
});

// ── 200-noop helper (fire-and-forget contract) ───────────────────────────────

function noop(reason: string) {
  return json({
    status: "noop",
    reason,
    profile_updated: false,
    injuries_written: 0,
    memories: [],
  }, 200);
}
