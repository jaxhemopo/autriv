// Tests for _shared/plan_write.ts (pure surface: validate + merge).
// Run: deno test --no-config supabase/functions/_shared/plan_write.test.ts
// No network, no Supabase, no env — applyPlanRevision (the Supabase-coupled
// wrapper) is exercised against a recording fake client for write-shaping
// only; real round-trips stay in integration.

import {
  assert,
  assertEquals,
  assertStrictEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  applyPlanRevision,
  buildNextPlanRow,
  DEFAULT_TRAINING_DAYS,
  forceSplitLength,
  MAX_PHASES,
  normalizeDays,
  PLAN_MAX_WEEKS,
  PLAN_MIN_WEEKS,
  RATIONALE_MAX,
  REASON_MAX,
  validatePlanRevision,
  type PlanRevision,
  type PlanWriteCtx,
} from "./plan_write.ts";

const TODAY = "2026-07-10T09:00:00.000Z"; // date part: 2026-07-10

const CTX: PlanWriteCtx = { trainingDays: 4, today: TODAY, currentPlan: null };

function ctxWith(overrides: Partial<PlanWriteCtx>): PlanWriteCtx {
  return { ...CTX, ...overrides };
}

/** Shorthand: validate and assert success, returning the revision. */
function mustOk(args: unknown, ctx: PlanWriteCtx = CTX): PlanRevision {
  const r = validatePlanRevision(args, ctx);
  if (!r.ok) throw new Error(`expected ok, got: ${r.reason}`);
  return r.revision;
}

/** Shorthand: validate and assert failure, returning the reason. */
function mustFail(args: unknown, ctx: PlanWriteCtx = CTX): string {
  const r = validatePlanRevision(args, ctx);
  if (r.ok) throw new Error("expected failure, got ok");
  return r.reason;
}

// A realistic current active row (Phase-A column names).
const CURRENT: Record<string, unknown> = {
  id: "11111111-2222-3333-4444-555555555555",
  user_id: "12345678-1234-1234-1234-123456789abc",
  status: "active",
  plan_exists: true,
  program_length_weeks: 8,
  current_week: 1, // stale on purpose — derivation must win
  week_anchor_date: "2026-06-26", // 14 days before TODAY ⇒ derived week 3
  phase_index: 1,
  phase_name: "Base",
  block_intent: "Build capacity",
  target_date: "2026-09-01",
  split: ["upper", "lower", "upper", "lower"],
  phases: [
    { phase_index: 1, phase_name: "Base", block_intent: "Build capacity", week_start: 1, week_end: 3 },
    { phase_index: 2, phase_name: "Build", block_intent: "Add load", week_start: 4, week_end: 6 },
    { phase_index: 3, phase_name: "Peak", block_intent: "Sharpen", week_start: 7, week_end: 8 },
  ],
  coach_rationale: "Original 8-week arc.",
};

// ── validatePlanRevision: shape + reason ──────────────────────────────────────

Deno.test("validate - non-object args rejected", () => {
  assert(mustFail(null).includes("object"));
  assert(mustFail(undefined).includes("object"));
  assert(mustFail("revise").includes("object"));
  assert(mustFail([{ reason: "x" }]).includes("object"));
});

Deno.test("validate - reason is REQUIRED and nonempty", () => {
  assert(mustFail({ block_intent: "Deload" }).includes("reason"));
  assert(mustFail({ reason: "", block_intent: "Deload" }).includes("reason"));
  assert(mustFail({ reason: "   ", block_intent: "Deload" }).includes("reason"));
  assert(mustFail({ reason: 42, block_intent: "Deload" }).includes("reason"));
});

Deno.test("validate - reason capped at REASON_MAX", () => {
  const rev = mustOk({ reason: "x".repeat(500), block_intent: "Deload" });
  assertStrictEquals(rev.reason.length, REASON_MAX);
});

Deno.test("validate - reason-only revision rejected (no substantive field)", () => {
  assert(mustFail({ reason: "athlete asked" }).includes("empty revision"));
});

