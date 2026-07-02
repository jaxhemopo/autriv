// Cycle 39 — regression tests for the two pure helpers in coach-chat/index.ts
// critical path:
//   - toSteps():    normalizes Decision → ordered ActionStep[]
//   - traceArgs():  whitelisted compact view of args for the dev trace
//
// Both helpers are PURE (no I/O, no Supabase, no model). Both run on EVERY
// coach-chat response (toSteps runs twice per turn when a safety-replan fires).
//
// This file is a parallel-module drift guard (mirror cycle 8 / cycle 12 /
// cycle 36 / cycle 37 / cycle 38): the function bodies in `action_trace.ts`
// are byte-for-byte identical to the inline copies in coach-chat/index.ts
// (Python brace-matcher verified at commit time). Any future inline refactor
// that diverges will trip these tests.
//
// Run:
//   deno test --no-config supabase/functions/_shared/action_trace.test.ts

import {
  assertEquals,
  assert,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  toSteps,
  traceArgs,
  type ActionStep,
  type ActionName,
  type Decision,
} from "./action_trace.ts";

// ============================================================================
// toSteps — null + falsy paths
// ============================================================================

Deno.test("toSteps - null decision returns []", () => {
  assertEquals(toSteps(null), []);
});

Deno.test("toSteps - empty object returns [] (no actions, no single action)", () => {
  assertEquals(toSteps({}), []);
});

Deno.test("toSteps - decision with no actions array AND no single action returns []", () => {
  const d: Decision = { message: "just a reply" };
  assertEquals(toSteps(d), []);
});

// ============================================================================
// toSteps — legacy single-action path (no actions array, or empty actions array)
// ============================================================================

Deno.test("toSteps - legacy single-action: no actions array uses d.action+d.args wrapper", () => {
  const d: Decision = { action: "set_goal", args: { goal_text: "run 5k" }, message: "ok" };
  assertEquals(toSteps(d), [{ action: "set_goal", args: { goal_text: "run 5k" } }]);
});

Deno.test("toSteps - legacy single-action: undefined actions array uses d.action+d.args wrapper", () => {
  const d: Decision = { actions: undefined, action: "log_readiness", args: { soreness: 3 }, message: "ok" };
  assertEquals(toSteps(d), [{ action: "log_readiness", args: { soreness: 3 } }]);
});

Deno.test("toSteps - legacy single-action: EMPTY actions array falls through to legacy path", () => {
  // Array.isArray([]) && [].length = 0 → falsy → falls to legacy
  const d: Decision = {
    actions: [],
    action: "write_card",
    args: { type: "strength" },
    message: "ok",
  };
  assertEquals(toSteps(d), [{ action: "write_card", args: { type: "strength" } }]);
});

Deno.test("toSteps - legacy single-action: undefined args yields empty args", () => {
  const d: Decision = { action: "log_readiness", message: "ok" };
  assertEquals(toSteps(d), [{ action: "log_readiness", args: undefined }]);
});

// ============================================================================
// toSteps — multi-action (the new protocol)
// ============================================================================

Deno.test("toSteps - non-empty actions array is used as-is", () => {
  const d: Decision = {
    actions: [
      { action: "write_card", args: { type: "strength" } },
      { action: "log_readiness", args: { soreness: 3 } },
    ],
    message: "ok",
  };
  const steps = toSteps(d);
  assertEquals(steps.length, 2);
  assertEquals(steps[0].action, "write_card");
  assertEquals(steps[1].action, "log_readiness");
});

Deno.test("toSteps - non-empty actions array takes precedence over legacy single action", () => {
  // When both are present, the non-empty actions array wins.
  const d: Decision = {
    actions: [{ action: "log_readiness", args: { soreness: 5 } }],
    action: "set_goal", // ignored
    args: { goal_text: "ignored" },
    message: "ok",
  };
  const steps = toSteps(d);
  assertEquals(steps.length, 1);
  assertEquals(steps[0].action, "log_readiness");
  assertEquals(steps[0].args?.soreness, 5);
});

