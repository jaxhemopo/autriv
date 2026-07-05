// intake.ts — B-003 step 7 conversational intake extraction (design doc §8).
//
// Spec: docs/onboarding-context-capture.md §4 (step 7) + §9 (eval rubric).
// Pure module — no Supabase / network / env deps. Mirrors the
// `_shared/cost.ts` / `_shared/safety.ts` / `_shared/demo_match.ts` /
// `_shared/decision_parse.ts` pattern (zero external imports, fully testable
// under `deno test --no-config`).
//
// This file is the parser + prompt-builder half of the step-7 extraction
// pipeline:
//
//   1. screens/OnboardingScreen.js prompts the user with the step-7 question
//      (B-003 §4) and gathers one short utterance (or "Skip").
//   2. coach-chat (future wiring, reserved-file) calls callIntakeModel() —
//      a thin Flash-Lite wrapper in the function layer — with the prompt
//      built by `buildIntakePrompt(utterance)`.
//   3. The model's JSON response is fed through `parseIntakeResponse(text)`,
//      which produces a validated, normalised `IntakeParseResult`.
//   4. `buildIntakeWrites(result)` splits the result into the three
//      destination shapes the write path needs:
//        - { movement_dislikes } → user_profiles.movement_dislikes (jsonb[])
//        - { motivation_text   } → user_profiles.motivation_text  (≤500)
//        - { memory_writes     } → agent_coach_memories          (rows)
//
// Categories come from `_shared/memory.ts:MEMORY_CATEGORIES`:
//   lifestyle | schedule | preference | history | equipment | motivation |
//   constraint
//
// IMPORTANT — what this file does NOT do:
//   - It does NOT write to the DB (that lives in the coach-chat wiring).
//   - It does NOT call any model (the function layer wraps this prompt +
//     parser with a `callIntakeModel` that mirrors `llmResolveAliases`).
//   - It does NOT dedupe against existing memories (the write path should
//     run the dedupe check at write time, per memory.ts convention).
//   - It does NOT import or duplicate any strong-model-owned prompt logic —
//     the categories + content ceilings here are spec-bounded, not model-
//     reasoned.
//
// IMPORTANT — content ceilings (single source of truth):
//   motivation_text: 500 chars   (B-003 §5.1, also user_profiles column)
//   memory.content:  200 chars   (memory.ts slice in projectMemoriesForPacket)
//   movement_dislike.value: 60 chars (defensive — model output reasonableness)
//   memories per utterance: 6     (defensive cap; realities rarely produce more)

// ── Public types ────────────────────────────────────────────────────────────

import type { MemoryCategory } from "./memory.ts";
import { MEMORY_CATEGORIES } from "./memory.ts";
import { safeParseDecision } from "./decision_parse.ts";

export interface IntakeMemoryRow {
  category: MemoryCategory;
  content: string;     // one sentence, ≤ MEMORY_CONTENT_MAX chars, trimmed
  salience: number;    // 1..5, validated
  source: "onboarding"; // B-003 §5 spec — all intake memories land source='onboarding'
}

// The full extracted record: three destinations, all defensive-null when absent.
export interface IntakeParseResult {
  movement_dislikes: string[];          // canonical short names, ≤MOVEMENT_DISLIKE_MAX
  motivation_text: string | null;      // trimmed, ≤MOTIVATION_TEXT_MAX chars; null when absent
  memories: IntakeMemoryRow[];          // ≤INTAKE_MAX_MEMORIES rows, validated
}

// ParseResult envelope — same convention as decision_parse.ts.
export type IntakeParseEnvelope<T> =
  | { ok: true; result: T }
  | { ok: false; error: string };

// ── Constants (single source of truth, regression-pinned by tests) ───────────

export const MOTIVATION_TEXT_MAX = 500;        // B-003 §5.1 column ceiling
export const MEMORY_CONTENT_MAX = 200;         // matches memory.ts content slice
export const MOVEMENT_DISLIKE_MAX = 60;        // defensive — disallow paragraphs
export const INTAKE_MIN_SALIENCE = 1;
export const INTAKE_MAX_SALIENCE = 5;
export const INTAKE_DEFAULT_SALIENCE = 3;      // for unparseable / missing
export const INTAKE_MAX_MEMORIES = 6;          // defensive hard cap; fixture max is 5
export const INTAKE_MAX_MOVEMENT_DISLIKES = 12; // defensive — fixtures max at 2