Deno.test("validate - reset_anchor alone is not substantive", () => {
  assert(mustFail({ reason: "restart clock", reset_anchor: true }).includes("empty revision"));
});

Deno.test("validate - unknown fields are stripped", () => {
  const rev = mustOk({
    reason: "goal change",
    block_intent: "Deload",
    plan_exists: false, // must never be settable through the tool
    status: "archived",
    user_id: "someone-else",
    junk: 1,
  });
  assertEquals(Object.keys(rev).sort(), ["block_intent", "reason"]);
});

// ── validatePlanRevision: split ───────────────────────────────────────────────

Deno.test("validate - split must be an array", () => {
  assert(mustFail({ reason: "r", split: "upper/lower" }).includes("split"));
  assert(mustFail({ reason: "r", split: { 0: "upper" } }).includes("split"));
});

Deno.test("validate - split truncated to trainingDays", () => {
  const rev = mustOk({ reason: "r", split: ["push", "pull", "legs", "upper", "lower", "arms"] });
  assertEquals(rev.split, ["push", "pull", "legs", "upper"]); // ctx.trainingDays = 4
});

Deno.test("validate - split padded to trainingDays with 'full-body'", () => {
  const rev = mustOk({ reason: "r", split: ["conditioning"] });
  assertEquals(rev.split, ["conditioning", "full-body", "full-body", "full-body"]);
});

Deno.test("validate - null trainingDays defaults to 3", () => {
  const rev = mustOk({ reason: "r", split: ["a", "b", "c", "d", "e"] }, ctxWith({ trainingDays: null }));
  assertStrictEquals(rev.split!.length, DEFAULT_TRAINING_DAYS);
});

Deno.test("validate - split slots: non-strings skipped, whitespace trimmed, 40-char cap", () => {
  const rev = mustOk({ reason: "r", split: [42, "  upper  ", null, "x".repeat(60), "lower"] });
  assertEquals(rev.split![0], "upper");
  assertStrictEquals(rev.split![1].length, 40);
  assertEquals(rev.split![2], "lower");
});

Deno.test("validate - empty split array pads to all 'full-body' (forceSplitLength semantics)", () => {
  const rev = mustOk({ reason: "r", split: [] });
  assertEquals(rev.split, ["full-body", "full-body", "full-body", "full-body"]);
});

// ── validatePlanRevision: program_length_weeks ────────────────────────────────

Deno.test("validate - program_length_weeks must be a finite number", () => {
  assert(mustFail({ reason: "r", program_length_weeks: "8" }).includes("program_length_weeks"));
  assert(mustFail({ reason: "r", program_length_weeks: NaN }).includes("program_length_weeks"));
  assert(mustFail({ reason: "r", program_length_weeks: Infinity }).includes("program_length_weeks"));
});

Deno.test("validate - program_length_weeks clamped 4..16, rounded", () => {
  assertStrictEquals(mustOk({ reason: "r", program_length_weeks: 2 }).program_length_weeks, PLAN_MIN_WEEKS);
  assertStrictEquals(mustOk({ reason: "r", program_length_weeks: 99 }).program_length_weeks, PLAN_MAX_WEEKS);
  assertStrictEquals(mustOk({ reason: "r", program_length_weeks: 8.4 }).program_length_weeks, 8);
  assertStrictEquals(mustOk({ reason: "r", program_length_weeks: 8.6 }).program_length_weeks, 9);
});

// ── validatePlanRevision: target_date ─────────────────────────────────────────

Deno.test("validate - target_date null clears (explicitly allowed)", () => {
  const rev = mustOk({ reason: "r", target_date: null });
  assert("target_date" in rev);
  assertStrictEquals(rev.target_date, null);
});

Deno.test("validate - target_date valid future date accepted", () => {
  assertStrictEquals(mustOk({ reason: "r", target_date: "2026-10-01" }).target_date, "2026-10-01");
});

Deno.test("validate - target_date today or past rejected", () => {
  assert(mustFail({ reason: "r", target_date: "2026-07-10" }).includes("target_date"));
  assert(mustFail({ reason: "r", target_date: "2025-01-01" }).includes("target_date"));
});

