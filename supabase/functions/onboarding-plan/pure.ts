// Pure helpers for the onboarding-plan edge function (blocking plan generator).
//
// Same convention as onboarding-intake/pure.ts / memory-maintenance/pure.ts:
// the unit-testable parts of the function's own logic — input validation,
// prompt builders, model-output parsers with hallucination guards, the
// week/split clamps, and the deterministic fallback plan. The I/O wiring
// (HTTP, model calls, Supabase writes) lives in ./index.ts.
//
// Only pure imports (decision_parse is a zero-I/O module). Safe to run with
// `deno test --no-config supabase/functions/onboarding-plan/pure.test.ts`.

import { safeParseDecision } from "../_shared/decision_parse.ts";
import { planDoctrineBlock } from "../_shared/coaching_doctrine.ts";

// ── Constants (single source of truth, regression-pinned by tests) ───────────

export const PLAN_TEXT_MAX = 2000;         // defensive input ceiling per free-text field
export const PLAN_MIN_WEEKS = 4;
export const PLAN_MAX_WEEKS = 16;
export const PLAN_DEFAULT_WEEKS = 8;
export const DEFAULT_TRAINING_DAYS = 3;    // when training_days_per_week is null
export const MIN_TRAINING_DAYS = 1;
export const MAX_TRAINING_DAYS = 7;
export const GOAL_TEXT_MAX = 300;
export const GOAL_METRIC_MAX = 100;
export const GOAL_TARGET_MAX = 100;
export const RATIONALE_MAX = 400;          // agent_program_state.coach_rationale ceiling (spec)
export const PHASE_NAME_MAX = 80;
export const BLOCK_INTENT_MAX = 200;
export const SPLIT_SLOT_MAX = 40;
export const CARD_TITLE_MAX = 120;
export const CARD_NOTE_MAX = 400;
export const CARD_EXERCISE_NAME_MAX = 120;
export const CARD_PRESCRIPTION_MAX = 600;
export const CARD_MAX_EXERCISES = 12;
export const FALLBACK_GOAL_TEXT = "Get consistently stronger and fitter";
export const FALLBACK_SPLIT_SLOT = "full-body";

const WEEK_MS = 604800000;

// ── Types ─────────────────────────────────────────────────────────────────────

export type GoalArchetype = "event" | "target" | "timeframe" | "open";
export const GOAL_ARCHETYPES: readonly GoalArchetype[] = ["event", "target", "timeframe", "open"];

// Per-exercise logging vocabulary (mirrors coach-chat's write_card contract +
// CoachScreen's log_type reader). Single source of truth for the card parser.
export type CardLogType = "weight_reps" | "distance_time" | "time" | "reps" | "none";
export const CARD_LOG_TYPES: readonly CardLogType[] = [
  "weight_reps",
  "distance_time",
  "time",
  "reps",
  "none",
];

// Goal-fit modality (D4, docs/plan-alive-system.md §1): the plan prompt derives
// the split's modality MIX from the goal archetype+metric so a running-test
// goal can never receive a lifter's split by default.
export type GoalModality = "conditioning" | "strength" | "balanced";

export interface GoalResult {
  archetype: GoalArchetype;
  goal_text: string;
  metric: string | null;
  target_value: string | null;
  deadline: string | null; // YYYY-MM-DD, strictly in the future, or null
}

export type WeaknessKind = "niggle" | "focus" | "none";

export interface WeaknessResult {
  kind: WeaknessKind;
  body_part: string | null;   // required (non-empty) for kind='niggle'
  description: string | null; // niggle detail; caller falls back to raw weaknessText
  focus_text: string | null;  // required (non-empty) for kind='focus'
}

export interface PlanPhase {
  phase_index: number;  // 1-based (matches the 20260623 migration comment + existing prod rows), re-indexed deterministically
  phase_name: string;
  block_intent: string;
  weeks?: number;
}

export interface TodayCardExercise {
  name: string;
  prescription: string;
  log_type?: CardLogType; // absent when the model omitted it or emitted garbage (client infers)
}

export interface TodayCard {
  type: string;
  title: string;
  coach_note: string;
  exercises: TodayCardExercise[];
}

export interface ParsedPlan {
  program_length_weeks: unknown;  // raw — clamped by clampWeeks
  phases: PlanPhase[];
  split: unknown;                 // raw — forced by forceSplitLength
  coach_rationale: string;
  today_card: TodayCard | null;
}

export interface FallbackPlan {
  program_length_weeks: number;
  phases: PlanPhase[];
  split: string[];
  coach_rationale: string;
}

export type ParseEnvelope<T> =
  | { ok: true; result: T }
  | { ok: false; error: string };

// ── UUID / body validation (onboarding-intake/pure.ts convention) ────────────

/** Strict UUID validation: 8-4-4-4-12 hex digits. */
export function isValidUUID(s: unknown): boolean {
  if (typeof s !== "string") return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.trim());
}

/**
 * Validate the invoke body. Returns an error string on the first validation
 * failure, or null if the body is well-formed enough to proceed.
 * All three text fields are optional (goal falls back to profile.goal).
 */
export function validatePlanBody(body: unknown): string | null {
  if (body === null || body === undefined) return "body must not be null";
  if (typeof body !== "object" || Array.isArray(body)) return "body must be an object";
  const b = body as Record<string, unknown>;

  const userId = typeof b.user_id === "string" ? b.user_id.trim() : "";
  if (!userId) return "missing user_id";
  if (!isValidUUID(userId)) return "user_id must be a UUID";

  for (const key of ["eventText", "weaknessText", "freeText"] as const) {
    if (b[key] !== undefined && b[key] !== null && typeof b[key] !== "string") {
      return `${key} must be a string`;
    }
  }
  return null;
}