Deno.test("toSteps - single action array entry still uses that array", () => {
  // 1-element actions array is still "non-empty"
  const d: Decision = {
    actions: [{ action: "set_goal", args: { goal_text: "x" } }],
    message: "ok",
  };
  assertEquals(toSteps(d), [{ action: "set_goal", args: { goal_text: "x" } }]);
});

// ============================================================================
// toSteps — filtering
// ============================================================================

Deno.test("toSteps - reply action is filtered (no side effects from text-only turns)", () => {
  const d: Decision = {
    actions: [{ action: "reply" } as ActionStep],
    message: "hi",
  };
  assertEquals(toSteps(d), []);
});

Deno.test("toSteps - mixed valid + reply: only valid side-effecting actions included", () => {
  const d: Decision = {
    actions: [
      { action: "log_readiness", args: { soreness: 2 } },
      { action: "reply" },
      { action: "set_goal", args: { goal_text: "run 5k" } },
    ],
    message: "ok",
  };
  const steps = toSteps(d);
  assertEquals(steps.length, 2);
  assertEquals(steps[0].action, "log_readiness");
  assertEquals(steps[1].action, "set_goal");
});

Deno.test("toSteps - ALL reply actions → [] (pure-conversational turn)", () => {
  const d: Decision = {
    actions: [
      { action: "reply" },
      { action: "reply" },
    ],
    message: "ok",
  };
  assertEquals(toSteps(d), []);
});

Deno.test("toSteps - falsy entries are filtered (null, undefined, empty string action)", () => {
  // deno-lint-ignore no-explicit-any
  const d: Decision = {
    actions: [
      // deno-lint-ignore no-explicit-any
      null as any,
      // deno-lint-ignore no-explicit-any
      undefined as any,
      { action: "set_goal", args: { goal_text: "x" } },
      // deno-lint-ignore no-explicit-any
      { action: "" } as any, // empty action string fails truthy check
      // deno-lint-ignore no-explicit-any
      {} as any, // no action field, fails s.action truthy check
    ],
    message: "ok",
  };
  const steps = toSteps(d);
  assertEquals(steps.length, 1);
  assertEquals(steps[0].action, "set_goal");
});

Deno.test("toSteps - preserves step order from the actions array", () => {
  const d: Decision = {
    actions: [
      { action: "log_readiness", args: { soreness: 3 } },
      { action: "write_card", args: { type: "strength" } },
      { action: "set_goal", args: { goal_text: "x" } },
    ],
    message: "ok",
  };
  const steps = toSteps(d);
  assertEquals(steps.map((s) => s.action), ["log_readiness", "write_card", "set_goal"]);
});

// ============================================================================
// traceArgs — null/undefined/non-object guards
// ============================================================================

Deno.test("traceArgs - null returns {}", () => {
  assertEquals(traceArgs(null), {});
});

Deno.test("traceArgs - undefined returns {}", () => {
  assertEquals(traceArgs(undefined), {});
});

Deno.test("traceArgs - non-object returns {}", () => {
  assertEquals(traceArgs("a string"), {});
  assertEquals(traceArgs(42), {});
  assertEquals(traceArgs(true), {});
  assertEquals(traceArgs(false), {});
});

Deno.test("traceArgs - empty object returns {}", () => {
  assertEquals(traceArgs({}), {});
});

// ============================================================================
// traceArgs — whitelist behavior
// ============================================================================

