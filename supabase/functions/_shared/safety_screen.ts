// Deterministic condition safety screen (live-fire fix, 2026-07-14).
//
// Why this exists: a 3.5-month-postpartum tester (diastasis recti logged in
// biomechanics_ledger at severity 'note') received a STANDARD PLANK on a
// strength card and KETTLEBELL SWINGS on conditioning. The LLM prompt rules
// did not stop anterior-core / ballistic-IAP movements — adherence ≠ safety.
// Every guarantee must be deterministic code; the LLM is for content only.
//
// This module is the deterministic floor for CONDITION-class contraindications
// (postpartum core, pregnancy, osteoporosis/osteopenia) — distinct from the
// severe-injury backstop in coach.ts (checkViolations), which only fires on
// severity 'severe' rows. Condition facts are frequently stored at severity
// 'note' (onboarding-plan writes niggles as 'note'; onboarding-intake writes
// constraints as 'active'), so this screen reads ALL active ledger rows.
//
// Zero-import pure module (safety.ts / cost.ts convention): testable with
//   deno test --no-config supabase/functions/_shared/safety_screen.test.ts
//
// Wired into saveCardWithSafety (_shared/coach.ts) — the ONE card write path —
// so coach-chat, memory-maintenance, onboarding-plan, generate-workout-card
// and render-workout-card are all governed identically.

export type ScreenCondition = "postpartum_core" | "pregnancy" | "osteoporosis";

export interface LedgerRowForScreen {
  body_part?: string | null;
  description?: string | null;
  restriction?: string | null;
  severity?: string | null;
  status?: string | null;
}

export interface RemovedExercise {
  name: string;
  reason: string;
}

// Condition detectors, run over the concatenated row text (body_part +
// description + restriction). Case-insensitive; intentionally broad on
// spellings ("post-partum", "c section", "caesarean") because the text is
// model- or user-authored. Note: "postpartum" contains no "pregnan", so a
// postpartum row never false-positives the pregnancy condition.
const CONDITION_RES: Readonly<Record<ScreenCondition, RegExp>> = Object.freeze({
  postpartum_core: /postpartum|post[- ]partum|diastasis|pelvic[- ]floor|prolapse|c[- ]?section|c(?:a)?esarean/i,
  pregnancy: /pregnan/i,
  osteoporosis: /osteopor|osteopen|bone density|bone mineral/i,
});

/**
 * Detect screened conditions from the athlete's ledger rows.
 * - Rows count regardless of SEVERITY — condition facts are often stored at
 *   severity 'note' (that is exactly how the live-fire diastasis row slipped
 *   past the severe-only backstop).
 * - Rows are skipped only when their STATUS is explicitly non-active
 *   (e.g. 'resolved'); a missing status counts as active (callers usually
 *   pre-filter on status='active' and may not project the column).
 */
export function detectConditions(
  ledgerRows: LedgerRowForScreen[] | null | undefined,
): Set<ScreenCondition> {
  const out = new Set<ScreenCondition>();
  if (!Array.isArray(ledgerRows)) return out;
  for (const r of ledgerRows) {
    if (!r || typeof r !== "object") continue;
    const status = String(r.status ?? "active").trim().toLowerCase();
    if (status !== "" && status !== "active" && status !== "severe") continue;
    const text = [r.body_part, r.description, r.restriction]
      .map((v) => (typeof v === "string" ? v : ""))
      .join(" ");
    if (!text.trim()) continue;
    for (const cond of Object.keys(CONDITION_RES) as ScreenCondition[]) {
      if (CONDITION_RES[cond].test(text)) out.add(cond);
    }
  }
  return out;
}

// ── Banned-movement rules ─────────────────────────────────────────────────────
// Word-boundary aware, case-insensitive. Each rule lists the conditions it
// applies to, the name pattern, an optional exemption pattern (checked FIRST),
// and a short user-safe reason surfaced in chat / warnings.

