// Plan write-path — the ONE way the coach revises agent_program_state.
//
// Design decision D2 (docs/plan-alive-system.md §1): one guarded tool,
// `update_plan`, for structural revisions (goal change, injury restructure,
// missed-weeks compression, capacity change). Deterministic server-side
// guards mirror onboarding-plan/pure.ts: split forced to training_days
// (a training_days_per_week in the revision overrides the profile value and
// is written back to user_profiles best-effort after the insert),
// weeks clamped 4..16, phases validated/re-indexed 1-based, target_date
// future-or-null, archive-then-insert (never mutate history), plan_exists
// always true. NOT used for phase ticks — plan_clock's derivation handles
// those (D1).
//
// Layout mirrors memory_write.ts: pure, unit-testable logic first
// (validatePlanRevision / buildNextPlanRow), the single Supabase-coupled
// wrapper (applyPlanRevision) at the bottom. Fire-and-forget contract:
// every failure path returns a structured result — never throws into the
// caller.

import { deriveCurrentWeek, derivePhaseFor } from "./plan_clock.ts";

// ── Constants (copied verbatim from onboarding-plan/pure.ts — keep in sync) ──

export const PLAN_MIN_WEEKS = 4;
export const PLAN_MAX_WEEKS = 16;
export const DEFAULT_TRAINING_DAYS = 3;
export const MIN_TRAINING_DAYS = 1;
export const MAX_TRAINING_DAYS = 7;
export const SPLIT_SLOT_MAX = 40;
export const FALLBACK_SPLIT_SLOT = "full-body";
export const PHASE_NAME_MAX = 80;
export const BLOCK_INTENT_MAX = 200;
export const RATIONALE_MAX = 400;

// Guard ceilings specific to the revision tool (spec: plan-alive-system.md §1 D2).
export const REASON_MAX = 200;
export const MAX_PHASES = 6;

// Capacity floor for the update_plan tool — matches the DB CHECK on
// user_profiles.training_days_per_week (2..7, see
// 20260702_user_profiles_training_profile.sql). Stricter than
// MIN_TRAINING_DAYS (which only guards split forcing).
export const CAPACITY_MIN_DAYS = 2;

// ── Types ─────────────────────────────────────────────────────────────────────

export interface RevisionPhase {
  phase_index: number; // 1-based, re-indexed deterministically (input indices ignored)
  phase_name: string;
  block_intent: string | null;
  week_start?: number; // optional explicit ranges — plan_clock's range mode consumes these
  week_end?: number;
  weeks?: number;
}

/** The validated, guard-clamped revision. Absent fields = "keep current". */
export interface PlanRevision {
  reason: string;
  training_days_per_week?: number; // capacity change — overrides ctx.trainingDays for split forcing
  split?: string[];
  phases?: RevisionPhase[];
  block_intent?: string | null;
  program_length_weeks?: number;
  target_date?: string | null;
  coach_rationale?: string;
  reset_anchor?: boolean;
}

export interface PlanWriteCtx {
  trainingDays: number | null; // user_profiles.training_days_per_week (null ⇒ default 3)
  today: string; // ISO date or timestamp
  currentPlan: Record<string, unknown> | null; // active agent_program_state row (or null)
}

export type ValidatePlanResult =
  | { ok: true; revision: PlanRevision }
  | { ok: false; reason: string };

export interface PlanRevisionSummary {
  split: string[];
  days: number; // effective training days = split length of the new row
  length_weeks: number | null;
  phase_name: string | null;
  block_intent: string | null;
}

export type ApplyPlanResult =
  | { ok: true; summary: PlanRevisionSummary }
  | { ok: false; reason: string };

// ── Local copies of the onboarding-plan guards (zero-import rule) ─────────────
// Copied verbatim from onboarding-plan/pure.ts (normalizeDays / forceSplitLength
// / normalizeDeadline / capString). Duplicated rather than imported so _shared
// stays free of function-dir imports; the tests pin both copies to the same spec.

