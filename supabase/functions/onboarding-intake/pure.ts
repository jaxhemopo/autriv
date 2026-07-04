// Pure helpers for the onboarding-intake edge function (T14).
//
// Same convention as memory-maintenance/pure.ts: the unit-testable parts of
// the function's own logic — input validation, skip detection, the
// injury-vs-environment discriminator for constraint memories, and the
// onboarding_tags builder. The I/O wiring (HTTP, model call, Supabase writes)
// lives in ./index.ts.
//
// Zero external imports: no fetch, no Supabase, no env. Safe to run with
// `deno test --no-config` without any flags.

// ── Constants ────────────────────────────────────────────────────────────────

// Defensive input ceiling. The step-7 TextInput caps at 2000 chars client-side;
// the server re-caps so a scripted caller can't feed the model a novel.
export const INTAKE_TEXT_MAX = 2000;

// biomechanics_ledger column ceilings (mirror handleTrainingProfileContinue
// in screens/OnboardingScreen.js — the step-6 injury write path).
export const INJURY_BODY_PART_MAX = 200;
export const INJURY_DESCRIPTION_MAX = 500;

// ── UUID / body validation (memory-maintenance/pure.ts convention) ───────────

/** Strict UUID validation: 8-4-4-4-12 hex digits. */
export function isValidUUID(s: unknown): boolean {
  if (typeof s !== "string") return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.trim());
}

/**
 * Validate the invoke body. Returns an error string on the first validation
 * failure, or null if the body is well-formed enough to proceed.
 * `text` may be empty / skip-shaped — that's a valid noop, not an error.
 */
export function validateIntakeBody(body: unknown): string | null {
  if (body === null || body === undefined) return "body must not be null";
  if (typeof body !== "object" || Array.isArray(body)) return "body must be an object";
  const b = body as Record<string, unknown>;

  const userId = typeof b.user_id === "string" ? b.user_id.trim() : "";
  if (!userId) return "missing user_id";
  if (!isValidUUID(userId)) return "user_id must be a UUID";

  if (b.text !== undefined && b.text !== null && typeof b.text !== "string") {
    return "text must be a string";
  }
  return null;
}

// ── Text normalisation + skip detection ──────────────────────────────────────

/**
 * Normalise the free-text utterance: trim, collapse runs of blank lines,
 * hard-cap at INTAKE_TEXT_MAX. Preserves internal newlines (people write
 * lists) but never lets the input balloon the model prompt.
 */
export function normalizeIntakeText(t: unknown): string {
  if (typeof t !== "string") return "";
  const collapsed = t.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return collapsed.slice(0, INTAKE_TEXT_MAX);
}

// Deferral / chit-chat shapes that carry nothing to extract. The model prompt
// already handles these (returns empty arrays), but skipping the call entirely
// saves a model invocation on the most common shapes.
const SKIP_SHAPES = new Set([
  "", "skip", "no", "nope", "nah", "na", "n/a", "none", "nothing",
  "not really", "nothing really", "no thanks", "nothing to add", "all good",
  "im good", "i'm good", "idk", "later", "ill think about it", "i'll think about it",
]);

/**
 * True when the utterance is empty or a deferral — nothing to extract,
 * the function should noop without a model call.
 */
export function isSkipText(t: string): boolean {
  const canon = t.toLowerCase().replace(/[.!?,;:]+/g, "").replace(/\s+/g, " ").trim();
  if (canon.length < 2 && canon !== "") return true; // single stray char
  return SKIP_SHAPES.has(canon);
}

// ── Injury discriminator (constraint memory → biomechanics_ledger) ──────────
//
// The intake extractor lands both injury-shaped ("bad right knee — no deep
// squats") and environment-shaped ("apartment noise rule — no jumping")
// constraints in category 'constraint'. Only injury-shaped rows belong in
// biomechanics_ledger. The discriminator is a body-part mention: environment
// constraints don't name body parts. Conservative by design — a miss just
// means the fact lives only in agent_coach_memories, which the coach reads
// anyway (fixture note: ledger population is the host's job, not the parser's).