/** Normalise a free-text field: trim, collapse blank-line runs, hard-cap. */
export function normalizePlanText(t: unknown): string {
  if (typeof t !== "string") return "";
  const collapsed = t.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return collapsed.slice(0, PLAN_TEXT_MAX);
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

// ── Date helpers ──────────────────────────────────────────────────────────────

/**
 * Normalise a model-emitted deadline. Valid ⇢ the YYYY-MM-DD string; anything
 * else (bad type, bad format, unparseable, today-or-past) ⇢ null. The
 * future-only rule is the hallucination guard: a model that "resolves" a
 * relative date into the past produces a null deadline, never a bogus one.
 */
export function normalizeDeadline(value: unknown, todayIso: string): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(s);
  if (Number.isNaN(t)) return null;
  const today = todayIso.slice(0, 10);
  if (s <= today) return null; // must be strictly in the future
  return s;
}

/** Whole weeks from today to deadline (rounded). Null when not computable. */
export function weeksUntil(deadline: string | null, todayIso: string): number | null {
  if (!deadline) return null;
  const ms = Date.parse(deadline) - Date.parse(todayIso.slice(0, 10));
  if (Number.isNaN(ms)) return null;
  return Math.round(ms / WEEK_MS);
}

// ── Guardrail: clampWeeks ─────────────────────────────────────────────────────

/**
 * Program length in weeks, always 4..16.
 *   - model gave a finite number → rounded + clamped
 *   - else, a deadline exists → weeks-to-deadline, clamped
 *   - else → PLAN_DEFAULT_WEEKS (8)
 */
export function clampWeeks(
  n: unknown,
  deadline: string | null,
  todayIso: string,
): number {
  const clamp = (x: number) =>
    Math.min(PLAN_MAX_WEEKS, Math.max(PLAN_MIN_WEEKS, Math.round(x)));

  if (typeof n === "number" && Number.isFinite(n)) return clamp(n);

  const w = weeksUntil(deadline, todayIso);
  if (w !== null) return clamp(w);

  return PLAN_DEFAULT_WEEKS;
}

// ── Guardrail: forceSplitLength ───────────────────────────────────────────────

/** Clamp the training-days count to 1..7 int; null/garbage → DEFAULT_TRAINING_DAYS. */
export function normalizeDays(days: unknown): number {
  // null/undefined/'' Number-coerce to 0/NaN — but the intent is "not set",
  // which must land on the default (3/week), not the 1-day floor.
  if (days === null || days === undefined) return DEFAULT_TRAINING_DAYS;
  if (typeof days === "string" && days.trim() === "") return DEFAULT_TRAINING_DAYS;
  const n = typeof days === "number" ? days : Number(days);
  if (!Number.isFinite(n)) return DEFAULT_TRAINING_DAYS;
  const i = Math.trunc(n);
  if (i < MIN_TRAINING_DAYS) return MIN_TRAINING_DAYS;
  if (i > MAX_TRAINING_DAYS) return MAX_TRAINING_DAYS;
  return i;
}

/**
 * Force the split array to EXACTLY `days` entries: keep valid string slots
 * (trimmed, capped), truncate overshoot, pad shortfall with 'full-body'.
 * Non-array / garbage input ⇒ all-'full-body' split of the right length.
 */
export function forceSplitLength(split: unknown, days: number): string[] {
  const d = normalizeDays(days);
  const out: string[] = [];
  if (Array.isArray(split)) {
    for (const v of split) {
      if (out.length >= d) break;
      if (typeof v !== "string") continue;
      const s = v.trim().slice(0, SPLIT_SLOT_MAX).trim();
      if (s) out.push(s);
    }
  }
  while (out.length < d) out.push(FALLBACK_SPLIT_SLOT);
  return out;
}

// ── Guardrail: deterministic fallback plan ────────────────────────────────────

// Template split by days/week. 'mobility' takes the last slot when a weakness
// or niggle was captured and there are at least 3 training days (never trades
// a strength day away on a 1–2 day schedule).
export function fallbackSplit(days: number, hasWeakness: boolean): string[] {
  const d = normalizeDays(days);
  const templates: Record<number, string[]> = {
    1: ["full-body"],
    2: ["full-body", "full-body"],
    3: ["full-body", "full-body", "full-body"],
    4: ["upper", "lower", "upper", "lower"],
    5: ["upper", "lower", "push", "pull", "legs"],
    6: ["push", "pull", "legs", "push", "pull", "legs"],
    7: ["push", "pull", "legs", "upper", "lower", "conditioning", "recovery"],
  };
  const split = [...templates[d]];
  if (hasWeakness && d >= 3) split[split.length - 1] = "mobility";
  return split;
}

/** Distribute total weeks over a Base/Build/Peak arc (each phase ≥ 1 week). */
export function fallbackPhaseWeeks(weeks: number): { base: number; build: number; peak: number } {
  const w = Math.min(PLAN_MAX_WEEKS, Math.max(PLAN_MIN_WEEKS, Math.round(weeks)));
  const peak = Math.max(1, Math.floor(w / 4));
  const build = Math.max(1, Math.floor((w - peak) / 2));
  const base = w - build - peak;
  return { base, build, peak };
}

/**
 * Deterministic skeleton for when the pro model fails or returns invalid JSON.
 * plan_exists must still land true — the athlete always gets a plan.
 * No today_card in the fallback (Today's 'Build' state covers it).
 */
