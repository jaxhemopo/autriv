// Biomechanics-ledger consolidation prompt logic (2026-07-05). Strong-model-
// owned (same class as memory.ts / demo_match.ts): the merge bias and the
// severe-row exemption are deliberate safety decisions — Titan imports and
// tests this module but does not edit it.
//
// THIS FILE MUST HAVE ZERO EXTERNAL IMPORTS. The Supabase reads/writes and the
// model call live in memory-maintenance; this is pure prompt/parse logic.
//
// Problem: the ledger accumulates NEAR-duplicate active rows (same issue,
// different wording per turn) and stale transients ("core feels weak after
// yesterday's session" — still 'active' a week later). Exact-match dedupe
// can't catch either. One conservative Flash-Lite call proposes rows to
// RESOLVE; deterministic guards decide what it is even allowed to see.
//
// Safety frame:
//   - SEVERE rows are NEVER shown to the model and NEVER auto-resolved. A
//     severe flag only leaves via the athlete/coach explicitly resolving it.
//   - Bias toward KEEPING: a duplicate row is packet noise; a wrongly
//     resolved restriction is a safety input silently deleted. When unsure,
//     keep. The parser also hard-rejects any id not in the shown set.

export const CONSOLIDATE_MIN_ACTIVE_ROWS = 10; // below this, don't bother
export const CONSOLIDATE_TRANSIENT_MIN_AGE_DAYS = 7; // never call something stale earlier than this

export interface LedgerRowForReview {
  id: string;
  body_part: string;
  severity: string; // 'note' | 'active' — severe rows must be filtered OUT by the caller
  restriction_type: string | null;
  description: string;
  age_days: number;
}

export function buildConsolidatePrompt(
  rows: LedgerRowForReview[],
): { system: string; user: string } {
  const system =
    `You clean an athlete's active injury/restriction ledger. Each row was logged by a coach across many conversations; wording varies. Propose rows to RESOLVE (mark inactive) in exactly two cases:
1. DUPLICATE: the row describes the SAME underlying issue as another listed row about the same body part, and that other row is fresher or more informative. Resolve the older/vaguer one; the freshest, most specific row of each real issue must survive.
2. STALE TRANSIENT: the row describes passing session-state (post-workout soreness, tiredness that day, "felt weak after yesterday's session") rather than an injury or lasting restriction, AND it is at least ${CONSOLIDATE_TRANSIENT_MIN_AGE_DAYS} days old.
NEVER resolve: anything describing an injury mechanism, a diagnosis, a symptom that could indicate pathology, a restriction still plausibly in force, or the only remaining row for a body part's issue. When unsure, KEEP — resolving a real restriction silently deletes a safety input; keeping a duplicate merely wastes a little space.`;
  const user =
    `ACTIVE rows (id | body_part | severity | restriction | age_days | description):\n` +
    rows.map((r) =>
      `${r.id} | ${r.body_part} | ${r.severity} | ${r.restriction_type ?? "-"} | ${r.age_days}d | ${r.description.slice(0, 160)}`
    ).join("\n") +
    `\n\nRespond with ONLY JSON: {"resolve": ["<id>", ...]} — the ids to mark resolved. Empty array if nothing qualifies.`;
  return { system, user };
}

// Parse + hard guards: ids must be in the shown set, and the model may never
// resolve ALL rows for the athlete (at minimum the freshest row per body_part
// survives — enforced here deterministically, not left to the model).
export function parseConsolidateResponse(
  text: unknown,
  rows: LedgerRowForReview[],
): string[] {
  if (typeof text !== "string" || text.trim() === "") return [];
  let ids: string[];
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (!Array.isArray(parsed?.resolve)) return [];
    ids = parsed.resolve.filter((v): v is string => typeof v === "string");
  } catch {
    return [];
  }
  const known = new Map(rows.map((r) => [r.id, r]));
  const accepted = new Set(ids.filter((id) => known.has(id)));
  if (accepted.size === 0) return [];

  // Deterministic floor: per body_part (lowercased), the freshest row must
  // survive even if the model resolved it. Freshest = lowest age_days.
  const byPart = new Map<string, LedgerRowForReview[]>();
  for (const r of rows) {
    const k = r.body_part.toLowerCase().trim();
    byPart.set(k, [...(byPart.get(k) ?? []), r]);
  }
  for (const group of byPart.values()) {
    const survivors = group.filter((r) => !accepted.has(r.id));
    if (survivors.length === 0) {
      const freshest = group.reduce((a, b) => (b.age_days < a.age_days ? b : a));
      accepted.delete(freshest.id);
    }
  }
  return Array.from(accepted);
}
