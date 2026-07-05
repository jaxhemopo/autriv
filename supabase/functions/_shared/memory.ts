// Semantic-memory pure logic (design doc §3). Strong-model-owned: the ranking
// semantics and the dedupe prompt encode deliberate bias decisions — Titan
// imports and tests this module but does not edit it.
//
// THIS FILE MUST HAVE ZERO EXTERNAL IMPORTS (repo pattern: cost.ts, safety.ts).
// The Supabase reads/writes live in the callers; this is pure in/out logic.

export const MEMORY_CATEGORIES = [
  "lifestyle",
  "schedule",
  "preference",
  "history",
  "equipment",
  "motivation",
  "constraint",
  // T17 (Jax-approved 2026-07-05): athlete-life categories. sport_calendar =
  // season/fixture rhythm the plan must bend around ("season ends October",
  // "games most Saturdays", "pre-season starts Feb"). travel = recurring
  // displacement that changes equipment/recovery ("away games every other
  // week", "hotel gyms 2 weeks/month"). DB CHECK constraint updated in
  // migration 20260705_memory_categories_t17.sql — keep the three in sync.
  "sport_calendar",
  "travel",
] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export interface MemoryRow {
  id: string;
  category: string;
  content: string;
  salience: number; // 1..5
  status: string; // 'active' | 'archived'
  last_affirmed_at: string; // ISO timestamptz
}

// Injection cap (design §3): the packet never carries more than this many memories.
export const MEMORY_PACKET_CAP = 12;
// Storage cap (design §3): enforced by the write path, exported so it and the
// tests share one constant.
export const MEMORY_ACTIVE_CAP = 40;
// Read-time decay (design §3): memories not re-affirmed in this window rank as
// if salience were one lower. Deterministic — no row mutation, fully testable.
export const MEMORY_DECAY_DAYS = 120;

// Effective salience after read-time decay. Clamped to 1 so a stale memory
// still ranks above nothing; garbage timestamps decay (conservative: an
// unparseable last_affirmed_at should not rank as fresh).
export function effectiveSalience(row: MemoryRow, todayIso: string): number {
  const s = Number.isFinite(row.salience) ? Math.min(5, Math.max(1, row.salience)) : 1;
  const affirmed = Date.parse(row.last_affirmed_at);
  const today = Date.parse(todayIso);
  if (Number.isNaN(affirmed) || Number.isNaN(today)) return Math.max(1, s - 1);
  const ageDays = (today - affirmed) / 86400000;
  return ageDays > MEMORY_DECAY_DAYS ? Math.max(1, s - 1) : s;
}

// Rank + cap for packet injection: effective salience desc, then recency desc,
// then id asc for full determinism (regression harness needs stable packets).
export function rankMemoriesForPacket(rows: MemoryRow[], todayIso: string): MemoryRow[] {
  return rows
    .filter((r) => r?.status === "active" && typeof r?.content === "string" && r.content.trim() !== "")
    .map((r) => ({ r, eff: effectiveSalience(r, todayIso), t: Date.parse(r.last_affirmed_at) || 0 }))
    .sort((a, b) => b.eff - a.eff || b.t - a.t || (a.r.id < b.r.id ? -1 : 1))
    .slice(0, MEMORY_PACKET_CAP)
    .map((x) => x.r);
}

// Packet projection: short id + category + content. The short id (first 8 hex
// chars, ~2 tokens/row) lets the model reference a memory in revise_memory;
// the runTool wiring resolves it back to the full uuid by prefix match.
// salience/timestamps stay out — runtime metadata the model doesn't need.
export function projectMemoriesForPacket(
  ranked: MemoryRow[],
): { id: string; category: string; content: string }[] {
  return ranked.map((r) => ({
    id: String(r.id).slice(0, 8),
    category: r.category,
    content: r.content.slice(0, 200),
  }));
}

// Which existing row (if any) should be evicted to admit a new memory once the
// active cap is hit: lowest effective salience, oldest affirmation first.
// Returns null when under cap (no eviction needed).
export function pickEvictionCandidate(rows: MemoryRow[], todayIso: string): MemoryRow | null {
  const active = rows.filter((r) => r?.status === "active");
  if (active.length < MEMORY_ACTIVE_CAP) return null;
  return active
    .map((r) => ({ r, eff: effectiveSalience(r, todayIso), t: Date.parse(r.last_affirmed_at) || 0 }))
    .sort((a, b) => a.eff - b.eff || a.t - b.t || (a.r.id < b.r.id ? -1 : 1))[0].r;
}

// ── Dedupe (write-time, one Flash-Lite call — design §3 hygiene) ────────────
// Bias: toward MATCH. A false "same fact" costs nothing (we bump the existing
// row's affirmation instead of inserting); a false "new fact" slowly fills the
// cap with near-duplicates. This is the OPPOSITE bias to the exercise identity
// resolver, and the inverse of demo_match's reasoning — three jobs, three
// deliberate biases. Do not "unify" these prompts.

export function buildMemoryDedupePrompt(
  candidate: { category: string; content: string },
  existing: { id: string; content: string }[],
): { system: string; user: string } {
  const system =
    `You deduplicate an AI coach's memory about an athlete. Decide whether a NEW fact is the same underlying fact as one already stored — same fact restated, updated phrasing, or a minor detail change count as SAME. Only a genuinely distinct fact is NEW.
When unsure, answer SAME with the closest id: refreshing an existing memory is harmless, but near-duplicates crowd out real memories.`;
  const user =
    `STORED facts:\n${existing.map((e) => `${e.id}: ${e.content}`).join("\n")}\n\n` +
    `NEW fact (category ${candidate.category}): ${candidate.content}\n\n` +
    `Respond with ONLY JSON: {"same_as": "<id>"} or {"same_as": null}.`;
  return { system, user };
}

// Parse the dedupe response. Hallucination guard: an id not in the known set →
// treated as null (insert as new — the safe direction here is asymmetric: a
// hallucinated id would bump the WRONG memory's salience, corrupting ranking,
// so unlike the prompt bias the PARSER rejects unknowns hard).
export function parseMemoryDedupeResponse(text: unknown, knownIds: string[]): string | null {
  if (typeof text !== "string" || text.trim() === "") return null;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const id = parsed?.same_as;
    return typeof id === "string" && knownIds.includes(id) ? id : null;
  } catch {
    return null;
  }
}