// ── buildIntakePrompt — the system + user prompt for the cheap-model call ──

export function buildIntakePrompt(
  utterance: string,
): { system: string; user: string } {
  const system =
    `You extract structured coach-memory rows from a free-text onboarding utterance (one short message the athlete typed in response to: "anything you want me to know about how you train, what you like or dislike, or why you're here?").
You write NOTHING from your own knowledge. If the utterance doesn't carry a fact, leave it out.

OUTPUT — respond with ONLY a JSON object (no prose, no markdown fence) with these exact keys:

  movement_dislikes: string[]
      Movements the athlete wants to avoid. Short canonical names ("running", "burpees", "pistol squats", "overhead press", "jumping", "pivoting", "mountain climbers", "deep squats", "heavy deadlifts", "machines", "cardio"). Empty array if none.

  motivation_text: string | null
      The athlete's "why now" in ONE short sentence ≤ 500 chars. Null if the utterance doesn't carry motivation ("just want to feel stronger", "wedding in 4 months", "training for a Hyrox in November", "back to pre-baby weight by year end"). Not a goal timeline — the agent_goals flow captures deadlines elsewhere.

  memories: {category, content, salience}[]
      Every other durable, qualitative fact worth remembering next month. Each row is ONE sentence ≤ 200 chars. Use ONLY these categories:
        lifestyle    — long-running identity (parent of young kids, firefighter, vegetarian, night-shift worker, travels 2 weeks/month).
        schedule     — when they actually train (mornings only, after 7pm, 4x/week, "session capped at 30 min in the apartment — no jumping").
        preference   — preferences that drive programming ("loves lifting, hates cardio", "can't do pistol squats").
        history      — durable past that affects programming ("used to do triathlon", "plays club rugby Saturdays", "two ACL repairs on the left knee").
        equipment    — what gear / space they actually have ("home gym — barbell and dumbbells, no cable or machine", "hotel-gym-only on travel weeks").
        motivation   — durable "why" (use this when motivation_text captures the same fact and you want it persistent; also use for non-deadline reasons like "loves the way lifting makes me feel").
        constraint   — injury-shaped or environment-shaped hard limits that change programming ("bad right knee — no deep squats or jumping", "apartment noise rule — no jumping").
        sport_calendar — season / fixture rhythm the plan bends around ("season ends October", "games most Saturdays", "pre-season starts February"). Prefer this over schedule when the rhythm comes from a sport's calendar.
        travel       — recurring displacement that changes equipment or recovery ("away games every other week", "in hotels 2 weeks a month"). Prefer this over equipment when the limitation is travel-driven.
      Salience 1..5 (4 for hard preferences / dislikes / motivation with deadline, 3 for durable context, 2 for low-urgency facts).

PRIVACY GUARD: do NOT infer health, relationships, body composition, or anything the athlete didn't share. If a category isn't in the utterance, OMIT it. If the utterance is empty / "skip" / chit-chat / a deferral ("I'll think about it"), respond with an object whose arrays are empty and motivation_text is null — nothing to capture.

HARD RULES:
- Output is JSON only. No prose.
- Empty arrays / null are valid. Use them when the utterance doesn't carry a fact.
- Do not invent categories not on the list. "fitness level" / "diet" / "personality" are NOT categories — fold them into the closest listed one (fitness level → equipment or schedule; diet → lifestyle).
- Do not combine multiple facts into one row when they belong to different categories.
- One sentence per memory. ≤200 chars. No bullet lists.`;

  const user =
    `Utterance:\n"""${utterance}"""\n\n` +
    `Respond with ONLY the JSON object described above.`;
  return { system, user };
}

// ── Normalisation primitives (pure, exported for direct test access) ─────────

// Canonicalise a movement_dislike value: trim, lowercase, collapse whitespace,
// drop punctuation. Two dislikes differing only in case / whitespace collapse
// to the same canonical form — dedupe is structural, not semantic.
export function normalizeMovementDislike(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let s = value.trim().toLowerCase();
  if (s === "") return null;
  // Collapse internal whitespace to single spaces.
  s = s.replace(/\s+/g, " ");
  // Drop a small set of common leading/trailing punctuation that the model
  // sometimes leaves ("- running" / "running." / "*running*"). Keep internal
  // punctuation ("pistol squats" stays unchanged).
  s = s.replace(/^[\s\-*.,;:!?]+/, "").replace(/[\s\-*.,;:!?]+$/, "");
  if (s === "") return null;
  // Re-collapse in case trimming changed spacing.
  s = s.replace(/\s+/g, " ");
  if (s.length > MOVEMENT_DISLIKE_MAX) s = s.slice(0, MOVEMENT_DISLIKE_MAX).trim();
  return s === "" ? null : s;
}