Deno.test("validate - target_date bad formats rejected", () => {
  assert(mustFail({ reason: "r", target_date: "October 1st" }).includes("target_date"));
  assert(mustFail({ reason: "r", target_date: "2026-9-1" }).includes("target_date"));
  assert(mustFail({ reason: "r", target_date: "2026-02-30" }).includes("target_date"));
  assert(mustFail({ reason: "r", target_date: "2027-02-30" }).includes("target_date")); // future but rolled-over day
  assert(mustFail({ reason: "r", target_date: 20261001 }).includes("target_date"));
});

// ── validatePlanRevision: phases ──────────────────────────────────────────────

Deno.test("validate - phases must be an array with ≥1 valid phase", () => {
  assert(mustFail({ reason: "r", phases: "Base,Build" }).includes("phases"));
  assert(mustFail({ reason: "r", phases: [] }).includes("phases"));
  assert(mustFail({ reason: "r", phases: [null, 7, { block_intent: "no name" }, { phase_name: " " }] }).includes("phases"));
});

Deno.test("validate - phases re-indexed 1-based; input indices ignored", () => {
  const rev = mustOk({
    reason: "r",
    phases: [
      { phase_index: 7, phase_name: "Base" },
      "garbage",
      { phase_index: 0, phase_name: "Peak", block_intent: "Sharpen" },
    ],
  });
  assertEquals(rev.phases!.map((p) => p.phase_index), [1, 2]);
  assertEquals(rev.phases![1].phase_name, "Peak");
});

Deno.test("validate - phases capped at MAX_PHASES", () => {
  const eight = Array.from({ length: 8 }, (_, i) => ({ phase_name: `P${i + 1}` }));
  const rev = mustOk({ reason: "r", phases: eight });
  assertStrictEquals(rev.phases!.length, MAX_PHASES);
});

Deno.test("validate - phase names/intents trimmed and capped", () => {
  const rev = mustOk({
    reason: "r",
    phases: [{ phase_name: "  " + "n".repeat(100), block_intent: "i".repeat(300) }],
  });
  assertStrictEquals(rev.phases![0].phase_name.length, 80);
  assertStrictEquals(rev.phases![0].block_intent!.length, 200);
});

Deno.test("validate - phase block_intent absent ⇒ null", () => {
  const rev = mustOk({ reason: "r", phases: [{ phase_name: "Base" }] });
  assertStrictEquals(rev.phases![0].block_intent, null);
});

Deno.test("validate - sane week ranges kept, inverted/garbage ranges dropped", () => {
  const rev = mustOk({
    reason: "r",
    phases: [
      { phase_name: "Base", week_start: 1, week_end: 4 },
      { phase_name: "Peak", week_start: 8, week_end: 5 }, // inverted ⇒ dropped
      { phase_name: "Taper", week_start: "9", week_end: 10 }, // mistyped ⇒ dropped
    ],
  });
  assertEquals(rev.phases![0].week_start, 1);
  assertEquals(rev.phases![0].week_end, 4);
  assertStrictEquals(rev.phases![1].week_start, undefined);
  assertStrictEquals(rev.phases![2].week_start, undefined);
});

Deno.test("validate - phase weeks kept when a positive number, else dropped", () => {
  const rev = mustOk({
    reason: "r",
    phases: [{ phase_name: "Base", weeks: 3 }, { phase_name: "Peak", weeks: -2 }],
  });
  assertStrictEquals(rev.phases![0].weeks, 3);
  assertStrictEquals(rev.phases![1].weeks, undefined);
});

// ── validatePlanRevision: block_intent / coach_rationale / reset_anchor ───────

Deno.test("validate - block_intent: string ok, null clears, empty/mistyped rejected", () => {
  assertStrictEquals(mustOk({ reason: "r", block_intent: " Deload week " }).block_intent, "Deload week");
  assertStrictEquals(mustOk({ reason: "r", block_intent: null }).block_intent, null);
  assert(mustFail({ reason: "r", block_intent: "" }).includes("block_intent"));
  assert(mustFail({ reason: "r", block_intent: 7 }).includes("block_intent"));
});

