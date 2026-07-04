// Memory write-path — Supabase-coupled.
//
// Wraps the pure decision logic in `memory_dedupe.ts` with:
//   - Supabase reads (fetch existing rows)
//   - Flash-Lite model call (dedupe check)
//   - Supabase writes (insert / update / delete on match/evict)
//
// Fire-and-forget contract (matches resolve-exercise-demo / episode writer):
// every failure path returns a structured result — never throws into the caller.
// The model call is hygiene, not correctness; failures degrade to insert-without-dedupe.

import {
  bumpSalience,
  buildMemoryDedupePrompt,
  decideRememberAction,
  parseDedupeResponse,
  MEMORY_ACTIVE_CAP,
  type RememberCandidate,
} from "./memory_dedupe.ts";

// ── Types ────────────────────────────────────────────────────────────────────

// deno-lint-ignore no-explicit-any
export type MemoryWriteSupa = ReturnType<any>["supabase"] extends Function
  ? ReturnType<any>["supabase"]
  : ReturnType<any>;

// Mirrors the agent_coach_memories `source` CHECK constraint
// (20260702_agent_coach_memories.sql): the writable subset for this module.
export type MemorySource = "onboarding" | "conversation" | "inferred" | "user_edit";

export interface RememberInput {
  category: string;
  content: string;
  salience: number;
}

export interface ReviseInput {
  id: string;
  content?: string;
  status?: string;
}

export type RememberResult =
  | { ok: true; action: "match" | "insert" | "evict"; rowId: string }
  | { ok: false; reason: string };

export type ReviseResult =
  | { ok: true; id: string }
  | { ok: false; reason: string };

// ── Flash-Lite model caller ──────────────────────────────────────────────────

const MEMORY_MODEL = "gemini-2.5-flash-lite";

/**
 * Fire one Flash-Lite call for the memory-dedupe step.
 * Mirrors `llmResolveAliases` (coach.ts:914) and `callEpisodeModel`
 * (episodes.ts:685) exactly: Gemini JSON-mode, temperature 0, thinking off.
 *
 * Returns the raw response text, or null on any failure (network, API, parse).
 */
export async function callMemoryModel(
  system: string,
  user: string,
  apiKey?: string,
): Promise<string | null> {
  const key = apiKey ?? Deno.env.get("GEMINI_API_KEY");
  if (!key) return null;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MEMORY_MODEL}:generateContent?key=${key}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 512,
            responseMimeType: "application/json",
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      },
    );
    if (!res.ok) {
      console.error("[memory_write] dedupe model error", res.status, await res.text());
      return null;
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === "string" ? text : null;
  } catch (err) {
    console.error("[memory_write] dedupe model threw", err);
    return null;
  }
}

// ── applyRemember ─────────────────────────────────────────────────────────────

/**
 * Write one new memory (remember tool from design §3).
 *
 * Flow:
 *   1. Fetch existing active rows for the user (null-safe — empty on table miss)
 *   2. Build dedupe prompt + call Flash-Lite
 *   3. Decide: match / insert / evict (pure logic in memory_dedupe.ts)
 *   4. Apply the decision:
 *        match    → UPDATE existing row: bump last_affirmed_at + salience
 *        insert   → INSERT new row
 *        evict    → DELETE evicted row + INSERT new row
 *
 * Failure contract: model-call failure → insert without dedupe (never lose a
 * memory to a flaky call). Write failures → return { ok: false }.
 */