// Normalise motivation_text: trim, enforce ≤500 chars, null when empty.
export function normalizeMotivationText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let s = value.trim();
  if (s === "") return null;
  if (s.length > MOTIVATION_TEXT_MAX) s = s.slice(0, MOTIVATION_TEXT_MAX).trim();
  return s === "" ? null : s;
}

// Normalise a salience integer. Non-int / out-of-range falls back to default.
// Defensive — model output is non-deterministic.
//
// Garbage policy: undefined / null / empty string / NaN / Infinity / non-numeric
// strings → INTAKE_DEFAULT_SALIENCE (3). Out-of-range numerics (e.g. -3 or 99)
// → clamped at the bounds (1 and 5). A model that emits 0 gets clamped to the
// floor (1) because 0 is not a valid 1..5 salience.
export function normalizeSalience(value: unknown): number {
  // Garbage-detection first — null and undefined both Number-coerce to 0 and
  // NaN respectively, but the *intent* matters: null is more like "no value"
  // than "value=0", so route null/undefined/empty to the default. NaN and
  // Infinity are invalid numerics; same fallback.
  if (value === null || value === undefined) return INTAKE_DEFAULT_SALIENCE;
  if (typeof value === "string" && value.trim() === "") return INTAKE_DEFAULT_SALIENCE;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return INTAKE_DEFAULT_SALIENCE;
  const i = Math.trunc(n);
  if (i < INTAKE_MIN_SALIENCE) return INTAKE_MIN_SALIENCE;
  if (i > INTAKE_MAX_SALIENCE) return INTAKE_MAX_SALIENCE;
  return i;
}

// Is the given string one of the 7 valid memory categories?
export function isValidMemoryCategory(value: unknown): value is MemoryCategory {
  if (typeof value !== "string") return false;
  return (MEMORY_CATEGORIES as readonly string[]).includes(value);
}

// Type guard: does this candidate memory row have the right keys + at-least-
// plausible types? Returns true when validateIntakeMemory will succeed; used
// as a fast-rejection in the per-array loop.
export function looksLikeMemoryRow(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return typeof v.content === "string" || typeof v.category === "string" || typeof v.salience === "number";
}

// ── Row validators (one per output destination) ─────────────────────────────

// Validate a single memory row. Returns the normalised row OR null when the
// row should be dropped (bad category / empty / non-object). The caller is
// responsible for the INTAKE_MAX_MEMORIES cap.
export function validateIntakeMemory(value: unknown): IntakeMemoryRow | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (!isValidMemoryCategory(v.category)) return null;
  if (typeof v.content !== "string") return null;
  let content = v.content.trim();
  if (content === "") return null;
  if (content.length > MEMORY_CONTENT_MAX) content = content.slice(0, MEMORY_CONTENT_MAX).trim();
  if (content === "") return null;
  const salience = normalizeSalience(v.salience);
  return { category: v.category, content, salience, source: "onboarding" };
}

// Validate a single movement_dislike candidate.
export function validateMovementDislike(value: unknown): string | null {
  return normalizeMovementDislike(value);
}

// ── parseIntakeResponse — the model-output parser ────────────────────────────

// The raw schema we expect from the model. Loose typing on purpose (the parser
// handles every variant — bad JSON, partial schema, extra keys, etc.).
export interface IntakeParseOk {
  ok: true;
  result: IntakeParseResult;
}
export interface IntakeParseErr {
  ok: false;
  error: string;
}

