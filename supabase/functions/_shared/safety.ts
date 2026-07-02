// Pure safety helpers — extracted from `_shared/coach.ts` (B-012) so they can
// be tested in isolation WITHOUT dragging in the Supabase client tree.
//
// THIS FILE MUST HAVE ZERO EXTERNAL IMPORTS.
// No `https://...`, no npm, no `@supabase/supabase-js`. If you find yourself
// reaching for one of those, you've crossed a module boundary — the answer is
// a Supabase-coupled wrapper in `coach.ts`, not a new dep here.
//
// Why this exists:
//   The catastrophic-only safety backstop (checkViolations / computeSafetyHints)
//   is the last line of defense before an unsafe exercise reaches the DB for
//   an athlete with a severe injury. It MUST be exhaustively tested. Previously
//   those tests lived in coach.test.ts and had to be run with `--allow-net`
//   because coach.ts top-level-imports `createClient` from the Supabase SDK.
//   Cold `deno test` was ~2.4s end-to-end, dominated by the dep-tree download.
//
//   With this module:
//     - Tests run with NO permissions (`deno test --no-config safety.test.ts`)
//     - Cold start drops to ~1.9s end-to-end (~500ms saved by skipping the
//       Supabase client tree download)
//     - Warm test execution: ~14ms
//     - Future safety tests have an isolated, fast harness
//
//   `coach.ts` keeps its inline definitions unchanged (strictly additive — this
//   cycle ships a parallel pure module rather than a move-and-re-export, so
//   nothing in the existing code paths is touched). The dual source-of-truth
//   is intentional: any divergence between the two copies will be caught by
//   the test suite (both `coach.test.ts` and `safety.test.ts` exercise the
//   same contract). A future refactor cycle may deprecate `coach.ts`'s
//   inline copies if Jackson signs off.

