// Tests for the Coaching Doctrine layer (2026-07-23).
// Pure offline test (module has zero runtime imports). The coach-chat cross-file
// checks read source text only.
// Run: deno test --no-config --allow-read=supabase/functions supabase/functions/_shared/coaching_doctrine.test.ts

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  COACH_DOCTRINE_HEADING,
  consistencyPercent,
  DOCTRINE_DEFAULTS,
  planDoctrineBlock,
} from "./coaching_doctrine.ts";

const COACH_CHAT_PATH = new URL("./../coach-chat/index.ts", import.meta.url).pathname;
const coachChatSource = Deno.readTextFileSync(COACH_CHAT_PATH);

// ── Structured defaults: the canonical numbers from Jax's interview ──────────

Deno.test("doctrine: strength defaults match the interview (submax E1RM; retest every 12wk)", () => {
  assertEquals(DOCTRINE_DEFAULTS.strength.physicalTestIntervalWeeks, 12);
  assertEquals(DOCTRINE_DEFAULTS.strength.useSubmaxE1rmIntraCycle, true);
});

Deno.test("doctrine: conditioning is polarized with NO grey zone in either off-season matrix", () => {
  const c = DOCTRINE_DEFAULTS.conditioning;
  assertEquals(c.model, "polarized");
  assertEquals(c.avoidZone3, true);
  // The whole point of polarized: zone 3 is 0 in both matrices.
  assertEquals(c.earlyOffSeason.zone3, 0);
  assertEquals(c.lateOffSeason.zone3, 0);
  // Early = aerobic-base emphasis; late = intensity emphasis (from the interview).
  assert(c.earlyOffSeason.zone2 > c.earlyOffSeason.zone4_5, "early off-season should favour Zone 2");
  assert(c.lateOffSeason.zone4_5 > c.lateOffSeason.zone2, "late off-season should favour high intensity");
});

Deno.test("doctrine: nutrition is 80% consistency, not perfection", () => {
  assertEquals(DOCTRINE_DEFAULTS.nutrition.consistencyTarget, 0.8);
  assertEquals(consistencyPercent(), 80);
});

Deno.test("doctrine: deloads are opt-in and never auto-override", () => {
  assertEquals(DOCTRINE_DEFAULTS.deload.requireUserOptIn, true);
  assertEquals(DOCTRINE_DEFAULTS.deload.autoOverrideEnabled, false);
});

Deno.test("doctrine: ACWR + sleep penalty are recorded but flagged deferred", () => {
  const d = DOCTRINE_DEFAULTS.deferred;
  assertEquals(d.acwrWarningThreshold, 1.5);
  assertEquals(d.acwrOptimalBand[0], 0.8);
  assertEquals(d.acwrOptimalBand[1], 1.3);
  assertEquals(d.sleepDeprivationIntensityFactor, 0.85);
  assert(/defer/i.test(d.note), "deferred note must say these are deferred");
});

// ── Plan-shape block: what onboarding-plan (gemini-2.5-pro) receives ─────────

Deno.test("plan doctrine block carries the method + is explicitly subordinate to athlete facts", () => {
  const b = planDoctrineBlock();
  assert(b.includes(COACH_DOCTRINE_HEADING), "must carry the doctrine heading");
  assert(/OVERRIDE/.test(b), "must state the athlete facts override the defaults");
  assert(/POLARIZED/.test(b), "must state conditioning is polarized");
  assert(/grey zone/i.test(b), "must name the avoided grey zone");
  assert(/submaximal/i.test(b), "must state submaximal E1RM progression");
  assert(b.includes("12 weeks"), "retest interval must interpolate from DEFAULTS");
  assert(b.includes("80%"), "nutrition target must interpolate from DEFAULTS");
  assert(/opt/i.test(b), "deloads must be opt-in");
});

Deno.test("plan doctrine block does NOT leak the deferred ACWR/sleep numbers into the prompt", () => {
  const b = planDoctrineBlock();
  assert(!/ACWR/i.test(b), "ACWR is deferred — must not appear in the plan prompt");
  assert(!b.includes("0.85"), "sleep penalty is deferred — must not appear in the plan prompt");
});

// ── Cross-file: coach-chat must actually carry the compact doctrine ──────────

Deno.test("coach-chat inlines the compact doctrine voice/judgment block", () => {
  assert(coachChatSource.includes(COACH_DOCTRINE_HEADING), "coach-chat must inline the doctrine heading");
  // Key stances present (qualitative — coach turn carries voice, not numbers).
  assert(/polarized/i.test(coachChatSource), "coach doctrine: polarized conditioning");
  assert(/opt in/i.test(coachChatSource), "coach doctrine: opt-in deloads");
  assert(/estimated 1RM/i.test(coachChatSource), "coach doctrine: E1RM progression");
  assert(/80% consistency/i.test(coachChatSource), "coach doctrine: 80% nutrition consistency");
  // Doctrine must declare itself subordinate (template that memory/safety override).
  assert(/OVERRIDE it as you learn/i.test(coachChatSource), "coach doctrine must be a template that gets overridden");
});

