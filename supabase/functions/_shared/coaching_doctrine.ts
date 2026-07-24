// Coaching Doctrine layer (2026-07-23).
//
// Jax's own training processes, values, and beliefs become the BASE TEMPLATE the
// coach voice and the plan generator work from — so out of the box Autriv coaches
// *his* method, not a blanket AI coach. The per-user memory map still adapts on
// top: the structured Supabase DB is the source of truth, and an athlete's own
// logged history / readiness / injuries OVERRIDE these defaults as the system
// learns them. safety_screen always outranks doctrine.
//
// Sources: Jax interview (2026-07-23) + a Gemini "trainer thread" still to be
// reconciled (docs/doctrine-source-gemini.md). This module is the v1 built from
// the interview + agreed thresholds; the Gemini thread merges in a later pass.
//
// Split of responsibility (mirrors docs/HANDOFF.md doctrine design):
//   - DOCTRINE_DEFAULTS  — structured, canonical numbers (single source of truth).
//   - planDoctrineBlock()— prose for onboarding-plan (gemini-2.5-pro) plan shape.
//   - coach-chat inlines a COMPACT qualitative voice/judgment block LITERALLY in
//     buildSystemPrompt (it must be literal text so the prompt-budget test counts
//     it); this module exposes COACH_DOCTRINE_HEADING so tests can locate it.
//
// Zero-import pure module — unit-testable offline:
//   deno test --no-config supabase/functions/_shared/coaching_doctrine.test.ts

/** One microcycle's conditioning session mix under the polarized model. */
export interface ConditioningZoneMatrix {
  /** Easy aerobic base sessions per week. */
  zone2: number;
  /** Moderate "grey zone" — deliberately kept at 0 under the polarized model. */
  zone3: number;
  /** High-intensity sessions per week (zone 4–5). */
  zone4_5: number;
}

export interface DoctrineDefaults {
  strength: {
    /** Physical 1RM retests only this often; submaximal E1RM tracks intra-cycle. */
    physicalTestIntervalWeeks: number;
    /** Track estimated 1RM from submaximal working sets + RPE between tests. */
    useSubmaxE1rmIntraCycle: boolean;
  };
  conditioning: {
    model: "polarized";
    /** Skip the moderate zone-3 "grey zone". */
    avoidZone3: boolean;
    /** Standard in-season rugby rhythm (reference; sport-anchored). */
    inSeasonWeekly: { zone2: number; highIntensity: number; match: number };
    /** Early off-season — aerobic base emphasis. */
    earlyOffSeason: ConditioningZoneMatrix;
    /** Late off-season — match-specific peaking. */
    lateOffSeason: ConditioningZoneMatrix;
  };
  nutrition: {
    /** Aim to hit nutrition this fraction of the time — consistency, not perfection. */
    consistencyTarget: number;
    philosophy: string;
  };
  movements: {
    /** Compound staples the strength/hypertrophy phases are built around. */
    strengthHypertrophyStaples: string[];
    /** Staples for the mobility / pre-season phase. */
    mobilityPreSeasonStaples: string[];
    /** NOT a banned-movement list — an execution principle. safety_screen owns bans. */
    avoided: string;
  };
  voice: {
    style: string;
    /** Toxic-positivity clichés the coach must never use. */
    bannedPhrases: string[];
    /** Contexts where the auditor tone is dropped for plain warmth. */
    warmthException: string;
  };
  /** Fundamental training absolutes — Jax's non-negotiables. */
  coreBeliefs: string[];
  deload: {
    /** Deloads are suggested; the athlete opts in. */
    requireUserOptIn: boolean;
    /** The system never silently overrides the athlete's plan. */
    autoOverrideEnabled: boolean;
  };
  // DEFERRED (documented, NOT enforced). Decided 2026-07-23: these need
  // training-load aggregation (ACWR) and health-sync sleep signals that do not
  // exist yet (coach.ts `live: null` — health sync is a future ticket; readiness
  // only has a coarse sleep_energy 1–5 scale). Kept here so the numbers aren't
  // lost; wire them only once the infra lands.
  deferred: {
    acwrWarningThreshold: number;
    acwrOptimalBand: [number, number];
    /** Intensity multiplier on heavy compounds after severe sleep disruption. */
    sleepDeprivationIntensityFactor: number;
    note: string;
    /** Part 4 onboarding/readiness params — FEATURE + SCHEMA work, not doctrine.
     *  P8: capture training phase (off/in-season) + baseline submax metrics at
     *  onboarding for immediate E1RM. P9: require daily sleep-duration + subjective
     *  stress before the daily matrix, for "automated micro-adjustments". Deferred:
     *  needs new readiness_check columns (production schema — hard-ruled off-limits
     *  without sign-off) and must reconcile "automated" adjustment with
     *  deload.autoOverrideEnabled=false before building. */
    onboardingReadinessParams: string;
  };
}