/** Clamp the training-days count to 1..7 int; null/garbage → DEFAULT_TRAINING_DAYS. */
export function normalizeDays(days: unknown): number {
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
export function forceSplitLength(split: unknown, days: unknown): string[] {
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

/**
 * YYYY-MM-DD strictly in the future ⇒ the string; anything else ⇒ null.
 * normalizeDeadline semantics from onboarding-plan/pure.ts, plus a round-trip
 * calendar check (V8's legacy parser rolls "2027-02-30" over to March 2 —
 * a rolled date is garbage in, so reject it).
 */
function normalizeFutureDate(value: unknown, todayIso: string): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(s);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  const [y, m, day] = s.split("-").map(Number);
  if (d.getUTCFullYear() !== y || d.getUTCMonth() + 1 !== m || d.getUTCDate() !== day) return null;
  const today = todayIso.slice(0, 10);
  if (s <= today) return null; // must be strictly in the future
  return s;
}

function capString(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, max).trim();
  return s === "" ? null : s;
}

/** Positive integer or null (tolerant reader for jsonb-sourced numbers). */
function posInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const i = Math.round(value);
  return i >= 1 ? i : null;
}

// ── validatePlanRevision (pure) ───────────────────────────────────────────────

const SUBSTANTIVE_FIELDS = [
  "training_days_per_week",
  "split",
  "phases",
  "block_intent",
  "program_length_weeks",
  "target_date",
  "coach_rationale",
] as const;

/**
 * Validate + guard-clamp a raw update_plan tool call. Fail-fast on malformed
 * fields (the coach gets the reason back and can retry); unknown fields are
 * stripped by construction. Guards:
 *   - reason: REQUIRED nonempty string, capped at 200 chars
 *   - training_days_per_week: finite number only; rounded; must land in 2..7
 *     (the user_profiles DB CHECK floor — 1 is rejected).
 *     When present it is the EFFECTIVE trainingDays for split forcing (the
 *     capacity-change path — ctx.trainingDays is the OLD profile value)
 *   - split: array only; forced to EXACTLY the effective trainingDays entries
 *     (training_days_per_week if given, else ctx.trainingDays, default 3)
 *   - program_length_weeks: finite number only; rounded + clamped 4..16
 *   - target_date: null (clears) or YYYY-MM-DD strictly in the future
 *   - phases: ≥1 valid {phase_name, block_intent?}; re-indexed 1-based; cap 6;
 *     optional week_start/week_end (kept when a sane pair) and weeks
 *   - block_intent: null (clears) or nonempty string ≤200
 *   - coach_rationale: nonempty string ≤400
 *   - at least ONE substantive field besides reason must be present
 */