Deno.test("coach-chat does NOT wire the deferred ACWR/sleep thresholds", () => {
  assert(!/ACWR/i.test(coachChatSource), "ACWR is deferred — must not be in the coach prompt");
});

// ── Staple / avoided movements (Part 1) ─────────────────────────────────────

Deno.test("doctrine: staple movements are captured by phase; avoided = ego-lifting", () => {
  const m = DOCTRINE_DEFAULTS.movements;
  assert(m.strengthHypertrophyStaples.includes("Back Squat"), "strength staples include Back Squat");
  assert(m.strengthHypertrophyStaples.includes("Barbell Bench Press"), "strength staples include Bench");
  assert(m.mobilityPreSeasonStaples.includes("Front Squat"), "pre-season staples include Front Squat");
  assert(m.mobilityPreSeasonStaples.includes("Deadlift"), "pre-season staples include Deadlift");
  // Avoided is an EXECUTION principle, not a banned-movement list (safety_screen owns bans).
  assert(/ego-lifting/i.test(m.avoided), "avoided names ego-lifting");
  assert(/RPE|E1RM/i.test(m.avoided), "avoided is defined against RPE/E1RM limits");
});

// ── Coaching voice (Part 2) — auditor tone WITH a safety warmth exception ────

Deno.test("doctrine: voice is the auditor style, bans toxic-positivity clichés", () => {
  const v = DOCTRINE_DEFAULTS.voice;
  assert(/auditor/i.test(v.style), "voice style is a performance auditor");
  for (const p of ["no days off", "crush it", "go hard or go home"]) {
    assert(v.bannedPhrases.includes(p), `banned phrases include "${p}"`);
  }
});

Deno.test("doctrine: warmth exception protects pain/injury/postpartum/red-flag moments", () => {
  const w = DOCTRINE_DEFAULTS.voice.warmthException;
  assert(/warm/i.test(w), "exception restores warmth");
  assert(/postpartum/i.test(w) && /red[- ]?flag/i.test(w), "covers postpartum + medical red flags");
});

Deno.test("coach-chat carries the auditor voice AND the warmth exception (not cold in safety moments)", () => {
  assert(/performance auditor/i.test(coachChatSource), "coach voice: performance auditor");
  assert(/crush it/i.test(coachChatSource), "coach voice: bans the clichés (lists them)");
  // The reconciliation: warmth is preserved where it matters — this must NOT be dropped.
  assert(/plainly warm/i.test(coachChatSource), "coach voice keeps a warmth exception for vulnerable moments");
  assert(/postpartum/i.test(coachChatSource), "warmth exception names postpartum context");
});

// ── Core beliefs (Part 3) ───────────────────────────────────────────────────

Deno.test("doctrine: three core beliefs (consistency / autoregulation / preservation)", () => {
  const b = DOCTRINE_DEFAULTS.coreBeliefs;
  assertEquals(b.length, 3);
  const joined = b.join(" ").toLowerCase();
  assert(joined.includes("consistency over perfection"), "belief: consistency over perfection");
  assert(joined.includes("autoregulation over fixed load"), "belief: autoregulation over fixed load");
  assert(/cns|connective/.test(joined), "belief: preservation of the athlete (CNS/connective tissue)");
});

Deno.test("coach-chat carries the non-negotiables (preservation outranks acute numbers)", () => {
  assert(/connective-tissue/i.test(coachChatSource), "coach doctrine: connective-tissue preservation");
  assert(/autoregulate over fixed load/i.test(coachChatSource), "coach doctrine: autoregulation");
});

// ── Plan block now carries staples + preservation ───────────────────────────

Deno.test("plan doctrine block carries staples + preservation-over-performance", () => {
  const b = planDoctrineBlock();
  assert(b.includes("Back Squat") && b.includes("Front Squat"), "plan block lists staples by phase");
  assert(/ego-lifting/i.test(b), "plan block names the avoided pattern");
  assert(/connective-tissue/i.test(b), "plan block states preservation over performance");
});

// ── Part 4 (onboarding/readiness params) is DEFERRED, not silently built ─────

Deno.test("doctrine: Part 4 onboarding/readiness params recorded as deferred feature/schema work", () => {
  const note = DOCTRINE_DEFAULTS.deferred.onboardingReadinessParams;
  assert(/schema/i.test(note), "must flag the schema dependency");
  assert(/auto-override|opt-in/i.test(note), "must flag the reconcile with no-auto-override");
  // And it must NOT have leaked into the prompts as if it were live behaviour.
  assert(!/subjective stress/i.test(planDoctrineBlock()), "P9 stress input must not be wired into the plan prompt");
});