export const DOCTRINE_DEFAULTS: DoctrineDefaults = {
  strength: {
    physicalTestIntervalWeeks: 12,
    useSubmaxE1rmIntraCycle: true,
  },
  conditioning: {
    model: "polarized",
    avoidZone3: true,
    inSeasonWeekly: { zone2: 1, highIntensity: 1, match: 1 },
    earlyOffSeason: { zone2: 2, zone3: 0, zone4_5: 1 },
    lateOffSeason: { zone2: 1, zone3: 0, zone4_5: 2 },
  },
  nutrition: {
    consistencyTarget: 0.8,
    philosophy: "consistency over perfection; ~80% adherence, not bodybuilder-strict",
  },
  movements: {
    strengthHypertrophyStaples: [
      "Barbell Bench Press",
      "Back Squat",
      "Pull-Ups",
      "Strict Shoulder Press",
    ],
    mobilityPreSeasonStaples: [
      "Front Squat",
      "Landmine Shoulder Press",
      "Bench-Supported DB Row",
      "Deadlift",
    ],
    avoided:
      "ego-lifting — reps performed outside prescribed RPE/E1RM limits with compromised mechanics",
  },
  voice: {
    style:
      "direct, objective, data-driven — a strategic performance auditor, not a hype man; no conversational padding or empty validation",
    bannedPhrases: ["no days off", "crush it", "go hard or go home"],
    warmthException:
      "in pain, injury, postpartum, or medical-red-flag moments, drop the auditor tone and be plainly warm and human",
  },
  coreBeliefs: [
    "Consistency over perfection — the 80/20 variance rule applies to both macros and training volume.",
    "Autoregulation over fixed load — daily readiness + submaximal E1RM dictate output; never hold a fixed load through systemic fatigue.",
    "Preservation of the athlete — CNS and connective-tissue health supersede acute performance metrics.",
  ],
  deload: {
    requireUserOptIn: true,
    autoOverrideEnabled: false,
  },
  deferred: {
    acwrWarningThreshold: 1.5,
    acwrOptimalBand: [0.8, 1.3],
    sleepDeprivationIntensityFactor: 0.85,
    note:
      "ACWR + sleep-intensity penalty deferred until training-load aggregation " +
      "and health-sync sleep signals exist (decided 2026-07-23).",
    onboardingReadinessParams:
      "P8 phase+baseline-submax at onboarding and P9 daily sleep-duration+stress " +
      "micro-adjustments are feature/schema work (new readiness_check columns) — " +
      "outside the doctrine-only pass; P9 automation must first reconcile with the " +
      "opt-in / no-auto-override principle.",
  },
};

/** Heading that anchors the doctrine block in both prompts (used by tests). */
export const COACH_DOCTRINE_HEADING = "COACH DOCTRINE";

/** Whole-number adherence percentage, e.g. 0.8 → 80. */
export function consistencyPercent(): number {
  return Math.round(DOCTRINE_DEFAULTS.nutrition.consistencyTarget * 100);
}

/**
 * Plan-shape doctrine for onboarding-plan (gemini-2.5-pro). NOT the coach-turn
 * prompt — this shapes the first Runway. Explicitly subordinate to the athlete
 * facts / level / injuries already in the plan prompt, so day-one plans never
 * over-prescribe intensity before the system learns the individual.
 */
export function planDoctrineBlock(): string {
  const d = DOCTRINE_DEFAULTS;
  const e = d.conditioning.earlyOffSeason;
  const l = d.conditioning.lateOffSeason;
  return `${COACH_DOCTRINE_HEADING} — method defaults (this is the DEFAULT shape; the athlete facts, level, ACTIVE INJURIES and banned keywords above OVERRIDE any of it — scale down or omit high-intensity work when level, readiness, or injuries warrant):
- Strength progression: build loads from submaximal working sets and track estimated 1RM (Epley) between tests; program true max retests only about every ${d.strength.physicalTestIntervalWeeks} weeks, never on day one.
- Periodization: place a planned back-off/deload around phase transitions — lighter volume, not an intensity spike. Deloads are a recommendation the athlete opts into, never forced.
- Conditioning is POLARIZED: mostly easy Zone-2 aerobic work plus a smaller dose of genuinely hard intervals; avoid the moderate Zone-3 "grey zone." Early phases favour aerobic base (about ${e.zone2}:${e.zone4_5} easy:hard sessions/week); peaking phases shift toward match-specific intensity (about ${l.zone2}:${l.zone4_5} easy:hard). Recovery/mobility slots are unaffected.
- Nutrition framing: consistency over perfection — about ${consistencyPercent()}% adherence is the target, not daily perfection.
- Staple movements: build strength/hypertrophy work around ${d.movements.strengthHypertrophyStaples.join(", ")}; mobility/pre-season around ${d.movements.mobilityPreSeasonStaples.join(", ")}. Avoid ${d.movements.avoided}.
- Preservation over performance: autoregulate rather than hold a fixed load through fatigue; the athlete's CNS and connective-tissue health outrank acute numbers — never program day-one maxes or grinder sets.`;
}