export function buildFallbackPlan(
  days: number,
  weeks: number,
  hasWeakness: boolean,
): FallbackPlan {
  const d = normalizeDays(days);
  const { base, build, peak } = fallbackPhaseWeeks(weeks);
  const total = base + build + peak;

  const phases: PlanPhase[] = [
    {
      phase_index: 1,
      phase_name: "Base",
      block_intent: "Build movement quality, work capacity and consistent training rhythm.",
      weeks: base,
    },
    {
      phase_index: 2,
      phase_name: "Build",
      block_intent: "Progressively add load and volume on the main patterns.",
      weeks: build,
    },
    {
      phase_index: 3,
      phase_name: "Peak",
      block_intent: "Sharpen intensity and consolidate the block's gains.",
      weeks: peak,
    },
  ];

  const rationale =
    (`A ${total}-week Base/Build/Peak arc at ${d} day${d === 1 ? "" : "s"}/week. ` +
      `Start simple, earn intensity, then sharpen.` +
      (hasWeakness && d >= 3 ? " One slot each week is reserved for mobility/prehab." : ""))
      .slice(0, RATIONALE_MAX);

  return {
    program_length_weeks: total,
    phases,
    split: fallbackSplit(d, hasWeakness),
    coach_rationale: rationale,
  };
}

// ── Fence stripping (intake.ts convention) ────────────────────────────────────

export function stripJsonFences(raw: string): string {
  let cleaned = raw.trim();
  const fenceOpen = cleaned.match(/^```(?:json)?\s*\n/);
  const fenceClose = cleaned.match(/\n```\s*$/);
  if (fenceOpen) cleaned = cleaned.slice(fenceOpen[0].length);
  if (fenceClose) cleaned = cleaned.slice(0, cleaned.length - fenceClose[0].length);
  return cleaned.trim();
}

function parseJsonObject(raw: unknown): ParseEnvelope<Record<string, unknown>> {
  if (typeof raw !== "string" || raw.trim() === "") {
    return { ok: false, error: "empty or non-string model response" };
  }
  const parse = safeParseDecision<unknown>(stripJsonFences(raw));
  if (!parse.ok) return { ok: false, error: `JSON parse failed: ${parse.error}` };
  const obj = parse.decision;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { ok: false, error: "response is not a JSON object" };
  }
  return { ok: true, result: obj as Record<string, unknown> };
}

function capString(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, max).trim();
  return s === "" ? null : s;
}

// ── Goal extraction: prompt + parser + fallback ───────────────────────────────

export function buildGoalPrompt(input: {
  eventText: string;
  freeText: string;
  profileGoal: string;
  todayIso: string;
}): { system: string; user: string } {
  const system =
    `You extract ONE structured training goal from what an athlete wrote during onboarding.
You write NOTHING from your own knowledge. If a fact is not in the athlete's text, leave the field null. NEVER invent a deadline, metric or target the athlete did not state.

OUTPUT — respond with ONLY a JSON object (no prose, no markdown fence) with these exact keys:

  archetype: "event" | "target" | "timeframe" | "open"
      event     — a dated occasion drives the goal (race, competition, season start, wedding, holiday). Requires a resolvable deadline.
      target    — a measurable number drives the goal (bodyweight, a lift, a time) with no fixed calendar date.
      timeframe — a rough time window ("in about 3 months", "by summer") without a specific dated event.
      open      — anything else, including "just get fitter".

  goal_text: string
      The goal in ONE short sentence (≤ ${GOAL_TEXT_MAX} chars), in the athlete's own terms.

  metric: string | null
      What is measured ("bodyweight_kg", "5k_time", "back_squat_1rm"). Null when nothing measurable was stated.

  target_value: string | null
      The stated target ("80", "sub-20:00", "140kg"). Null when not stated.

  deadline: string | null
      The date the goal points at, resolved to YYYY-MM-DD using today's date (given below) for relative phrases ("in 10 weeks", "mid-September"). Null when no date was stated. Never a past date.

HARD RULES:
- Output is JSON only. No prose.
- Do not infer health, body composition or motivations the athlete didn't share.
- If the text is empty or carries no goal, use archetype "open" and the closest honest goal_text you can quote from the profile goal.`;

  const user =
    `Today's date: ${input.todayIso.slice(0, 10)}\n` +
    `Profile goal (from onboarding pickers): """${input.profileGoal || "(none)"}"""\n` +
    `Event / goal text the athlete typed: """${input.eventText || "(none)"}"""\n` +
    `Anything else they typed: """${input.freeText || "(none)"}"""\n\n` +
    `Respond with ONLY the JSON object described above.`;
  return { system, user };
}

/**
 * Parse + hard-guard the goal extraction.
 *   - archetype must be one of the 4 → else 'open'
 *   - deadline must be YYYY-MM-DD and strictly in the future → else null
 *   - archetype 'event' with no surviving deadline downgrades to 'open'
 *   - empty goal_text fails the parse (caller uses the deterministic fallback)
 */
export function parseGoalResponse(raw: unknown, todayIso: string): ParseEnvelope<GoalResult> {
  const parsed = parseJsonObject(raw);
  if (!parsed.ok) return parsed;
  const o = parsed.result;

  const goal_text = capString(o.goal_text, GOAL_TEXT_MAX);
  if (!goal_text) return { ok: false, error: "goal_text missing or empty" };

  let archetype: GoalArchetype = "open";
  if (typeof o.archetype === "string" && (GOAL_ARCHETYPES as readonly string[]).includes(o.archetype)) {
    archetype = o.archetype as GoalArchetype;
  }

  const deadline = normalizeDeadline(o.deadline, todayIso);
  if (archetype === "event" && deadline === null) archetype = "open";

  return {
    ok: true,
    result: {
      archetype,
      goal_text,
      metric: capString(o.metric, GOAL_METRIC_MAX),
      target_value: capString(
        typeof o.target_value === "number" ? String(o.target_value) : o.target_value,
        GOAL_TARGET_MAX,
      ),
      deadline,
    },
  };
}

