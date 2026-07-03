// Pure decision logic for the memory write path.
//
// This module has ZERO external imports — pure functions only, fully deterministic,
// and exhaustively testable without any network, Supabase, or environment access.
//
// Import `buildMemoryDedupePrompt` and `parseMemoryDedupeResponse` from `memory.ts`
// for the model-facing half of the dedupe step. This module handles the BUSINESS
// logic: given a dedupe result, what do we actually do?
//
// Decision table (all paths tested in memory_dedupe.test.ts):
//   dedupeResponse = id   → { action: 'match',       matchId: id }
//   dedupeResponse = null, rows.length < 40 → { action: 'insert' }
//   dedupeResponse = null, rows.length ≥ 40 → { action: 'evict',  evictRow: candidate }
//   dedupeError / model returned garbage    → { action: 'insert' }  (never lose a memory to flaky call)

import {
  buildMemoryDedupePrompt,
  MEMORY_ACTIVE_CAP,
  parseMemoryDedupeResponse,
  pickEvictionCandidate,
  type MemoryRow,
} from "./memory.ts";

export { MEMORY_ACTIVE_CAP };

// ── Types ────────────────────────────────────────────────────────────────────

export type RememberCandidate = {
  category: string;
  content: string;
  salience: number;
};

export type RememberDecision =
  | { action: "match"; matchId: string }
  | { action: "insert" }
  | { action: "evict"; evictRow: MemoryRow };

// ── Core decision function ───────────────────────────────────────────────────

/**
 * Decide what action to take for a new memory candidate, given the existing
 * active rows and the result of the dedupe model call.
 *
 * Rules (design §3):
 *   - Deduped to an existing row  → bump that row (match path)
 *   - No dedupe + under cap       → insert fresh
 *   - No dedupe + at cap (40)     → evict lowest-salience/oldest, then insert
 *   - Model call error / null id   → insert without dedupe (never lose a memory
 *     to a flaky call — the dedupe is hygiene, not a correctness requirement)
 */
export function decideRememberAction(
  candidate: RememberCandidate,
  existingRows: MemoryRow[] | null | undefined,
  dedupeResponse: string | null,
  todayIso: string,
): RememberDecision {
  const rows = existingRows ?? [];

  // Model returned a known id → match path
  if (dedupeResponse !== null) {
    return { action: "match", matchId: dedupeResponse };
  }

  // No dedupe hit
  if (rows.length < MEMORY_ACTIVE_CAP) {
    return { action: "insert" };
  }

  // At cap → evict the weakest row before inserting
  const evict = pickEvictionCandidate(rows, todayIso);
  if (evict) {
    return { action: "evict", evictRow: evict };
  }

  // Cap edge-case: pickEvictionCandidate returned null (shouldn't happen at
  // exactly MEMORY_ACTIVE_CAP, but guard defensively — just insert).
  return { action: "insert" };
}

// ── Prompt builder passthrough (re-exported from memory.ts for callers) ───────

export { buildMemoryDedupePrompt };

/**
 * Parse a raw model response against the known set of ids.
 * Returns the matched id if valid, or null on parse failure / unknown id.
 * (This is a passthrough to memory.ts for discoverability.)
 */
export function parseDedupeResponse(
  raw: unknown,
  knownIds: string[],
): string | null {
  return parseMemoryDedupeResponse(raw, knownIds);
}

// ── Salience arithmetic ───────────────────────────────────────────────────────

/**
 * Bump salience to the higher of current and candidate, clamp to 1..5.
 * Used when re-affirming an existing memory on a dedupe hit.
 */
export function bumpSalience(current: number, candidate: number): number {
  return Math.min(5, Math.max(1, Math.max(current, candidate)));
}