Deno.test("validate - block_intent capped at 200", () => {
  const rev = mustOk({ reason: "r", block_intent: "b".repeat(400) });
  assertStrictEquals(rev.block_intent!.length, 200);
});

Deno.test("validate - coach_rationale capped at RATIONALE_MAX; mistyped rejected", () => {
  const rev = mustOk({ reason: "r", coach_rationale: "c".repeat(1000) });
  assertStrictEquals(rev.coach_rationale!.length, RATIONALE_MAX);
  assert(mustFail({ reason: "r", coach_rationale: 12 }).includes("coach_rationale"));
  assert(mustFail({ reason: "r", coach_rationale: "  " }).includes("coach_rationale"));
});

Deno.test("validate - reset_anchor: only boolean true survives", () => {
  assertStrictEquals(mustOk({ reason: "r", block_intent: "x", reset_anchor: true }).reset_anchor, true);
  assertStrictEquals(mustOk({ reason: "r", block_intent: "x", reset_anchor: "true" }).reset_anchor, undefined);
  assertStrictEquals(mustOk({ reason: "r", block_intent: "x", reset_anchor: false }).reset_anchor, undefined);
});

// ── buildNextPlanRow: merge semantics ─────────────────────────────────────────

Deno.test("merge - absent fields keep the current plan's values", () => {
  const rev = mustOk({ reason: "r", block_intent: "Deload" });
  const row = buildNextPlanRow(CURRENT, rev, CTX);
  assertStrictEquals(row.program_length_weeks, 8);
  assertEquals(row.split, ["upper", "lower", "upper", "lower"]);
  assertEquals(row.phases, CURRENT.phases);
  assertStrictEquals(row.target_date, "2026-09-01");
  assertStrictEquals(row.coach_rationale, "Original 8-week arc.");
});

Deno.test("merge - status active + plan_exists true, always", () => {
  const row = buildNextPlanRow(CURRENT, mustOk({ reason: "r", block_intent: "x" }), CTX);
  assertStrictEquals(row.status, "active");
  assertStrictEquals(row.plan_exists, true);
  const bare = buildNextPlanRow(null, mustOk({ reason: "r", block_intent: "x" }), CTX);
  assertStrictEquals(bare.plan_exists, true);
});

Deno.test("merge - anchor KEPT by default: revisions don't reset the week clock", () => {
  const row = buildNextPlanRow(CURRENT, mustOk({ reason: "r", block_intent: "Deload" }), CTX);
  assertStrictEquals(row.week_anchor_date, "2026-06-26");
  assertStrictEquals(row.current_week, 3); // derived from the kept anchor, not stored current_week=1
});

Deno.test("merge - reset_anchor=true restarts the clock at today", () => {
  const rev = mustOk({ reason: "restart after 3 missed weeks", block_intent: "Rebuild", reset_anchor: true });
  const row = buildNextPlanRow(CURRENT, rev, CTX);
  assertStrictEquals(row.week_anchor_date, "2026-07-10");
  assertStrictEquals(row.current_week, 1);
});

Deno.test("merge - no current plan ⇒ anchor today, week 1", () => {
  const row = buildNextPlanRow(null, mustOk({ reason: "r", program_length_weeks: 8 }), CTX);
  assertStrictEquals(row.week_anchor_date, "2026-07-10");
  assertStrictEquals(row.current_week, 1);
});

Deno.test("merge - garbage current anchor falls back to today", () => {
  const row = buildNextPlanRow(
    { ...CURRENT, week_anchor_date: "sometime in June" },
    mustOk({ reason: "r", block_intent: "x" }),
    CTX,
  );
  assertStrictEquals(row.week_anchor_date, "2026-07-10");
  assertStrictEquals(row.current_week, 1);
});