/** Deterministic goal when the flash-lite call fails entirely. */
export function fallbackGoal(profileGoal: unknown): GoalResult {
  const fromProfile = capString(profileGoal, GOAL_TEXT_MAX);
  return {
    archetype: "open",
    goal_text: fromProfile ?? FALLBACK_GOAL_TEXT,
    metric: null,
    target_value: null,
    deadline: null,
  };
}

// ── Deterministic goal rescue (model-outage fallback) ─────────────────────────
//
// Live-fire 2026-07: a transient flash-lite outage nulled goal extraction while
// the pro plan call in the SAME request succeeded. The old fallback was
// fallbackGoal(profile.goal) → goal_text 'maintain', archetype 'open' — the
// typed event ("Bronco fitness test on 2026-09-07, need sub 5:00") was lost
// entirely and the plan went generic. rescueGoalFromText is the replacement:
// a zero-model, regex-only extraction from the athlete's own typed text, so an
// outage degrades to "structured but unpolished" instead of "goal lost".

export const RESCUE_GOAL_TEXT_MAX = 200;

const MONTH_INDEX: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

// Month-name date styles: "12 Sep" / "12th September 2026" (day first) and
// "Sep 12" / "September 12, 2026" (month first). [a-z]* swallows the rest of
// the month word ("Sept", "September"); the ordinal suffix is optional.
const RESCUE_DAY_FIRST_RE =
  /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s*(\d{4}))?\b/gi;
const RESCUE_MONTH_FIRST_RE =
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?\b/gi;

// Target styles, most specific first so "sub 5:00" never truncates to "sub 5":
// sub-times, sub-numbers, "under N[unit]", "XxBW" multiples, plain "N kg/km".
const RESCUE_TARGET_RES: readonly RegExp[] = [
  /\bsub[\s-]?\d{1,2}:\d{2}(?::\d{2})?\b/i,
  /\bsub[\s-]?\d+(?:\.\d+)?\s?(?:kg|km|k|s|min(?:s|utes)?)?\b/i,
  /\bunder\s*\d+(?:\.\d+)?(?:\s?(?:kgs?|km|lbs?|%|min(?:s|utes)?|sec(?:s|onds)?))?\b/i,
  /\b\d+(?:\.\d+)?\s?[x×]\s?bw\b/i,
  /\b\d+(?:\.\d+)?\s?(?:kg|km)\b/i,
];

/** YYYY-MM-DD when (y, m, d) is a real calendar date (round-trip check), else null. */
function validDateString(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Resolve a month-name date match. Explicit year: validate + strictly-future
 * (a stated past year is rejected outright, never rolled over). No year: the
 * next occurrence — this year if still strictly ahead, else next year (the
 * strictly-future rule mirrors normalizeDeadline).
 */
function resolveMonthNameDate(
  day: number,
  monthName: string,
  yearRaw: string | undefined,
  today: string,
): string | null {
  const month = MONTH_INDEX[monthName.toLowerCase().slice(0, 3)];
  if (!month) return null;
  if (yearRaw) {
    const iso = validDateString(Number(yearRaw), month, day);
    return iso && iso > today ? iso : null;
  }
  const todayYear = Number(today.slice(0, 4));
  const thisYear = validDateString(todayYear, month, day);
  if (thisYear && thisYear > today) return thisYear;
  const nextYear = validDateString(todayYear + 1, month, day);
  return nextYear && nextYear > today ? nextYear : null;
}

/**
 * First valid, strictly-future date in the text: ISO YYYY-MM-DD wins, then
 * day-first month names, then month-first. Past/invalid candidates are skipped
 * (never "repaired") — same hallucination stance as normalizeDeadline.
 */
export function findRescueDate(text: string, todayIso: string): string | null {
  if (typeof text !== "string" || !text) return null;
  const today = todayIso.slice(0, 10);

  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const iso = validDateString(Number(m[1]), Number(m[2]), Number(m[3]));
    if (iso && iso > today) return iso;
  }
  for (const m of text.matchAll(RESCUE_DAY_FIRST_RE)) {
    const iso = resolveMonthNameDate(Number(m[1]), m[2], m[3], today);
    if (iso) return iso;
  }
  for (const m of text.matchAll(RESCUE_MONTH_FIRST_RE)) {
    const iso = resolveMonthNameDate(Number(m[2]), m[1], m[3], today);
    if (iso) return iso;
  }
  return null;
}

/** First target-looking phrase in the text ("sub 5:00", "under 90kg", "2xBW", "140 kg"). */
export function findRescueTarget(text: string): string | null {
  if (typeof text !== "string" || !text) return null;
  for (const re of RESCUE_TARGET_RES) {
    const m = text.match(re);
    if (m) {
      const t = m[0].trim().slice(0, GOAL_TARGET_MAX).trim();
      if (t) return t;
    }
  }
  return null;
}