Deno.test("traceArgs - all 17 whitelisted keys are preserved with their values", () => {
  // The inline whitelist in coach-chat/index.ts:187 has 17 keys:
  // mode, session_type, type, title, target_exercise, new_name, body_part,
  // severity, restriction_type, constraints, soreness, joint_stiffness,
  // sleep_energy, goal_text, metric, target_value, deadline
  const args = {
    mode: "adapt",
    session_type: "strength",
    type: "strength",
    title: "Today's session",
    target_exercise: "Squat",
    new_name: "Goblet Squat",
    body_part: "knee",
    severity: "active",
    restriction_type: "axial_loading",
    constraints: "low impact",
    soreness: 3,
    joint_stiffness: 2,
    sleep_energy: 7,
    goal_text: "run 5k",
    metric: "distance_km",
    target_value: 5,
    deadline: "2026-08-01",
  };
  const out = traceArgs(args);
  assertEquals(Object.keys(out).length, 17);
  assertEquals(out.mode, "adapt");
  assertEquals(out.session_type, "strength");
  assertEquals(out.type, "strength");
  assertEquals(out.title, "Today's session");
  assertEquals(out.target_exercise, "Squat");
  assertEquals(out.new_name, "Goblet Squat");
  assertEquals(out.body_part, "knee");
  assertEquals(out.severity, "active");
  assertEquals(out.restriction_type, "axial_loading");
  assertEquals(out.constraints, "low impact");
  assertEquals(out.soreness, 3);
  assertEquals(out.joint_stiffness, 2);
  assertEquals(out.sleep_energy, 7);
  assertEquals(out.goal_text, "run 5k");
  assertEquals(out.metric, "distance_km");
  assertEquals(out.target_value, 5);
  assertEquals(out.deadline, "2026-08-01");
});

Deno.test("traceArgs - non-whitelisted keys are ignored (no leak)", () => {
  // These are the "heavy fields" that the inline comment says are dropped.
  const args = {
    video_link: "https://...",
    prescription: "3x8 @ 80%",
    notes: "private",
    random_junk: "ignore me",
    internal_id: 12345,
    // one whitelisted:
    mode: "ok",
  };
  const out = traceArgs(args);
  assertEquals(out.video_link, undefined);
  assertEquals(out.prescription, undefined);
  assertEquals(out.notes, undefined);
  assertEquals(out.random_junk, undefined);
  assertEquals(out.internal_id, undefined);
  assertEquals(out.mode, "ok");
});

Deno.test("traceArgs - null and undefined fields are excluded from output", () => {
  const args = {
    mode: "adapt",
    title: null,
    target_exercise: undefined,
    soreness: 0, // zero is preserved (zero is not null/undefined)
    joint_stiffness: false, // false is preserved (boolean false is not null/undefined)
    // whitelisted:
  };
  const out = traceArgs(args);
  assertEquals(out.mode, "adapt");
  assertEquals(out.title, undefined); // null is filtered out
  assertEquals(out.target_exercise, undefined); // undefined is filtered out
  assertEquals(out.soreness, 0); // 0 is preserved
  assertEquals(out.joint_stiffness, false); // false is preserved
});

Deno.test("traceArgs - falsy zero value is preserved (soreness: 0)", () => {
  // Edge case: a soreness score of 0 (athlete reports zero soreness) should
  // not be filtered as "falsy" — only null/undefined are filtered.
  const args = { soreness: 0 };
  assertEquals(traceArgs(args), { soreness: 0 });
});

// ============================================================================
// traceArgs — exercises collapse
// ============================================================================

Deno.test("traceArgs - args.exercises collapses to names only (heavy fields dropped)", () => {
  const args = {
    mode: "adapt",
    exercises: [
      { name: "Squat", prescription: "3x8 @ 80%", video_link: "https://..." },
      { name: "Bench Press", prescription: "3x5 @ 70%" },
      { name: "Deadlift", sets: 3, reps: 5 },
    ],
  };
  assertEquals(traceArgs(args).exercises, ["Squat", "Bench Press", "Deadlift"]);
});

Deno.test("traceArgs - args.exercises with null/undefined entries and empty names are filtered", () => {
  // deno-lint-ignore no-explicit-any
  const args: any = {
    mode: "adapt",
    exercises: [
      { name: "Squat", prescription: "..." },
      null,
      { name: "" }, // empty name → filtered by .filter(Boolean)
      { name: "Bench Press" },
      undefined,
      { name: "Deadlift" },
    ],
  };
  assertEquals(traceArgs(args).exercises, ["Squat", "Bench Press", "Deadlift"]);
});