Deno.test("merge - phase fields derive from the merged phases via plan_clock", () => {
  // Kept anchor ⇒ derived week 3 ⇒ still Base per CURRENT's ranges.
  const keep = buildNextPlanRow(CURRENT, mustOk({ reason: "r", coach_rationale: "note" }), CTX);
  assertStrictEquals(keep.phase_index, 1);
  assertStrictEquals(keep.phase_name, "Base");
  assertStrictEquals(keep.block_intent, "Build capacity");

  // New phases put week 3 inside a different band.
  const rev = mustOk({
    reason: "injury restructure",
    phases: [
      { phase_name: "Rehab", block_intent: "Protect the knee", week_start: 1, week_end: 2 },
      { phase_name: "Return", block_intent: "Rebuild load", week_start: 3, week_end: 8 },
    ],
  });
  const row = buildNextPlanRow(CURRENT, rev, CTX);
  assertStrictEquals(row.phase_index, 2);
  assertStrictEquals(row.phase_name, "Return");
  assertStrictEquals(row.block_intent, "Rebuild load");
});

Deno.test("merge - explicit block_intent overrides the derived phase's intent", () => {
  const rev = mustOk({ reason: "r", block_intent: "Deload before testing" });
  const row = buildNextPlanRow(CURRENT, rev, CTX);
  assertStrictEquals(row.block_intent, "Deload before testing");
});

Deno.test("merge - explicit target_date null clears the current date", () => {
  const row = buildNextPlanRow(CURRENT, mustOk({ reason: "r", target_date: null }), CTX);
  assertStrictEquals(row.target_date, null);
});

Deno.test("merge - new length reclamps the derived week", () => {
  // Anchor 2026-03-06 is 18 weeks before TODAY; shortening to 12 holds at 12.
  const cur = { ...CURRENT, week_anchor_date: "2026-03-06" };
  const row = buildNextPlanRow(cur, mustOk({ reason: "r", program_length_weeks: 12 }), CTX);
  assertStrictEquals(row.current_week, 12);
});

Deno.test("merge - underivable phase keeps the current row's phase fields", () => {
  const cur = { ...CURRENT, phases: null };
  const row = buildNextPlanRow(cur, mustOk({ reason: "r", coach_rationale: "note" }), CTX);
  assertStrictEquals(row.phase_index, 1);
  assertStrictEquals(row.phase_name, "Base");
  assertStrictEquals(row.block_intent, "Build capacity");
});

Deno.test("merge - equal-division phases (no ranges) resolve against merged length", () => {
  const rev = mustOk({
    reason: "goal change",
    phases: [{ phase_name: "A" }, { phase_name: "B" }],
    program_length_weeks: 8,
  });
  // Kept anchor ⇒ week 3 ⇒ first half of 8 weeks ⇒ phase A.
  const row = buildNextPlanRow(CURRENT, rev, CTX);
  assertStrictEquals(row.phase_name, "A");
});

Deno.test("merge - full revision replaces every field", () => {
  const rev = mustOk({
    reason: "complete re-plan for the Bronco",
    split: ["conditioning", "lower", "upper", "conditioning"],
    phases: [
      { phase_name: "Engine", block_intent: "Aerobic base", week_start: 1, week_end: 6 },
      { phase_name: "Race prep", block_intent: "Course-specific intervals", week_start: 7, week_end: 12 },
    ],
    program_length_weeks: 12,
    target_date: "2026-10-03",
    coach_rationale: "Bronco is the priority now.",
    reset_anchor: true,
  });
  const row = buildNextPlanRow(CURRENT, rev, CTX);
  assertEquals(row.split, ["conditioning", "lower", "upper", "conditioning"]);
  assertStrictEquals(row.program_length_weeks, 12);
  assertStrictEquals(row.target_date, "2026-10-03");
  assertStrictEquals(row.week_anchor_date, "2026-07-10");
  assertStrictEquals(row.current_week, 1);
  assertStrictEquals(row.phase_name, "Engine");
  assertStrictEquals(row.coach_rationale, "Bronco is the priority now.");
});

// ── capacity change (training_days_per_week) ──────────────────────────────────
// Live-fire regression: athlete said "I can only train 3 days now"; the guard
// used to force the split back to the stale profile value with no update path.

Deno.test("validate - capacity-only revision (reason + training_days_per_week) is substantive", () => {
  const rev = mustOk({ reason: "athlete can only train 3 days now", training_days_per_week: 3 });
  assertStrictEquals(rev.training_days_per_week, 3);
  assertEquals(Object.keys(rev).sort(), ["reason", "training_days_per_week"]);
});