/**
 * Deterministic rescue when the goal-extraction model path fails (even after
 * the retry in index.ts). Replaces the bare profile.goal fallback:
 *   1. eventText non-empty → goal_text is the athlete's text verbatim
 *      (trimmed, ≤ RESCUE_GOAL_TEXT_MAX); archetype 'event' when a valid
 *      future date was found in eventText/freeText, else 'target' when a
 *      target phrase was found, else 'open'.
 *   2. else freeText with goal-ish content (≥3 consecutive letters) →
 *      goal_text from freeText, archetype 'open' (date/target still attached
 *      when present — they feed clampWeeks / the plan prompt).
 *   3. else → fallbackGoal(profileGoal), exactly the old behaviour.
 * metric stays null throughout: the rescue quotes the athlete, it never
 * invents measurements. goalModality() keys off goal_text, so a rescued
 * "Bronco…" goal still drives a conditioning-dominant plan.
 */
export function rescueGoalFromText(
  eventText: string,
  freeText: string,
  profileGoal: unknown,
  todayIso: string,
): GoalResult {
  const event = typeof eventText === "string" ? eventText.trim() : "";
  const free = typeof freeText === "string" ? freeText.trim() : "";

  const deadline = findRescueDate(event, todayIso) ?? findRescueDate(free, todayIso);
  const target = findRescueTarget(event) ?? findRescueTarget(free);

  if (event) {
    return {
      archetype: deadline ? "event" : (target ? "target" : "open"),
      goal_text: event.slice(0, RESCUE_GOAL_TEXT_MAX).trim(),
      metric: null,
      target_value: target,
      deadline,
    };
  }
  if (free && /[a-z]{3,}/i.test(free)) {
    return {
      archetype: "open",
      goal_text: free.slice(0, RESCUE_GOAL_TEXT_MAX).trim(),
      metric: null,
      target_value: target,
      deadline,
    };
  }
  return fallbackGoal(profileGoal);
}

// ── Weakness classification: prompt + parser ──────────────────────────────────

export function buildWeaknessPrompt(weaknessText: string): { system: string; user: string } {
  const system =
    `You classify ONE short athlete note about a weakness, niggle or focus area.
You write NOTHING from your own knowledge. If the note doesn't clearly fit, use kind "none". NEVER invent a body part the athlete did not name.

OUTPUT — respond with ONLY a JSON object (no prose, no markdown fence) with these exact keys:

  kind: "niggle" | "focus" | "none"
      niggle — a body-part complaint that isn't a diagnosed injury ("cranky left knee", "tight lower back", "shoulder clicks overhead").
      focus  — a training emphasis they want prioritised ("weak posterior chain", "want bigger arms", "core is my weak point").
      none   — chit-chat, deferrals, or nothing classifiable.

  body_part: string | null
      For kind "niggle": the body part they named, with side when stated ("left knee", "lower back"). Null otherwise. REQUIRED for a niggle — if no body part was named, use kind "focus" or "none" instead.

  description: string | null
      For kind "niggle": their complaint in one sentence. Null otherwise.

  focus_text: string | null
      For kind "focus": the emphasis as ONE short goal-shaped sentence ("Build a stronger posterior chain"). Null otherwise. REQUIRED for a focus.

HARD RULES:
- Output is JSON only. No prose.
- Do not diagnose. Do not infer severity. Do not add body parts or emphases that weren't stated.`;

  const user =
    `Athlete note:\n"""${weaknessText}"""\n\n` +
    `Respond with ONLY the JSON object described above.`;
  return { system, user };
}

/**
 * Parse + hard-guard the weakness classification.
 *   - kind must be niggle|focus|none → else 'none'
 *   - niggle without a body_part → 'none' (never invent a ledger row)
 *   - focus without focus_text → 'none'
 */
export function parseWeaknessResponse(raw: unknown): ParseEnvelope<WeaknessResult> {
  const parsed = parseJsonObject(raw);
  if (!parsed.ok) return parsed;
  const o = parsed.result;

  let kind: WeaknessKind = "none";
  if (o.kind === "niggle" || o.kind === "focus" || o.kind === "none") kind = o.kind;

  const body_part = capString(o.body_part, 200);
  const description = capString(o.description, 500);
  const focus_text = capString(o.focus_text, GOAL_TEXT_MAX);

  if (kind === "niggle" && !body_part) kind = "none";
  if (kind === "focus" && !focus_text) kind = "none";

  if (kind === "none") {
    return { ok: true, result: { kind: "none", body_part: null, description: null, focus_text: null } };
  }
  if (kind === "niggle") {
    return { ok: true, result: { kind, body_part, description, focus_text: null } };
  }
  return { ok: true, result: { kind, body_part: null, description: null, focus_text } };
}

// ── Goal-fit modality detection (D4) ──────────────────────────────────────────

// Conditioning-flavoured goal markers: running/engine tests and aerobic events.
const CONDITIONING_GOAL_RE =
  /\b(run(?:ning|s)?|bronco|shuttle|beep|yo\s?yo|5\s?k|10\s?k|marathon|row(?:ing|er)?|erg|hyrox|conditioning|engine|sprint(?:s|ing)?)\b/i;

// Strength-flavoured goal markers: the big lifts and strength-test vocabulary.
const STRENGTH_GOAL_RE =
  /\b(squat(?:s|ting)?|bench|deadlift(?:s|ing)?|press(?:es|ing)?|1\s?rm|total|strength)\b/i;

/**
 * Classify the goal's dominant modality from goal_text + metric.
 * Conditioning wins ties (an engine-test goal that mentions lifting still needs
 * a conditioning-dominant runway); no marker at all ⇒ balanced. Pure, null-safe.
 * Separators (snake_case metrics like "5k_time", hyphens, colons) normalize to
 * spaces first — underscores are word chars and would silently defeat \b.
 */