interface BanRule {
  conditions: readonly ScreenCondition[];
  re: RegExp;
  exempt?: RegExp;
  reason: string;
}

// Anterior-core / ballistic-IAP / high-impact group: postpartum core AND pregnancy.
const CORE: readonly ScreenCondition[] = ["postpartum_core", "pregnancy"];
// Loaded-spinal-flexion / impact group for low bone density.
const BONE: readonly ScreenCondition[] = ["osteoporosis"];
const ALL: readonly ScreenCondition[] = ["postpartum_core", "pregnancy", "osteoporosis"];

const CORE_REASON_MIDLINE =
  "loads the healing midline (diastasis/pelvic floor) — swapped out by a safety rule";
const CORE_REASON_IMPACT =
  "high-impact work overloads a healing core and pelvic floor — swapped out by a safety rule";
const CORE_REASON_IAP =
  "ballistic hip-snap work spikes intra-abdominal pressure on a healing core — swapped out by a safety rule";
const BONE_REASON_FLEXION =
  "loaded spinal flexion isn't safe with low bone density — swapped out by a safety rule";
const BONE_REASON_IMPACT =
  "high-impact landings aren't safe with low bone density — swapped out by a safety rule";

const BAN_RULES: readonly BanRule[] = [
  // Planks (front/standard/RKC/long-lever/weighted AND bare "plank") — side plank exempt.
  {
    conditions: CORE,
    re: /\bplanks?\b/i,
    exempt: /\bside[- ]?planks?\b/i,
    reason: `front planks ${CORE_REASON_MIDLINE}`,
  },
  { conditions: CORE, re: /\bmountain[- ]climbers?\b/i, reason: `mountain climbers ${CORE_REASON_MIDLINE}` },
  // Crunches + sit-ups: banned for the core group AND osteoporosis (spinal flexion).
  {
    conditions: ALL,
    re: /\bcrunch(?:es)?\b/i,
    reason: "crunches load the healing midline and flex the spine under load — swapped out by a safety rule",
  },
  {
    conditions: ALL,
    re: /\bsit[- ]?ups?\b/i,
    reason: "sit-ups load the healing midline and flex the spine under load — swapped out by a safety rule",
  },
  { conditions: CORE, re: /\bv[- ]?ups?\b/i, reason: `v-ups ${CORE_REASON_MIDLINE}` },
  { conditions: CORE, re: /\bleg raises?\b/i, reason: `leg raises ${CORE_REASON_MIDLINE}` },
  { conditions: CORE, re: /\bhollow[- ](?:holds?|rocks?|body)\b/i, reason: `hollow-position work ${CORE_REASON_MIDLINE}` },
  { conditions: CORE, re: /\bab[- ]?(?:rollouts?|wheels?)\b/i, reason: `ab rollouts ${CORE_REASON_MIDLINE}` },
  { conditions: CORE, re: /\btoes[- ]to[- ]bar\b/i, reason: `toes-to-bar ${CORE_REASON_MIDLINE}` },
  { conditions: CORE, re: /\bdragon[- ]flags?\b/i, reason: `dragon flags ${CORE_REASON_MIDLINE}` },
  // Kettlebell swings: "swing" ONLY when a kettlebell/kb/russian/american word
  // is adjacent — plain "swing" alone must NOT match (e.g. "Arm Swings").
  {
    conditions: CORE,
    re: /\b(?:kettlebell|kb|russian|american)[\s-]+swings?\b/i,
    reason: `kettlebell swings — ${CORE_REASON_IAP}`,
  },
  { conditions: CORE, re: /\bburpees?\b/i, reason: `burpees — ${CORE_REASON_IMPACT}` },
  // Jumps/plyometrics: box/depth for both groups; broad/jump-squat/jump-lunge
  // for the core group; jump rope + bounding for both.
  {
    conditions: ALL,
    re: /\b(?:box|depth)[\s-]+jumps?\b/i,
    reason: "jump landings aren't safe with this condition on file — swapped out by a safety rule",
  },
  { conditions: CORE, re: /\bbroad[\s-]+jumps?\b/i, reason: `broad jumps — ${CORE_REASON_IMPACT}` },
  { conditions: CORE, re: /\bjump(?:ing)?[\s-]+(?:squats?|lunges?)\b/i, reason: `jumping variations — ${CORE_REASON_IMPACT}` },
  {
    conditions: ALL,
    re: /\bjump(?:ing)?[\s-]+rope\b/i,
    reason: "repeated jump-rope impact isn't safe with this condition on file — swapped out by a safety rule",
  },
  {
    conditions: ALL,
    re: /\bbounding\b/i,
    reason: "bounding impact isn't safe with this condition on file — swapped out by a safety rule",
  },
  // Sprinting / running intervals for the core group. Walking stays allowed.
  { conditions: CORE, re: /\bsprints?(?:ing)?\b/i, reason: `sprinting — ${CORE_REASON_IMPACT}` },
  { conditions: CORE, re: /\b(?:running|run)[\s-]+intervals?\b/i, reason: `running intervals — ${CORE_REASON_IMPACT}` },
  // Osteoporosis-only: loaded spinal flexion machines/movements.
  { conditions: BONE, re: /\bghd\b/i, reason: `GHD work ${BONE_REASON_FLEXION}` },
  { conditions: BONE, re: /\bjefferson[\s-]+curls?\b/i, reason: `Jefferson curls ${BONE_REASON_FLEXION}` },
  { conditions: BONE, re: /\bgood[\s-]+mornings?\b/i, reason: `good mornings ${BONE_REASON_FLEXION}` },
  { conditions: BONE, re: /\bdepth[\s-]+drops?\b/i, reason: `depth drops ${BONE_REASON_IMPACT}` },
];