Deno.test("validate - training_days_per_week invalid values rejected with clear reason", () => {
  assert(mustFail({ reason: "r", training_days_per_week: 0 }).includes("training_days_per_week"));
  // 1 is below the user_profiles DB CHECK floor (2..7) — rejected like 0/8.
  assert(mustFail({ reason: "r", training_days_per_week: 1 }).includes("training_days_per_week"));
  assert(mustFail({ reason: "r", training_days_per_week: 8 }).includes("training_days_per_week"));
  assert(mustFail({ reason: "r", training_days_per_week: "three" }).includes("training_days_per_week"));
  assert(mustFail({ reason: "r", training_days_per_week: NaN }).includes("training_days_per_week"));
  assert(mustFail({ reason: "r", training_days_per_week: Infinity }).includes("training_days_per_week"));
  assert(mustFail({ reason: "r", training_days_per_week: 0.4 }).includes("training_days_per_week")); // rounds to 0
  assert(mustFail({ reason: "r", training_days_per_week: 7.6 }).includes("training_days_per_week")); // rounds to 8
});

Deno.test("validate - training_days_per_week 3.7 rounds to 4; bounds 2 and 7 accepted", () => {
  assertStrictEquals(mustOk({ reason: "r", training_days_per_week: 3.7 }).training_days_per_week, 4);
  assertStrictEquals(mustOk({ reason: "r", training_days_per_week: 2 }).training_days_per_week, 2);
  assertStrictEquals(mustOk({ reason: "r", training_days_per_week: 7 }).training_days_per_week, 7);
});

Deno.test("validate - explicit split forced to the NEW days, not stale ctx.trainingDays", () => {
  // ctx.trainingDays = 4 (stale profile); new capacity 3 wins — trim.
  const down = mustOk({
    reason: "r",
    training_days_per_week: 3,
    split: ["push", "pull", "legs", "upper"],
  });
  assertEquals(down.split, ["push", "pull", "legs"]);
  // 3 → 5: pad direction.
  const up = mustOk(
    { reason: "r", training_days_per_week: 5, split: ["push", "pull", "legs"] },
    ctxWith({ trainingDays: 3 }),
  );
  assertEquals(up.split, ["push", "pull", "legs", "full-body", "full-body"]);
});

Deno.test("merge - capacity-only 4→3 trims the CURRENT split to the new length", () => {
  const rev = mustOk({ reason: "can only train 3 days now", training_days_per_week: 3 });
  const row = buildNextPlanRow(CURRENT, rev, CTX);
  assertEquals(row.split, ["upper", "lower", "upper"]);
});

Deno.test("merge - capacity-only 3→5 pads the CURRENT split with 'full-body'", () => {
  const cur = { ...CURRENT, split: ["push", "pull", "legs"] };
  const rev = mustOk(
    { reason: "more time now", training_days_per_week: 5 },
    ctxWith({ trainingDays: 3 }),
  );
  const row = buildNextPlanRow(cur, rev, { trainingDays: 3, today: TODAY });
  assertEquals(row.split, ["push", "pull", "legs", "full-body", "full-body"]);
});

Deno.test("merge - split + capacity together: explicit split at the NEW length wins", () => {
  const rev = mustOk({
    reason: "r",
    training_days_per_week: 3,
    split: ["full-body", "conditioning", "full-body", "upper"],
  });
  const row = buildNextPlanRow(CURRENT, rev, CTX);
  assertEquals(row.split, ["full-body", "conditioning", "full-body"]);
});

Deno.test("merge - capacity change with no current plan pads from empty", () => {
  const row = buildNextPlanRow(null, mustOk({ reason: "r", training_days_per_week: 2 }), CTX);
  assertEquals(row.split, ["full-body", "full-body"]);
});

// ── applyPlanRevision write shaping (recording fake client, no network) ───────

interface SupaCall {
  table: string;
  op: string;
  payload?: unknown;
  filters: Array<[string, unknown]>;
}