const BODY_PART_TERMS = [
  // joints / regions
  "knee", "shoulder", "hip", "ankle", "wrist", "elbow", "neck", "spine",
  "lower back", "upper back", "back", "groin", "foot", "feet", "heel",
  // muscles / tissue
  "hamstring", "quad", "quadriceps", "calf", "calves", "glute", "pec",
  "bicep", "biceps", "tricep", "triceps", "forearm", "lat", "trap",
  "achilles", "rotator cuff", "it band", "hip flexor", "adductor",
  // structures / injuries-as-nouns
  "acl", "mcl", "pcl", "meniscus", "disc", "labrum", "tendon", "ligament",
  "sciatica", "hernia",
] as const;

// Longest-first so "lower back" wins over "back", "rotator cuff" over nothing.
const BODY_PART_PATTERN = new RegExp(
  `\\b(left|right|both)?\\s*(${[...BODY_PART_TERMS].sort((a, b) => b.length - a.length).join("|")})s?\\b`,
  "i",
);

/**
 * Decide whether a constraint-category memory content is injury-shaped, and
 * if so produce the biomechanics_ledger row fields.
 *
 * Returns null for environment-shaped constraints (no body-part mention).
 * body_part = the matched term with its side prefix when present
 * ("right knee", "lower back"); description = the full memory sentence.
 */
export function extractInjuryFromConstraint(
  content: unknown,
): { body_part: string; description: string } | null {
  if (typeof content !== "string") return null;
  const text = content.trim();
  if (!text) return null;

  const m = text.match(BODY_PART_PATTERN);
  if (!m) return null;

  const side = (m[1] ?? "").toLowerCase();
  const part = (m[2] ?? "").toLowerCase();
  const body_part = (side ? `${side} ${part}` : part).slice(0, INJURY_BODY_PART_MAX);

  return { body_part, description: text.slice(0, INJURY_DESCRIPTION_MAX) };
}

// ── onboarding_tags builder ──────────────────────────────────────────────────

/**
 * Build the user_profiles.onboarding_tags jsonb payload (B-003 §4: "any
 * additional tags — catch-all for model-extracted structured tags").
 * Deliberately small: the distinct memory categories the intake produced +
 * counts + the capture timestamp. Enough to know what onboarding learned
 * without duplicating row content that lives in agent_coach_memories.
 */
export function buildOnboardingTags(
  parsed: {
    movement_dislikes: string[];
    motivation_text: string | null;
    memories: { category: string }[];
  },
  nowIso: string,
): Record<string, unknown> {
  const categories = [...new Set(parsed.memories.map((m) => m.category))].sort();
  return {
    intake_categories: categories,
    intake_memory_count: parsed.memories.length,
    intake_dislike_count: parsed.movement_dislikes.length,
    intake_has_motivation: parsed.motivation_text !== null,
    intake_at: nowIso,
  };
}

/**
 * Build the partial user_profiles update row from the parsed intake.
 * Only sets keys that carry a value — never nulls out an existing column
 * (a user who typed only dislikes shouldn't wipe motivation_text).
 * Returns null when there is nothing to write.
 */
export function buildProfileUpdate(
  parsed: {
    movement_dislikes: string[];
    motivation_text: string | null;
    memories: { category: string }[];
  },
  nowIso: string,
): Record<string, unknown> | null {
  const row: Record<string, unknown> = {};
  if (parsed.movement_dislikes.length > 0) row.movement_dislikes = parsed.movement_dislikes;
  if (parsed.motivation_text !== null) row.motivation_text = parsed.motivation_text;
  if (
    parsed.memories.length > 0 ||
    parsed.movement_dislikes.length > 0 ||
    parsed.motivation_text !== null
  ) {
    row.onboarding_tags = buildOnboardingTags(parsed, nowIso);
  }
  return Object.keys(row).length > 0 ? row : null;
}

// ── dry-run resolution (memory-maintenance/pure.ts convention) ───────────────

/** Body flag wins; URL param `dry_run=1|true` second; default false. */
export function resolveDryRun(body: unknown, urlDryRun: string | null): boolean {
  if (body === true) return true;
  if (urlDryRun === "1" || urlDryRun === "true") return true;
  return false;
}

/** Extract the URL dry_run param. Null when absent or the URL is garbage. */
export function getUrlDryRun(reqUrl: string): string | null {
  try {
    return new URL(reqUrl).searchParams.get("dry_run");
  } catch {
    return null;
  }
}