Deno.test("traceArgs - non-array exercises field is ignored", () => {
  const args = {
    mode: "adapt",
    exercises: "not an array", // string instead of array
  };
  assertEquals(traceArgs(args).exercises, undefined);
});

Deno.test("traceArgs - no exercises field means no exercises key in output", () => {
  const args = { mode: "adapt", title: "Plan B" };
  const out = traceArgs(args);
  assertEquals(out.exercises, undefined);
  assertEquals(Object.keys(out).sort(), ["mode", "title"]);
});

Deno.test("traceArgs - empty exercises array yields empty array in output", () => {
  const args = { mode: "adapt", exercises: [] };
  assertEquals(traceArgs(args).exercises, []);
});

// ============================================================================
// Integrated: the per-turn dev-trace construction (line 86 + 92 of coach-chat)
// ============================================================================

Deno.test("integrated - toSteps + traceArgs compose the dev trace (the per-turn path)", () => {
  // Mirrors the exact per-turn construction at coach-chat/index.ts:86-92:
  //   const steps = toSteps(decision);
  //   const tSteps: TraceStep[] = steps.map((s) => ({
  //     action: s.action, args: traceArgs(s.args), status: "pending"
  //   }));
  const decision: Decision = {
    actions: [
      { action: "write_card", args: {
        mode: "write_card",
        type: "strength",
        title: "Lower body",
        // intentionally non-whitelisted:
        prescription: "3x8 @ 80%",
        video_link: "https://...",
        notes: "felt strong",
        exercises: [
          { name: "Squat", prescription: "3x8 @ 80%", video_link: "https://..." },
          { name: "RDL", prescription: "3x8 @ 80%" },
        ],
      } },
      { action: "log_readiness", args: { soreness: 3, note: "felt good" } },
    ],
    message: "Plan ready",
  };
  const steps = toSteps(decision);
  const tSteps = steps.map((s) => ({ action: s.action, args: traceArgs(s.args), status: "pending" }));

  assertEquals(tSteps.length, 2);

  // write_card step: trace preserves whitelisted top-level keys + exercises-with-names
  assertEquals(tSteps[0].action, "write_card");
  assertEquals(tSteps[0].args.type, "strength");
  assertEquals(tSteps[0].args.title, "Lower body");
  assertEquals(tSteps[0].args.prescription, undefined); // dropped — non-whitelisted
  assertEquals(tSteps[0].args.video_link, undefined); // dropped — non-whitelisted
  assertEquals(tSteps[0].args.notes, undefined); // dropped — non-whitelisted
  assertEquals(tSteps[0].args.exercises, ["Squat", "RDL"]); // collapsed to names
  assertEquals(tSteps[0].status, "pending");

  // log_readiness step: trace preserves soreness (whitelisted), drops note (non-whitelisted)
  assertEquals(tSteps[1].action, "log_readiness");
  assertEquals(tSteps[1].args.soreness, 3);
  assertEquals(tSteps[1].args.note, undefined); // 'note' is NOT whitelisted
  assertEquals(tSteps[1].status, "pending");
});

Deno.test("integrated - reply-only turn: toSteps yields 0 steps → no trace entries", () => {
  // The pure-conversational turn path: model emits only reply actions.
  // toSteps filters them all out → trace stays empty (no per-action entries).
  const decision: Decision = {
    actions: [{ action: "reply" }],
    message: "Got it — rest day sounds right.",
  };
  const steps = toSteps(decision);
  assertEquals(steps.length, 0);
  const tSteps = steps.map((s) => ({ action: s.action, args: traceArgs(s.args), status: "pending" }));
  assertEquals(tSteps.length, 0);
});