export function goalModality(goalText: unknown, metric: unknown): GoalModality {
  const hay = `${typeof goalText === "string" ? goalText : ""} ${
    typeof metric === "string" ? metric : ""
  }`.toLowerCase().replace(/[_\-:/]+/g, " ");
  if (CONDITIONING_GOAL_RE.test(hay)) return "conditioning";
  if (STRENGTH_GOAL_RE.test(hay)) return "strength";
  return "balanced";
}

/**
 * The MODALITY MIX directive injected into the plan prompt's split rules.
 * Dominant modality must own at least ceil(days/2) split slots. On scarce
 * weeks (2–3 days) the dominant variants steer toward COMPOUND slots
 * ("X + Y") instead of crowding the other modality out of the week.
 */
export function modalityDirective(modality: GoalModality, days: number): string {
  const d = normalizeDays(days);
  const dominant = Math.ceil(d / 2);
  if (modality === "conditioning") {
    return `MODALITY MIX — CONDITIONING-DOMINANT: this goal is a running/conditioning test. At least ${dominant} of the ${d} split slots must be running/conditioning sessions forming a week-on-week progression toward the test distance/time; lifting supports the engine, it never dominates the week. When ${d} days/week can't fit both, pair modalities in a slot (e.g. "lower + conditioning") rather than crowding strength out of the week entirely — max two per slot.`;
  }
  if (modality === "strength") {
    return `MODALITY MIX — STRENGTH-DOMINANT: this goal is a strength test. At least ${dominant} of the ${d} split slots must be strength sessions building the target lift(s); conditioning supports recovery and work capacity, it never dominates the week. When ${d} days/week can't fit both, pair modalities in a slot (e.g. "upper + conditioning") rather than crowding conditioning out of the week entirely — max two per slot.`;
  }
  return `MODALITY MIX — BALANCED: no single test dominates this goal. Distribute the split sensibly across strength and conditioning; neither modality should crowd out the other.`;
}

// ── Compound split slots (max 2 modalities per slot, " + "-joined) ────────────

export const MAX_SLOT_MODALITIES = 2;

/**
 * Split a split-slot into its modalities. A COMPOUND slot names at most TWO
 * modalities joined by "+", "&", "/" or a standalone " and " ("upper +
 * conditioning", "lower/cond", "Upper and Engine") — athletes doubling up on
 * scarce training days. Each modality that day is its own SEPARATE session
 * (never blended into one card).
 *
 * Tolerates object slots ({ focus }, { name }, … — TrainingScreen's slotLabel
 * keys) and garbage (non-string/non-object, blank → empty array). Output is
 * trimmed, lowercased, deduped, capped at MAX_SLOT_MODALITIES.
 *
 * NOTE: copied into memory-maintenance/pure.ts (cross-function imports are not
 * used in this repo — sharing goes via _shared/). Keep the two in sync.
 */
export function splitSlotModalities(slot: unknown): string[] {
  let label: string | null = null;
  if (typeof slot === "string") {
    label = slot;
  } else if (slot && typeof slot === "object" && !Array.isArray(slot)) {
    const s = slot as Record<string, unknown>;
    for (const k of ["focus", "name", "title", "label", "type"]) {
      if (typeof s[k] === "string" && (s[k] as string).trim()) {
        label = s[k] as string;
        break;
      }
    }
  }
  if (label === null) return [];
  const parts = label
    .replace(/\s+and\s+/gi, "+") // standalone " and " only; never inside a word
    .split(/\s*[+&/]\s*/)
    .map((p) => p.trim().toLowerCase())
    .filter((p) => p.length > 0);
  const out: string[] = [];
  for (const p of parts) {
    if (out.includes(p)) continue; // dedupe ("upper + upper" → one)
    out.push(p);
    if (out.length >= MAX_SLOT_MODALITIES) break;
  }
  return out;
}

// ── Honest seed-card type (derived from split[0], never trusted) ─────────────
//
// Live-fire 2026-07: an onboarding seed card carried conditioning content
// (incline treadmill walk, KB swings, farmer carry) but workout_type
// 'strength' — validateTodayCard's `capString(v.type, 40) ?? "strength"`
// trusted the model. The label is now DERIVED from the split, exactly the way
// memory-maintenance derives daily-card types (splitSlotModalities +
// slotWorkoutType conventions).

/**
 * Slot modality label → agent_workout_cards.workout_type. Mirrors
 * memory-maintenance/index.ts slotWorkoutType — keep the two in sync.
 */
export function modalityWorkoutType(label: string): string {
  const l = String(label ?? "").toLowerCase();
  if (/conditioning|engine|run/.test(l)) return "conditioning";
  if (/mobility/.test(l)) return "mobility";
  if (/rehab/.test(l)) return "rehab-prehab";
  return "strength";
}

/**
 * The seed card is day 1 of the plan, so its slot is split[0]. The type is the
 * slot's modality — the model's own type string is IGNORED, with one
 * exception: on a COMPOUND slot ("upper + conditioning") the model's type is
 * kept when it matches one of the slot's modalities (it chose which half to
 * seed), else the first modality wins.
 *
 * NOTE: this is TYPE HONESTY only — the label must match what the system
 * tracks (split slot ↔ workout_type). A content mismatch (e.g. treadmill +
 * swings programmed on an 'upper' slot) is NOT corrected here; the exercises
 * are the model's content and the safety screen/backstop govern them.
 */
export function deriveSeedCardType(split: unknown, modelType: unknown): string {
  const first = Array.isArray(split) ? split[0] ?? null : null;
  const modalities = splitSlotModalities(first);
  if (modalities.length === 0) return "strength"; // degenerate slot — honest default
  const types = modalities.map(modalityWorkoutType);
  if (types.length > 1) {
    const m = typeof modelType === "string" ? modelType.trim().toLowerCase() : "";
    if (m && types.includes(m)) return m;
  }
  return types[0];
}