export function validatePlanRevision(
  args: unknown,
  ctx: PlanWriteCtx,
): ValidatePlanResult {
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    return { ok: false, reason: "update_plan args must be an object" };
  }
  const a = args as Record<string, unknown>;

  const reason = capString(a.reason, REASON_MAX);
  if (!reason) {
    return { ok: false, reason: "reason is required: state why the plan is being revised" };
  }
  const revision: PlanRevision = { reason };

  // Capacity change — validated FIRST so it can drive split forcing below.
  if (a.training_days_per_week !== undefined) {
    const n = a.training_days_per_week;
    if (typeof n !== "number" || !Number.isFinite(n)) {
      return {
        ok: false,
        reason: "training_days_per_week must be a number between 2 and 7",
      };
    }
    const i = Math.round(n);
    if (i < CAPACITY_MIN_DAYS || i > MAX_TRAINING_DAYS) {
      return {
        ok: false,
        reason: `training_days_per_week must be between ${CAPACITY_MIN_DAYS} and ${MAX_TRAINING_DAYS} (matches the user_profiles DB constraint)`,
      };
    }
    revision.training_days_per_week = i;
  }

  // Effective capacity for split forcing: a new training_days_per_week in this
  // same revision overrides the (stale) profile value in ctx.
  const effectiveDays = revision.training_days_per_week ?? ctx.trainingDays;

  if (a.split !== undefined) {
    if (!Array.isArray(a.split)) {
      return { ok: false, reason: "split must be an array of focus strings" };
    }
    revision.split = forceSplitLength(a.split, effectiveDays);
  }

  if (a.program_length_weeks !== undefined) {
    const n = a.program_length_weeks;
    if (typeof n !== "number" || !Number.isFinite(n)) {
      return { ok: false, reason: "program_length_weeks must be a finite number" };
    }
    revision.program_length_weeks = Math.min(
      PLAN_MAX_WEEKS,
      Math.max(PLAN_MIN_WEEKS, Math.round(n)),
    );
  }

  if (a.target_date !== undefined) {
    if (a.target_date === null) {
      revision.target_date = null;
    } else {
      const d = normalizeFutureDate(a.target_date, ctx.today);
      if (!d) {
        return {
          ok: false,
          reason: "target_date must be YYYY-MM-DD strictly in the future, or null to clear",
        };
      }
      revision.target_date = d;
    }
  }

  if (a.phases !== undefined) {
    if (!Array.isArray(a.phases)) {
      return { ok: false, reason: "phases must be an array" };
    }
    const phases: RevisionPhase[] = [];
    for (const p of a.phases) {
      if (phases.length >= MAX_PHASES) break;
      if (!p || typeof p !== "object" || Array.isArray(p)) continue;
      const pp = p as Record<string, unknown>;
      const phase_name = capString(pp.phase_name, PHASE_NAME_MAX);
      if (!phase_name) continue;
      const phase: RevisionPhase = {
        phase_index: phases.length + 1, // deterministic 1-based re-index
        phase_name,
        block_intent: capString(pp.block_intent, BLOCK_INTENT_MAX),
      };
      const ws = posInt(pp.week_start);
      const we = posInt(pp.week_end);
      if (ws !== null && we !== null && ws <= we) {
        phase.week_start = ws;
        phase.week_end = we;
      }
      const wk = posInt(pp.weeks);
      if (wk !== null) phase.weeks = wk;
      phases.push(phase);
    }
    if (phases.length === 0) {
      return { ok: false, reason: "phases contains no valid phase (each needs a nonempty phase_name)" };
    }
    revision.phases = phases;
  }

  if (a.block_intent !== undefined) {
    if (a.block_intent === null) {
      revision.block_intent = null;
    } else {
      const s = capString(a.block_intent, BLOCK_INTENT_MAX);
      if (!s) return { ok: false, reason: "block_intent must be a nonempty string or null" };
      revision.block_intent = s;
    }
  }

  if (a.coach_rationale !== undefined) {
    const s = capString(a.coach_rationale, RATIONALE_MAX);
    if (!s) return { ok: false, reason: "coach_rationale must be a nonempty string" };
    revision.coach_rationale = s;
  }

  if (a.reset_anchor === true) revision.reset_anchor = true;

  if (!SUBSTANTIVE_FIELDS.some((k) => k in revision)) {
    return {
      ok: false,
      reason: "empty revision: at least one plan field (split, phases, block_intent, program_length_weeks, target_date, coach_rationale) must be provided",
    };
  }

  return { ok: true, revision };
}

// ── buildNextPlanRow (pure merge) ─────────────────────────────────────────────

/**
 * Merge a validated revision over the current active row into the full next
 * row (column names mirror 20260623_agentic_coach_phase_a_program_state.sql,
 * minus user_id — the caller owns identity). Semantics:
 *   - fields absent from the revision keep the current plan's values
 *   - training_days_per_week WITHOUT a split re-forces the CURRENT split to
 *     the new length (same pad/trim as validation — capacity change alone
 *     reshapes the week)
 *   - week_anchor_date is KEPT — revisions don't reset the week clock (D1) —
 *     unless reset_anchor === true or there is no usable anchor (then today)
 *   - current_week / phase_index / phase_name are derived via plan_clock;
 *     when the phase is underivable the current row's phase fields survive
 *   - explicit block_intent in the revision overrides the derived one
 *   - plan_exists is ALWAYS true, status always 'active'
 */