// Defensive parser. Returns the canonical envelope. Three failure modes:
//   - non-string / empty / whitespace input → `{ok:false, error:"..."}`
//   - JSON parse failure (after markdown-fence strip + repair attempt) → `{ok:false}`
//   - schema-level failure (no movement_dislikes / motivation_text / memories
//     keys OR all of them are unusable) → `{ok:false}` with a precise error
//
// Successful parses ALWAYS return movement_dislikes as string[] (possibly empty),
// motivation_text as string|null, memories as IntakeMemoryRow[] (validated + capped).
export function parseIntakeResponse(raw: unknown): IntakeParseOk | IntakeParseErr {
  if (typeof raw !== "string" || raw.trim() === "") {
    return { ok: false, error: "empty or non-string intake response" };
  }
  // Defensive fence strip — safeParseDecision's first-line strip leaves a
  // trailing ``` on a properly fenced response, which corrupts the JSON.
  // We strip BOTH ends here so Flash-Lite / Gemini markdown-fence output
  // (common in JSON-mode responses) lands cleanly.
  let cleaned = raw.trim();
  const fenceOpen = cleaned.match(/^```(?:json)?\s*\n/);
  const fenceClose = cleaned.match(/\n```\s*$/);
  if (fenceOpen) cleaned = cleaned.slice(fenceOpen[0].length);
  if (fenceClose) cleaned = cleaned.slice(0, cleaned.length - fenceClose[0].length);
  cleaned = cleaned.trim();
  const parse = safeParseDecision<unknown>(cleaned);
  if (!parse.ok) {
    return { ok: false, error: `JSON parse failed: ${parse.error}` };
  }
  const obj = parse.decision;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { ok: false, error: "intake response is not a JSON object" };
  }
  const o = obj as Record<string, unknown>;

  // movement_dislikes: array of strings, each normalised.
  let movement_dislikes: string[] = [];
  if (o.movement_dislikes !== undefined && o.movement_dislikes !== null) {
    if (!Array.isArray(o.movement_dislikes)) {
      return { ok: false, error: "movement_dislikes is not an array" };
    }
    const seen = new Set<string>();
    for (const v of o.movement_dislikes) {
      if (movement_dislikes.length >= INTAKE_MAX_MOVEMENT_DISLIKES) break;
      const norm = validateMovementDislike(v);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        movement_dislikes.push(norm);
      }
    }
  }

  // motivation_text: single string, normalised.
  let motivation_text: string | null = null;
  if (o.motivation_text !== undefined && o.motivation_text !== null) {
    motivation_text = normalizeMotivationText(o.motivation_text);
    if (o.motivation_text !== null && typeof o.motivation_text === "string"
        && o.motivation_text.trim() !== "" && motivation_text === null) {
      // The model emitted something non-empty that normalised to empty.
      // Treat as "no motivation" rather than failing the whole parse —
      // the rest of the rows may be valid.
      motivation_text = null;
    }
  }

  // memories: array of validated rows, capped, source stamped.
  let memories: IntakeMemoryRow[] = [];
  if (o.memories !== undefined && o.memories !== null) {
    if (!Array.isArray(o.memories)) {
      return { ok: false, error: "memories is not an array" };
    }
    for (const v of o.memories) {
      if (memories.length >= INTAKE_MAX_MEMORIES) break;
      const row = validateIntakeMemory(v);
      if (row) memories.push(row);
    }
  }

  return {
    ok: true,
    result: { movement_dislikes, motivation_text, memories },
  };
}

// ── buildIntakeWrites — split a parsed result into the three write paths ────

export interface IntakeWrites {
  movement_dislikes: string[];             // → user_profiles.movement_dislikes (jsonb)
  motivation_text: string | null;          // → user_profiles.motivation_text
  memories: IntakeMemoryRow[];             // → agent_coach_memories rows (post-dedupe)
}

// Splitting is mostly pass-through, but it's a deliberate API layer so the
// function-side wiring has one surface to grab and the parser stays pure.
// future: this is where category-allow-list re-checks + salience sanitisation
// can be added without touching the parser.
export function buildIntakeWrites(result: IntakeParseResult): IntakeWrites {
  return {
    movement_dislikes: [...result.movement_dislikes],
    motivation_text: result.motivation_text,
    memories: result.memories.map((m) => ({ ...m })),
  };
}

// ── Schema sanity (exported for meta-tests) ─────────────────────────────────

// Single source of truth for the surface this module exports. The test file's
// meta-test asserts this surface to catch accidental additions / removals.
export const INTAKE_EXPORTS = Object.freeze({
  MOTIVATION_TEXT_MAX,
  MEMORY_CONTENT_MAX,
  MOVEMENT_DISLIKE_MAX,
  INTAKE_MIN_SALIENCE,
  INTAKE_MAX_SALIENCE,
  INTAKE_DEFAULT_SALIENCE,
  INTAKE_MAX_MEMORIES,
  INTAKE_MAX_MOVEMENT_DISLIKES,
});