export async function applyRemember(
  supabase: MemoryWriteSupa,
  userId: string,
  input: RememberCandidate,
  apiKey?: string,
  opts?: { source?: MemorySource },
): Promise<RememberResult> {
  const todayIso = new Date().toISOString();
  // Which source the row is stamped with on insert. Defaults to 'conversation'
  // (the remember-tool path). The onboarding-intake host (T14) passes
  // 'onboarding' so intake rows are distinguishable per B-003 §5.
  const source: MemorySource = opts?.source ?? "conversation";

  // 1. Fetch existing active rows (null-safe: error → treat as empty)
  let existingRows: { id: string; content: string; salience: number; last_affirmed_at: string }[] = [];
  try {
    const { data, error } = await supabase
      .from("agent_coach_memories")
      .select("id, content, salience, last_affirmed_at")
      .eq("user_id", userId)
      .eq("status", "active");

    if (error) {
      console.error("[memory_write] fetch existing rows error", error);
      // Fall through with empty rows — dedupe degrades to insert
    } else if (data) {
      existingRows = data;
    }
  } catch (err) {
    console.error("[memory_write] fetch threw", err);
    // Fall through with empty rows
  }

  // 2. Dedupe via Flash-Lite (skipped if no rows to compare — can't dedupe nothing)
  let dedupeResponse: string | null = null;
  if (existingRows.length > 0) {
    const { system, user } = buildMemoryDedupePrompt(
      { category: input.category, content: input.content },
      existingRows.map((r) => ({ id: r.id, content: r.content })),
    );
    const raw = await callMemoryModel(system, user, apiKey);
    dedupeResponse = parseDedupeResponse(raw, existingRows.map((r) => r.id));
  }

  // 3. Decide (pure)
  const decision = decideRememberAction(input, existingRows as never, dedupeResponse, todayIso);

  // 4. Apply
  try {
    if (decision.action === "match") {
      // Bump the existing row's affirmation + salience
      const existing = existingRows.find((r) => r.id === decision.matchId);
      const newSalience = existing
        ? bumpSalience(existing.salience, input.salience)
        : input.salience;

      const { error } = await supabase
        .from("agent_coach_memories")
        .update({
          last_affirmed_at: todayIso,
          salience: newSalience,
          updated_at: todayIso,
        })
        .eq("id", decision.matchId)
        .eq("user_id", userId); // ownership double-check

      if (error) {
        console.error("[memory_write] match-update error", error);
        return { ok: false, reason: `match update failed: ${error.message}` };
      }
      return { ok: true, action: "match", rowId: decision.matchId };

    } else if (decision.action === "insert") {
      const { data, error } = await supabase
        .from("agent_coach_memories")
        .insert({
          user_id: userId,
          category: input.category,
          content: input.content.slice(0, 200),
          salience: Math.min(5, Math.max(1, input.salience)),
          source,
          status: "active",
          last_affirmed_at: todayIso,
        })
        .select("id")
        .single();

      if (error) {
        console.error("[memory_write] insert error", error);
        return { ok: false, reason: `insert failed: ${error.message}` };
      }
      return { ok: true, action: "insert", rowId: data.id };

    } else {
      // evict: delete the evicted row, then insert the new one
      const evicted = decision.evictRow;

      const { error: delErr } = await supabase
        .from("agent_coach_memories")
        .delete()
        .eq("id", evicted.id)
        .eq("user_id", userId);

      if (delErr) {
        console.error("[memory_write] evict-delete error", delErr);
        return { ok: false, reason: `evict delete failed: ${delErr.message}` };
      }

      const { data, error: insErr } = await supabase
        .from("agent_coach_memories")
        .insert({
          user_id: userId,
          category: input.category,
          content: input.content.slice(0, 200),
          salience: Math.min(5, Math.max(1, input.salience)),
          source,
          status: "active",
          last_affirmed_at: todayIso,
        })
        .select("id")
        .single();

      if (insErr) {
        console.error("[memory_write] evict-insert error", insErr);
        return { ok: false, reason: `evict insert failed: ${insErr.message}` };
      }
      return { ok: true, action: "evict", rowId: data.id };
    }
  } catch (err) {
    console.error("[memory_write] unexpected threw", err);
    return { ok: false, reason: `unexpected: ${String(err)}` };
  }
}

// ── applyRevise ───────────────────────────────────────────────────────────────

/**
 * Update or archive an existing memory (revise_memory tool from design §3).
 *
 * Ownership-checked: the row's user_id must match the caller.
 * Only the provided fields are updated (partial update).
 *
 * Failure: row not found / wrong owner → { ok: false }.
 */
export async function applyRevise(
  supabase: MemoryWriteSupa,
  userId: string,
  input: ReviseInput,
): Promise<ReviseResult> {
  const now = new Date().toISOString();

  // Build the partial update object
  const updates: Record<string, unknown> = { updated_at: now };
  if (input.content !== undefined) updates.content = input.content.slice(0, 200);
  if (input.status !== undefined) updates.status = input.status;

  // Bump last_affirmed_at if re-affirming content (status stays active)
  if (input.content !== undefined) {
    updates.last_affirmed_at = now;
  }

  try {
    const { error } = await supabase
      .from("agent_coach_memories")
      .update(updates)
      .eq("id", input.id)
      .eq("user_id", userId); // ownership check

    if (error) {
      console.error("[memory_write] revise error", error);
      return { ok: false, reason: `revise failed: ${error.message}` };
    }

    // Check row was actually updated (affected_rows would be 0 on no-match)
    // Supabase returns no body on update, so we do a quick existence check
    const { data, error: fetchErr } = await supabase
      .from("agent_coach_memories")
      .select("id")
      .eq("id", input.id)
      .eq("user_id", userId)
      .single();

    if (fetchErr || !data) {
      return { ok: false, reason: "memory not found or not owned by user" };
    }

    return { ok: true, id: input.id };
  } catch (err) {
    console.error("[memory_write] revise threw", err);
    return { ok: false, reason: `unexpected: ${String(err)}` };
  }
}