export function buildNextPlanRow(
  currentPlan: Record<string, unknown> | null,
  revision: PlanRevision,
  ctx: { trainingDays: number | null; today: string },
): Record<string, unknown> {
  const cur = currentPlan ?? {};
  const today = ctx.today.slice(0, 10);

  const program_length_weeks = revision.program_length_weeks !== undefined
    ? revision.program_length_weeks
    : (typeof cur.program_length_weeks === "number" && Number.isFinite(cur.program_length_weeks)
      ? cur.program_length_weeks
      : null);

  const split = revision.split ??
    (revision.training_days_per_week !== undefined
      ? forceSplitLength(cur.split, revision.training_days_per_week)
      : (Array.isArray(cur.split) ? (cur.split as string[]) : []));

  const phases = revision.phases !== undefined
    ? revision.phases
    : (Array.isArray(cur.phases) ? cur.phases : null);

  const target_date = "target_date" in revision
    ? (revision.target_date ?? null)
    : (typeof cur.target_date === "string" ? cur.target_date : null);

  const coach_rationale = revision.coach_rationale !== undefined
    ? revision.coach_rationale
    : (typeof cur.coach_rationale === "string" ? cur.coach_rationale : null);

  const curAnchor = typeof cur.week_anchor_date === "string" &&
      /^\d{4}-\d{2}-\d{2}/.test(cur.week_anchor_date)
    ? cur.week_anchor_date.slice(0, 10)
    : null;
  const week_anchor_date = revision.reset_anchor === true || !curAnchor ? today : curAnchor;

  const current_week = deriveCurrentWeek(week_anchor_date, ctx.today, program_length_weeks) ?? 1;
  const derived = derivePhaseFor(current_week, phases, program_length_weeks);

  const phase_index = derived
    ? derived.phase_index
    : (typeof cur.phase_index === "number" ? cur.phase_index : null);
  const phase_name = derived
    ? derived.phase_name
    : (typeof cur.phase_name === "string" ? cur.phase_name : null);
  const block_intent = revision.block_intent !== undefined
    ? revision.block_intent
    : (derived?.block_intent ?? (typeof cur.block_intent === "string" ? cur.block_intent : null));

  return {
    status: "active",
    plan_exists: true, // never false post-onboarding (invariant table, plan-alive-system.md §2)
    program_length_weeks,
    current_week,
    week_anchor_date,
    phase_index,
    phase_name,
    block_intent,
    target_date,
    split,
    phases,
    coach_rationale,
  };
}

// ── applyPlanRevision (Supabase-coupled — the coach-chat runTool target) ──────

// deno-lint-ignore no-explicit-any
type Supa = any;

/**
 * Validate → read the active row → archive it → insert the merged next row.
 * Archive-then-insert keeps history immutable and respects the one-active
 * partial unique index. If the insert fails after the archive, the previous
 * row is best-effort restored so the athlete is never left planless.
 * Never throws into the caller.
 */
export async function applyPlanRevision(
  supabase: Supa,
  userId: string,
  args: unknown,
  ctx: { trainingDays: number | null; today: string },
): Promise<ApplyPlanResult> {
  try {
    const { data: row, error: readErr } = await supabase
      .from("agent_program_state")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle();
    if (readErr) {
      return { ok: false, reason: `program state read failed: ${readErr.message}` };
    }
    const currentPlan = (row ?? null) as Record<string, unknown> | null;

    const validated = validatePlanRevision(args, {
      trainingDays: ctx.trainingDays,
      today: ctx.today,
      currentPlan,
    });
    if (!validated.ok) return { ok: false, reason: validated.reason };

    const next = buildNextPlanRow(currentPlan, validated.revision, ctx);

    if (currentPlan) {
      const { error: archErr } = await supabase
        .from("agent_program_state")
        .update({ status: "archived", updated_at: new Date().toISOString() })
        .eq("user_id", userId)
        .eq("status", "active");
      if (archErr) {
        return { ok: false, reason: `plan archive failed: ${archErr.message}` };
      }
    }

    const { error: insErr } = await supabase
      .from("agent_program_state")
      .insert({ user_id: userId, ...next });
    if (insErr) {
      if (currentPlan && typeof currentPlan.id === "string") {
        await supabase
          .from("agent_program_state")
          .update({ status: "active" })
          .eq("id", currentPlan.id);
      }
      return { ok: false, reason: `plan insert failed: ${insErr.message}` };
    }

    // Capacity change: keep the profile in sync so future revisions see the
    // new value in ctx.trainingDays. Best-effort — the plan revision already
    // landed, so a profile hiccup must not fail it.
    if (validated.revision.training_days_per_week !== undefined) {
      try {
        const { error: profErr } = await supabase
          .from("user_profiles")
          .update({ training_days_per_week: validated.revision.training_days_per_week })
          .eq("user_id", userId);
        if (profErr) {
          console.warn(
            `[plan_write] user_profiles.training_days_per_week update failed (revision kept): ${profErr.message}`,
          );
        }
      } catch (profEx) {
        console.warn(
          `[plan_write] user_profiles.training_days_per_week update threw (revision kept): ${
            profEx instanceof Error ? profEx.message : String(profEx)
          }`,
        );
      }
    }

    const splitOut = next.split as string[];
    return {
      ok: true,
      summary: {
        split: splitOut,
        days: splitOut.length,
        length_weeks: next.program_length_weeks as number | null,
        phase_name: next.phase_name as string | null,
        block_intent: next.block_intent as string | null,
      },
    };
  } catch (e) {
    return {
      ok: false,
      reason: `plan revision failed: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}