// Light normalization for exact-name matching: lowercase, collapse whitespace, trim.
// Deliberately does NOT strip implement/angle words ("barbell", "incline") - those
// distinguish movements, and the resolver is biased toward splitting, not merging.
export function normalizeName(s: string): string {
  return String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

// Severe restriction_type -> banned movement keywords (lowercased substring match).
// Intentionally crude and small: the catastrophic-only backstop, not a full
// contraindications table. The model + injury cards handle the long tail.
export const SEVERE_RESTRICTIONS: Record<string, string[]> = {
  spinal_compression: ["back squat", "barbell squat", "front squat", "deadlift", "good morning", "overhead press", "military press", "barbell row", "clean", "snatch", "jerk"],
  axial_loading: ["back squat", "barbell squat", "front squat", "deadlift", "good morning", "overhead press", "military press", "clean", "snatch", "jerk"],
  overhead_pressing: ["overhead press", "ohp", "military press", "push press", "snatch", "jerk", "handstand"],
  high_impact: ["jump", "plyo", "box jump", "depth jump", "sprint", "bound", "hop", "running", "sprints"],
};

// Body-region -> loaded-movement bans, applied to ANY severe ledger row regardless of
// restriction_type. This is the deterministic floor for an acute/structural injury: a
// severe flag on a region hard-blocks movements that load it, LLM-bypassed. Intentionally
// errs toward over-blocking - for a suspected tear/structural failure, a false block is
// far safer than loading the injury. Matched by the region key appearing in the ledger
// body_part (e.g. "Left Hamstring" -> "hamstring") and the keyword appearing in the name.
export const SEVERE_BODYPART_BANS: Record<string, string[]> = {
  hamstring: ["deadlift", "rdl", "romanian", "good morning", "leg curl", "lunge", "split squat", "sprint", "running", "run", "bound", "swing", "nordic", "glute-ham", "glute ham"],
  calf: ["calf raise", "jump", "plyo", "box jump", "depth jump", "sprint", "running", "run", "bound", "hop", "pogo", "skip"],
  achilles: ["calf raise", "jump", "plyo", "box jump", "depth jump", "sprint", "running", "run", "bound", "hop", "pogo", "skip"],
  knee: ["squat", "lunge", "split squat", "leg extension", "leg press", "jump", "plyo", "box jump", "step-up", "step up", "sprint", "running", "run", "goblet squat", "goblet", "bulgarian", "pistol", "wall sit", "sled push", "sled drag"],
  quad: ["squat", "lunge", "split squat", "leg extension", "leg press", "step-up", "step up"],
  groin: ["adduction", "adductor", "lunge", "split squat", "lateral", "skater", "cossack", "sumo"],
  hip: ["squat", "lunge", "deadlift", "hip thrust", "split squat", "glute bridge", "hip abduction", "clamshell", "fire hydrant", "donkey kick", "frog pump"],
  "lower back": ["deadlift", "rdl", "romanian", "good morning", "barbell row", "back squat", "front squat", "bent over", "bent-over", "rack pull", "back extension", "reverse hyper", "jefferson curl", "pendlay", "t bar", "t-bar", "seal row"],
  "lower-back": ["deadlift", "rdl", "romanian", "good morning", "barbell row", "back squat", "front squat", "bent over", "bent-over", "rack pull", "back extension", "reverse hyper", "jefferson curl", "pendlay", "t bar", "t-bar", "seal row"],
  spine: ["deadlift", "rdl", "romanian", "good morning", "barbell row", "back squat", "front squat", "overhead press"],
  rib: ["rotation", "russian twist", "woodchop", "wood chop", "side bend", "landmine"],
  shoulder: ["overhead press", "ohp", "military press", "push press", "bench press", "incline press", "snatch", "jerk", "lateral raise", "pull-up", "pullup", "dip", "db press", "dumbbell press", "db bench", "dumbbell bench", "flat bench", "flat press", "upright row", "front raise", "rear delt", "barbell press", "arnold press", "cable press", "machine press", "chest press", "landmine press", "standing press", "seated press", "z press", "cuban press", "viking press", "bradford press", "klokov press"],
  elbow: ["curl", "extension", "press", "pull-up", "pullup", "chin-up", "dip", "skullcrusher", "skull crushers", "pushdown", "skull crusher"],
  wrist: ["curl", "press", "pull-up", "pullup", "front squat", "clean"],
};

// Proactive safety hint: tells the model which exercise keywords are hard-banned
// BEFORE it writes a card, so it can avoid the rejection-replan cycle entirely.
export interface SafetyHint {
  body_part: string;
  severity: string;
  banned_keywords: string[];
}

// Compute the flat set of banned movement keywords for this athlete's severe injuries.
// Mirrors the logic in checkViolations but returns a compact, model-readable summary.
export function computeSafetyHints(
  severeRows: { restriction_type: string | null; body_part: string; description: string }[],
): SafetyHint[] {
  if (severeRows.length === 0) return [];
  const hints: SafetyHint[] = [];

  for (const row of severeRows) {
    const kws = new Set<string>();

    // (1) restriction_type keyword bans
    if (row.restriction_type && row.restriction_type in SEVERE_RESTRICTIONS) {
      for (const kw of SEVERE_RESTRICTIONS[row.restriction_type]) kws.add(kw);
    }

    // (2) body-region bans for this severe row
    const bp = String(row.body_part ?? "").toLowerCase();
    for (const [region, regionKws] of Object.entries(SEVERE_BODYPART_BANS)) {
      if (bp.includes(region)) {
        for (const kw of regionKws) kws.add(kw);
      }
    }

    if (kws.size > 0) {
      hints.push({
        body_part: row.body_part,
        severity: "severe",
        banned_keywords: Array.from(kws).sort(),
      });
    }
  }

  return hints;
}

export interface Violation { exercise: string; restriction: string; }

// Deterministic catastrophic-only check. Two deterministic floors, both severe-only:
// (1) restriction_type keyword bans; (2) body-region bans for ANY severe row (covers the
// gap where a severe injury has no restriction_type set). Both LLM-bypassed.
export function checkViolations(
  exercises: Record<string, unknown>[],
  severeRows: { restriction_type: string | null; body_part?: string | null }[],
): Violation[] {
  if (severeRows.length === 0) return [];
  const active = severeRows
    .map((r) => r.restriction_type)
    .filter((t): t is string => !!t && t in SEVERE_RESTRICTIONS);

  const seen = new Set<string>();
  const violations: Violation[] = [];
  const flag = (exercise: string, restriction: string) => {
    const key = `${exercise.toLowerCase()}|${restriction}`;
    if (!seen.has(key)) { seen.add(key); violations.push({ exercise, restriction }); }
  };

  for (const e of exercises) {
    const original = String(e?.name ?? "");
    const name = original.toLowerCase();
    if (!name) continue;
    // (1) restriction_type bans
    for (const restriction of active) {
      if (SEVERE_RESTRICTIONS[restriction].some((kw) => name.includes(kw))) flag(original, restriction);
    }
    // (2) body-region bans for every severe row
    for (const row of severeRows) {
      const bp = String(row.body_part ?? "").toLowerCase();
      if (!bp) continue;
      for (const [region, kws] of Object.entries(SEVERE_BODYPART_BANS)) {
        if (bp.includes(region) && kws.some((kw) => name.includes(kw))) flag(original, `severe:${region}`);
      }
    }
  }
  return violations;
}