/** Minimal fake of the supabase-js chains applyPlanRevision uses. */
function fakeSupabase(activeRow: Record<string, unknown> | null) {
  const calls: SupaCall[] = [];
  const client = {
    from(table: string) {
      const call: SupaCall = { table, op: "", filters: [] };
      calls.push(call);
      // deno-lint-ignore no-explicit-any
      const chain: any = {
        select(_cols: string) {
          call.op = "select";
          return chain;
        },
        update(payload: unknown) {
          call.op = "update";
          call.payload = payload;
          return chain;
        },
        insert(payload: unknown) {
          call.op = "insert";
          call.payload = payload;
          return Promise.resolve({ error: null });
        },
        eq(k: string, v: unknown) {
          call.filters.push([k, v]);
          return chain;
        },
        maybeSingle() {
          return Promise.resolve({ data: activeRow, error: null });
        },
        // Awaiting the update chain resolves like supabase-js does.
        // deno-lint-ignore no-explicit-any
        then(onFulfilled: any, onRejected: any) {
          return Promise.resolve({ error: null }).then(onFulfilled, onRejected);
        },
      };
      return chain;
    },
  };
  return { client, calls };
}

Deno.test("apply - capacity change writes the plan AND user_profiles; summary includes days", async () => {
  const { client, calls } = fakeSupabase({ ...CURRENT });
  const userId = CURRENT.user_id as string;
  const res = await applyPlanRevision(
    client,
    userId,
    { reason: "athlete can only train 3 days now", training_days_per_week: 3 },
    { trainingDays: 4, today: TODAY }, // profile still says 4 — the stale value
  );
  if (!res.ok) throw new Error(`expected ok, got: ${res.reason}`);
  assertEquals(res.summary.split, ["upper", "lower", "upper"]);
  assertStrictEquals(res.summary.days, 3);

  const ins = calls.find((c) => c.table === "agent_program_state" && c.op === "insert");
  assert(ins, "expected an agent_program_state insert");
  assertEquals((ins!.payload as Record<string, unknown>).split, ["upper", "lower", "upper"]);

  const prof = calls.find((c) => c.table === "user_profiles");
  assert(prof, "expected a user_profiles write");
  assertStrictEquals(prof!.op, "update");
  assertEquals(prof!.payload, { training_days_per_week: 3 });
  assertEquals(prof!.filters, [["user_id", userId]]);
});

Deno.test("apply - non-capacity revision never touches user_profiles; summary still has days", async () => {
  const { client, calls } = fakeSupabase({ ...CURRENT });
  const res = await applyPlanRevision(
    client,
    CURRENT.user_id as string,
    { reason: "deload", block_intent: "Deload week" },
    { trainingDays: 4, today: TODAY },
  );
  if (!res.ok) throw new Error(`expected ok, got: ${res.reason}`);
  assertStrictEquals(res.summary.days, 4); // current 4-slot split kept
  assertStrictEquals(calls.some((c) => c.table === "user_profiles"), false);
});

// ── local guard copies stay pinned to the onboarding-plan spec ────────────────

Deno.test("normalizeDays - copy matches onboarding-plan/pure.ts semantics", () => {
  assertStrictEquals(normalizeDays(null), 3);
  assertStrictEquals(normalizeDays(undefined), 3);
  assertStrictEquals(normalizeDays(""), 3);
  assertStrictEquals(normalizeDays("abc"), 3);
  assertStrictEquals(normalizeDays(0), 1);
  assertStrictEquals(normalizeDays(9), 7);
  assertStrictEquals(normalizeDays(4.9), 4);
  assertStrictEquals(normalizeDays("5"), 5);
});

Deno.test("forceSplitLength - copy matches onboarding-plan/pure.ts semantics", () => {
  assertEquals(forceSplitLength(["a", "b", "c", "d"], 2), ["a", "b"]);
  assertEquals(forceSplitLength(["a"], 3), ["a", "full-body", "full-body"]);
  assertEquals(forceSplitLength("garbage", 2), ["full-body", "full-body"]);
  assertEquals(forceSplitLength([1, "  x  ", null], 2), ["x", "full-body"]);
});