// ── Plan generation: prompt + parser ──────────────────────────────────────────

export interface PlanPromptInput {
  todayIso: string;
  goal: GoalResult;
  level: string | null;
  equipment: string | null;
  days: number;
  sessionMinutes: number | null;
  injuries: { body_part: string; description: string; severity: string }[];
  safetyHints: { body_part: string; banned_keywords: string[] }[];
  memories: { category: string; content: string }[];
  weaknessNote: string | null; // niggle/focus summary, or null
  modality?: GoalModality;     // goal-fit mix (D4); defaults to "balanced"
}

export function buildPlanPrompt(input: PlanPromptInput): { system: string; user: string } {
  const modality = modalityDirective(input.modality ?? "balanced", input.days);
  const system =
    `You are a strength & conditioning coach designing a macro training plan for one athlete. Use ONLY the athlete facts given; invent nothing about the athlete.

OUTPUT — respond with ONLY a JSON object (no prose, no markdown fence) with these exact keys:

  program_length_weeks: integer
      Total plan length, ${PLAN_MIN_WEEKS}..${PLAN_MAX_WEEKS}. When a goal deadline exists, fit the runway to it.

  phases: array of { phase_index: integer (1-based), phase_name: string, block_intent: string }
      2–4 phases forming a sensible arc toward the goal (e.g. Base → Build → Peak). block_intent is one sentence: the qualitative job of that block.

  split: array of strings, EXACTLY ${input.days} entries
      The weekly focus skeleton, one entry per training day, in order. Vocabulary: "upper", "lower", "full-body", "push", "pull", "legs", "conditioning", "mobility", "recovery". ${input.weaknessNote ? "Include one mobility/prehab slot for the flagged weakness." : ""}
      ${modality}
      A split slot MAY pair two modalities as "X + Y" (e.g. "upper + conditioning") when training days are scarce relative to the goal's demands — each becomes a separate session that day; never pair more than two; recovery/mobility days stay single.
      Never stack the same heavy lower-body focus on consecutive slots.

  coach_rationale: string, ≤ ${RATIONALE_MAX} characters
      Why this plan, in the coach's voice, referencing the goal.

  today_card: { type: string, title: string, coach_note: string, exercises: array of { name: string, prescription: string, log_type: string } }
      The athlete's FIRST session, consistent with split[0], their level and their equipment. 4–7 exercises. NEVER program any exercise containing a banned keyword listed below.
      type must HONESTLY describe the session and match split[0]: a running/conditioning slot → "conditioning", a mobility slot → "mobility", a rehab slot → "rehab-prehab", otherwise "strength". Never relabel a conditioning session as strength.
      If split[0] is a compound slot ("X + Y"), the today_card covers ONLY the FIRST modality (X) — the second session arrives separately via daily continuity; type matches that first modality. Never blend the two into one card.
      log_type tags how EACH exercise is logged: "weight_reps" (loaded lifts) | "distance_time" (running/rowing/cycling/loaded carries) | "time" (holds, Z2 blocks, AMRAP efforts) | "reps" (bodyweight rep work) | "none" (mobility/stretch/activation). NEVER weight_reps on an aerobic or mobility movement.
      Each prescription uses this exact multiline format:
        Setup: <equipment / position>
        Volume: <sets x reps or time>
        Execution: <key cue>
        Rest: <rest between sets>

${planDoctrineBlock()}

HARD RULES:
- Output is JSON only. No prose outside the JSON.
- Respect the banned keywords absolutely — they come from active severe injuries.
- Respect equipment access: never program gear the athlete doesn't have.
- Keep the first session appropriate for the athlete's level; do not test maxes on day one.
- GROUNDING: the coach_rationale may reference ONLY constraints listed in the ACTIVE INJURIES input below. If none are listed, make no injury or safety claims.`;

  const injuries = input.injuries.length
    ? input.injuries.map((i) => `- [${i.severity}] ${i.body_part}: ${i.description}`).join("\n")
    : "(none)";
  const hints = input.safetyHints.length
    ? input.safetyHints.map((h) => `- ${h.body_part}: banned keywords → ${h.banned_keywords.join(", ")}`).join("\n")
    : "(none)";
  const memories = input.memories.length
    ? input.memories.map((m) => `- (${m.category}) ${m.content}`).join("\n")
    : "(none)";

  const user =
    `Today's date: ${input.todayIso.slice(0, 10)}\n\n` +
    `GOAL\n` +
    `- text: ${input.goal.goal_text}\n` +
    `- archetype: ${input.goal.archetype}\n` +
    `- metric: ${input.goal.metric ?? "(none)"}\n` +
    `- target: ${input.goal.target_value ?? "(none)"}\n` +
    `- deadline: ${input.goal.deadline ?? "(none)"}\n\n` +
    `ATHLETE\n` +
    `- level: ${input.level ?? "unknown"}\n` +
    `- equipment: ${input.equipment ?? "unknown"}\n` +
    `- training days per week: ${input.days}\n` +
    `- session minutes: ${input.sessionMinutes ?? "unknown"}\n` +
    `- flagged weakness/niggle: ${input.weaknessNote ?? "(none)"}\n\n` +
    `ACTIVE INJURIES\n${injuries}\n\n` +
    `BANNED EXERCISE KEYWORDS (severe injuries — absolute)\n${hints}\n\n` +
    `COACH MEMORIES\n${memories}\n\n` +
    `Respond with ONLY the JSON object described above.`;
  return { system, user };
}

