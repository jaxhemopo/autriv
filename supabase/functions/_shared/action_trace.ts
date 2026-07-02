// Parallel module: toSteps + traceArgs
//
// Why this file exists (cycle 39):
// These two helpers live inside `supabase/functions/coach-chat/index.ts` (they
// are NOT exported). They sit on the critical-path response loop:
//
//   safeParseDecision(raw)          // ← tested in cycle 38
//     → toSteps(decision)           // ← THIS FILE
//       → tSteps = steps.map((s) => ({ action: s.action, args: traceArgs(s.args), status: "pending" }))  // ← THIS FILE
//         → runTool(...)            // per-step
//
// `toSteps` runs TWICE per turn (once on first pass, once on the safety-replan
// pass). `traceArgs` runs once per step in the dev trace that the cycle-29
// divergence-watch instrumentation surfaced. Both are PURE (no I/O, no model,
// no Supabase) but neither had automated test coverage before this cycle. A
// regression in either would surface only as "model chose wrong actions" or
// "trace is missing fields I need to debug a production issue" — neither has
// an obvious metric.
//
// The dual-source pattern (mirror B-012 / B-015 / B-020 / B-022): this file is
// a PARALLEL module — the inline copies in coach-chat/index.ts stay
// byte-for-byte identical, and the test suite acts as the regression guard.
// A future refactor cycle (with Jackson's sign-off) can collapse to a single
// source by importing from this module.
//
// Pure offline module. No Supabase, no network, no Deno-specific imports.
// Run: deno test --no-config supabase/functions/_shared/action_trace.test.ts

// -----------------------------------------------------------------------------
// Public types (mirrored from coach-chat/index.ts:144-161 for the test surface)
// -----------------------------------------------------------------------------

export type ActionName =
  | "reply"
  | "write_card"
  | "edit_exercise"
  | "adapt_card"
  | "update_biomechanics"
  | "log_readiness"
  | "set_goal";

export interface ActionStep {
  action: ActionName;
  // deno-lint-ignore no-explicit-any
  args?: any;
}

export interface Decision {
  // New: an ordered list of actions to run this turn. Legacy single action still accepted.
  actions?: ActionStep[];
  action?: ActionName;
  // deno-lint-ignore no-explicit-any
  args?: any;
  message?: string;
}

export interface TraceStep {
  action: string;
  args: Record<string, unknown>;
  status: string;
}

export interface TraceTurn {
  pass: number;
  steps: TraceStep[];
}

// -----------------------------------------------------------------------------
// Inline copy of toSteps from coach-chat/index.ts:172
//
// Byte-for-byte (Python brace-matcher verified at commit time): the function
// BODY in this file is IDENTICAL to the inline copy. The only additions are
// `export` and the interface declarations above, which the inline source
// defines at module level instead of importing.
// -----------------------------------------------------------------------------

/**
 * Normalize a decision to an ordered list of side-effecting steps.
 * - Returns [] for null.
 * - Prefers `d.actions` if non-empty (the new multi-action protocol).
 * - Falls back to a single legacy `d.action` + `d.args` wrapper.
 * - Filters out "reply" actions (message text only — no side-effect).
 * - Filters falsy entries (defensive).
 */
export function toSteps(d: Decision | null): ActionStep[] {
  if (!d) return [];
  const raw: ActionStep[] = Array.isArray(d.actions) && d.actions.length
    ? d.actions
    : (d.action ? [{ action: d.action, args: d.args }] : []);
  return raw.filter((s) => s && s.action && s.action !== "reply");
}

// -----------------------------------------------------------------------------
// Inline copy of traceArgs from coach-chat/index.ts:187
//
// Byte-for-byte verified: the function BODY in this file is IDENTICAL to the
// inline copy. The `for` loop whitelist, the `!== undefined && !== null`
// filter, the `Array.isArray(args.exercises)` guard, and the `.filter(Boolean)`
// collapse — all preserved verbatim.
// -----------------------------------------------------------------------------

/**
 * Compact view of a step's args for the dev trace. Heavy fields (full
 * prescriptions, video links, notes) are dropped; exercises collapse to their
 * names. The card state carries the full detail.
 */
// deno-lint-ignore no-explicit-any
export function traceArgs(args: any): Record<string, unknown> {
  if (!args || typeof args !== "object") return {};
  const out: Record<string, unknown> = {};
  for (const k of ["mode", "session_type", "type", "title", "target_exercise", "new_name", "body_part", "severity", "restriction_type", "constraints", "soreness", "joint_stiffness", "sleep_energy", "goal_text", "metric", "target_value", "deadline"]) {
    if (args[k] !== undefined && args[k] !== null) out[k] = args[k];
  }
  if (Array.isArray(args.exercises)) out.exercises = args.exercises.map((e: Record<string, unknown>) => e?.name).filter(Boolean);
  return out;
}