/**
 * Screen an exercise list against detected conditions.
 * Returns { allowed, removed }. With no conditions (or no exercises), the
 * input passes through UNTOUCHED — zero behavior change for healthy users.
 * Exercises without a usable name are kept (the resolver/backstop downstream
 * handle malformed rows; this screen never invents a removal it can't name).
 */
export function screenExercises<T extends { name?: unknown }>(
  conditions: ReadonlySet<ScreenCondition>,
  exercises: T[],
): { allowed: T[]; removed: RemovedExercise[] } {
  const list = Array.isArray(exercises) ? exercises : [];
  if (!conditions || conditions.size === 0) return { allowed: [...list], removed: [] };

  const active = BAN_RULES.filter((r) => r.conditions.some((c) => conditions.has(c)));
  if (active.length === 0) return { allowed: [...list], removed: [] };

  const allowed: T[] = [];
  const removed: RemovedExercise[] = [];
  for (const e of list) {
    const name = typeof e?.name === "string" ? e.name : "";
    if (!name.trim()) {
      allowed.push(e);
      continue;
    }
    let hit: BanRule | null = null;
    for (const rule of active) {
      if (rule.exempt && rule.exempt.test(name)) continue;
      if (rule.re.test(name)) {
        hit = rule;
        break;
      }
    }
    if (hit) removed.push({ name, reason: hit.reason });
    else allowed.push(e);
  }
  return { allowed, removed };
}

/**
 * Screen a whole card: strips banned exercises. If EVERY exercise is removed,
 * returns { card: null, removed } — the caller must reject the write.
 * With nothing removed, the ORIGINAL card object is returned unchanged.
 */
export function screenCard<C extends { exercises?: unknown }>(
  conditions: ReadonlySet<ScreenCondition>,
  card: C,
): { card: C | null; removed: RemovedExercise[] } {
  const exercises = Array.isArray(card?.exercises)
    ? (card.exercises as { name?: unknown }[])
    : [];
  const { allowed, removed } = screenExercises(conditions, exercises);
  if (removed.length === 0) return { card, removed: [] };
  if (allowed.length === 0) return { card: null, removed };
  return { card: { ...card, exercises: allowed }, removed };
}