/** Validate + normalise the today_card shape. Invalid ⇒ null (never fails the plan). */
export function validateTodayCard(value: unknown): TodayCard | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const title = capString(v.title, CARD_TITLE_MAX);
  if (!title) return null;

  const exercises: TodayCardExercise[] = [];
  if (Array.isArray(v.exercises)) {
    for (const e of v.exercises) {
      if (exercises.length >= CARD_MAX_EXERCISES) break;
      if (!e || typeof e !== "object" || Array.isArray(e)) continue;
      const ee = e as Record<string, unknown>;
      const name = capString(ee.name, CARD_EXERCISE_NAME_MAX);
      if (!name) continue;
      const prescription = capString(ee.prescription, CARD_PRESCRIPTION_MAX) ?? "";
      // log_type tolerance: keep only a valid enum value; missing/garbage is
      // omitted (never fails the exercise — the client infers from the name).
      const logRaw = typeof ee.log_type === "string" ? ee.log_type.trim().toLowerCase() : "";
      const log_type = (CARD_LOG_TYPES as readonly string[]).includes(logRaw)
        ? (logRaw as CardLogType)
        : undefined;
      exercises.push(log_type ? { name, prescription, log_type } : { name, prescription });
    }
  }
  if (exercises.length === 0) return null;

  return {
    type: capString(v.type, 40) ?? "strength",
    title,
    coach_note: capString(v.coach_note, CARD_NOTE_MAX) ?? "",
    exercises,
  };
}

/**
 * Parse the pro-model plan. Fails (⇒ deterministic fallback) when the JSON is
 * bad or there isn't at least one valid phase. today_card is best-effort:
 * an invalid card nulls out without failing the plan.
 * Phases are re-indexed 0-based deterministically — the model's own
 * phase_index values are ignored (hallucination guard).
 */
export function parsePlanResponse(raw: unknown): ParseEnvelope<ParsedPlan> {
  const parsed = parseJsonObject(raw);
  if (!parsed.ok) return parsed;
  const o = parsed.result;

  const phases: PlanPhase[] = [];
  if (Array.isArray(o.phases)) {
    for (const p of o.phases) {
      if (phases.length >= 6) break;
      if (!p || typeof p !== "object" || Array.isArray(p)) continue;
      const pp = p as Record<string, unknown>;
      const phase_name = capString(pp.phase_name, PHASE_NAME_MAX);
      if (!phase_name) continue;
      phases.push({
        phase_index: phases.length + 1, // deterministic 1-based re-index
        phase_name,
        block_intent: capString(pp.block_intent, BLOCK_INTENT_MAX) ?? "",
      });
    }
  }
  if (phases.length === 0) return { ok: false, error: "no valid phases in plan response" };

  return {
    ok: true,
    result: {
      program_length_weeks: o.program_length_weeks,
      phases,
      split: o.split,
      coach_rationale: capString(o.coach_rationale, RATIONALE_MAX) ?? "",
      today_card: validateTodayCard(o.today_card),
    },
  };
}

// ── Card safety belt: strip violating exercises before saveCardWithSafety ─────

/**
 * Remove exercises named in the violation list (the "belt";
 * saveCardWithSafety re-checks as the "braces"). Case-insensitive on name.
 */
export function stripViolatingExercises(
  exercises: TodayCardExercise[],
  violations: { exercise: string }[],
): { kept: TodayCardExercise[]; stripped: string[] } {
  if (violations.length === 0) return { kept: [...exercises], stripped: [] };
  const banned = new Set(violations.map((v) => v.exercise.toLowerCase().trim()));
  const kept: TodayCardExercise[] = [];
  const stripped: string[] = [];
  for (const e of exercises) {
    if (banned.has(e.name.toLowerCase().trim())) stripped.push(e.name);
    else kept.push(e);
  }
  return { kept, stripped };
}

// ── agent_program_state insert row (column names pinned by tests) ─────────────

export interface ProgramStatePlan {
  program_length_weeks: number;
  phases: PlanPhase[];
  split: string[];
  coach_rationale: string;
}

/**
 * Build the agent_program_state insert row. Column names mirror
 * supabase/migrations/20260623_agentic_coach_phase_a_program_state.sql.
 * plan_exists is ALWAYS true — even the fallback skeleton is a real plan.
 */
export function buildProgramStateInsert(
  userId: string,
  plan: ProgramStatePlan,
  deadline: string | null,
  todayIso: string,
): Record<string, unknown> {
  const first = plan.phases[0] ?? null;
  return {
    user_id: userId,
    status: "active",
    plan_exists: true,
    program_length_weeks: plan.program_length_weeks,
    current_week: 1,
    week_anchor_date: todayIso.slice(0, 10),
    phase_index: 1,
    phase_name: first?.phase_name ?? null,
    block_intent: first?.block_intent ?? null,
    target_date: deadline,
    split: plan.split,
    phases: plan.phases,
    coach_rationale: plan.coach_rationale,
  };
}

// ── onboarding_tags merge (read-merge-write, intake stash convention) ─────────

/**
 * Merge {goal_archetype} into the existing onboarding_tags jsonb. Non-object
 * existing values (null, arrays, scalars from schema drift) are replaced by a
 * fresh object — never throws, never loses other keys of a valid object.
 */
export function mergeOnboardingTags(
  existing: unknown,
  archetype: GoalArchetype,
): Record<string, unknown> {
  const base = existing && typeof existing === "object" && !Array.isArray(existing)
    ? { ...(existing as Record<string, unknown>) }
    : {};
  base.goal_archetype = archetype;
  return base;
}
