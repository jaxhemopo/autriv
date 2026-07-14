// Tests for onboarding-plan/pure.ts.
// Run: deno test --no-config supabase/functions/onboarding-plan/pure.test.ts
// No network, no Supabase, no env — pure logic only.

import {
  assert,
  assertEquals,
  assertStrictEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  buildFallbackPlan,
  buildGoalPrompt,
  buildPlanPrompt,
  buildProgramStateInsert,
  buildWeaknessPrompt,
  clampWeeks,
  DEFAULT_TRAINING_DAYS,
  deriveSeedCardType,
  FALLBACK_GOAL_TEXT,
  fallbackGoal,
  fallbackPhaseWeeks,
  fallbackSplit,
  findRescueDate,
  findRescueTarget,
  forceSplitLength,
  getUrlDryRun,
  goalModality,
  isValidUUID,
  modalityDirective,
  modalityWorkoutType,
  mergeOnboardingTags,
  normalizeDays,
  normalizeDeadline,
  normalizePlanText,
  parseGoalResponse,
  parsePlanResponse,
  parseWeaknessResponse,
  RESCUE_GOAL_TEXT_MAX,
  rescueGoalFromText,
  PLAN_DEFAULT_WEEKS,
  PLAN_MAX_WEEKS,
  PLAN_MIN_WEEKS,
  PLAN_TEXT_MAX,
  RATIONALE_MAX,
  resolveDryRun,
  splitSlotModalities,
  stripViolatingExercises,
  validatePlanBody,
  validateTodayCard,
  weeksUntil,
} from "./pure.ts";

const UID = "12345678-1234-1234-1234-123456789abc";
const TODAY = "2026-07-10T09:00:00.000Z";

// ── validatePlanBody ──────────────────────────────────────────────────────────

Deno.test("validatePlanBody - null / non-object / array rejected", () => {
  assertEquals(validatePlanBody(null), "body must not be null");
  assertEquals(validatePlanBody(undefined), "body must not be null");
  assertEquals(validatePlanBody("x"), "body must be an object");
  assertEquals(validatePlanBody([]), "body must be an object");
});

Deno.test("validatePlanBody - user_id required + UUID-shaped", () => {
  assertEquals(validatePlanBody({}), "missing user_id");
  assertEquals(validatePlanBody({ user_id: "nope" }), "user_id must be a UUID");
  assertEquals(validatePlanBody({ user_id: UID }), null);
});

Deno.test("validatePlanBody - text fields must be strings when present", () => {
  assertEquals(validatePlanBody({ user_id: UID, eventText: 42 }), "eventText must be a string");
  assertEquals(validatePlanBody({ user_id: UID, weaknessText: {} }), "weaknessText must be a string");
  assertEquals(validatePlanBody({ user_id: UID, freeText: [] }), "freeText must be a string");
  assertEquals(
    validatePlanBody({ user_id: UID, eventText: "race", weaknessText: null, freeText: undefined }),
    null,
  );
});

Deno.test("isValidUUID - shape check", () => {
  assert(isValidUUID(UID));
  assert(!isValidUUID("12345678-1234-1234-1234-12345678"));
  assert(!isValidUUID(42));
});

Deno.test("normalizePlanText - trims, collapses, caps", () => {
  assertEquals(normalizePlanText("  hi\n\n\n\nthere  "), "hi\n\nthere");
  assertEquals(normalizePlanText(null), "");
  assertEquals(normalizePlanText("x".repeat(PLAN_TEXT_MAX + 50)).length, PLAN_TEXT_MAX);
});

Deno.test("resolveDryRun / getUrlDryRun", () => {
  assert(resolveDryRun(true, null));
  assert(resolveDryRun(false, "1"));
  assert(resolveDryRun(undefined, "true"));
  assert(!resolveDryRun(undefined, null));
  assertEquals(getUrlDryRun("https://x.fn/onboarding-plan?dry_run=1"), "1");
  assertEquals(getUrlDryRun("not a url"), null);
});

// ── normalizeDeadline / weeksUntil ────────────────────────────────────────────

Deno.test("normalizeDeadline - valid future date passes", () => {
  assertEquals(normalizeDeadline("2026-09-01", TODAY), "2026-09-01");
});

Deno.test("normalizeDeadline - hallucination guards: bad format / past / today / garbage → null", () => {
  assertEquals(normalizeDeadline("Sept 1st", TODAY), null);
  assertEquals(normalizeDeadline("2026-9-1", TODAY), null);
  assertEquals(normalizeDeadline("2026-01-01", TODAY), null);   // past
  assertEquals(normalizeDeadline("2026-07-10", TODAY), null);   // today (not strictly future)
  assertEquals(normalizeDeadline(20260901, TODAY), null);
  assertEquals(normalizeDeadline(null, TODAY), null);
  assertEquals(normalizeDeadline("0000-99-99", TODAY), null);
});

Deno.test("weeksUntil - week math", () => {
  assertEquals(weeksUntil("2026-08-07", TODAY), 4);
  assertEquals(weeksUntil(null, TODAY), null);
});

// ── clampWeeks ────────────────────────────────────────────────────────────────

Deno.test("clampWeeks - finite model value clamped to 4..16", () => {
  assertEquals(clampWeeks(8, null, TODAY), 8);
  assertEquals(clampWeeks(1, null, TODAY), PLAN_MIN_WEEKS);
  assertEquals(clampWeeks(99, null, TODAY), PLAN_MAX_WEEKS);
  assertEquals(clampWeeks(7.6, null, TODAY), 8); // rounded
});

Deno.test("clampWeeks - missing value derives from deadline, clamped", () => {
  assertEquals(clampWeeks(null, "2026-08-21", TODAY), 6);        // 6 weeks out
  assertEquals(clampWeeks(undefined, "2026-07-24", TODAY), PLAN_MIN_WEEKS); // 2 weeks → floor
  assertEquals(clampWeeks("nope", "2027-07-10", TODAY), PLAN_MAX_WEEKS);    // 52 weeks → ceiling
});

Deno.test("clampWeeks - no value, no deadline → default 8", () => {
  assertEquals(clampWeeks(null, null, TODAY), PLAN_DEFAULT_WEEKS);
  assertEquals(clampWeeks(NaN, null, TODAY), PLAN_DEFAULT_WEEKS);
});

// ── normalizeDays / forceSplitLength ──────────────────────────────────────────

Deno.test("normalizeDays - clamps to 1..7, garbage → default 3", () => {
  assertEquals(normalizeDays(4), 4);
  assertEquals(normalizeDays(0), 1);
  assertEquals(normalizeDays(9), 7);
  assertEquals(normalizeDays(null), DEFAULT_TRAINING_DAYS);
  assertEquals(normalizeDays("x"), DEFAULT_TRAINING_DAYS);
});

Deno.test("forceSplitLength - exact length passes through", () => {
  assertEquals(forceSplitLength(["upper", "lower", "full-body"], 3), ["upper", "lower", "full-body"]);
});

Deno.test("forceSplitLength - short split pads with full-body", () => {
  assertEquals(forceSplitLength(["upper"], 3), ["upper", "full-body", "full-body"]);
});

Deno.test("forceSplitLength - long split trims", () => {
  assertEquals(forceSplitLength(["a", "b", "c", "d", "e"], 2), ["a", "b"]);
});

Deno.test("forceSplitLength - garbage entries dropped, non-array → all full-body", () => {
  assertEquals(forceSplitLength(["upper", 42, "", null, "lower"], 3), ["upper", "lower", "full-body"]);
  assertEquals(forceSplitLength("not an array", 2), ["full-body", "full-body"]);
  assertEquals(forceSplitLength(null, 2), ["full-body", "full-body"]);
});

// ── fallback plan ─────────────────────────────────────────────────────────────

Deno.test("fallbackSplit - templates sized to days", () => {
  for (let d = 1; d <= 7; d++) {
    assertEquals(fallbackSplit(d, false).length, d, `days=${d}`);
  }
  assertEquals(fallbackSplit(3, false), ["full-body", "full-body", "full-body"]);
  assertEquals(fallbackSplit(4, false), ["upper", "lower", "upper", "lower"]);
  assertEquals(fallbackSplit(5, false), ["upper", "lower", "push", "pull", "legs"]);
});

Deno.test("fallbackSplit - weakness claims the last slot only at 3+ days", () => {
  assertEquals(fallbackSplit(3, true), ["full-body", "full-body", "mobility"]);
  assertEquals(fallbackSplit(5, true), ["upper", "lower", "push", "pull", "mobility"]);
  assertEquals(fallbackSplit(2, true), ["full-body", "full-body"]); // never trade a day away at 1–2
});

Deno.test("fallbackPhaseWeeks - sums to total, every phase >= 1", () => {
  for (let w = PLAN_MIN_WEEKS; w <= PLAN_MAX_WEEKS; w++) {
    const { base, build, peak } = fallbackPhaseWeeks(w);
    assertEquals(base + build + peak, w, `weeks=${w}`);
    assert(base >= 1 && build >= 1 && peak >= 1, `weeks=${w}`);
  }
});

Deno.test("buildFallbackPlan - Base/Build/Peak arc, right shapes", () => {
  const p = buildFallbackPlan(4, 8, false);
  assertEquals(p.program_length_weeks, 8);
  assertEquals(p.phases.map((x) => x.phase_name), ["Base", "Build", "Peak"]);
  assertEquals(p.phases.map((x) => x.phase_index), [1, 2, 3]);
  assertEquals(p.split.length, 4);
  assert(p.coach_rationale.length > 0 && p.coach_rationale.length <= RATIONALE_MAX);
  for (const ph of p.phases) {
    assert(typeof ph.block_intent === "string" && ph.block_intent.length > 0);
    assert(typeof ph.weeks === "number" && ph.weeks >= 1);
  }
});

Deno.test("buildFallbackPlan - garbage days/weeks still produce a sane plan", () => {
  const p = buildFallbackPlan(NaN as unknown as number, 999, true);
  assertEquals(p.split.length, DEFAULT_TRAINING_DAYS);
  assertEquals(p.program_length_weeks, PLAN_MAX_WEEKS);
  assertEquals(p.split[p.split.length - 1], "mobility");
});

// ── goal parsing ──────────────────────────────────────────────────────────────

Deno.test("parseGoalResponse - happy path", () => {
  const raw = JSON.stringify({
    archetype: "event",
    goal_text: "Run the city half marathon",
    metric: "half_marathon_time",
    target_value: "sub-1:45",
    deadline: "2026-10-04",
  });
  const r = parseGoalResponse(raw, TODAY);
  assert(r.ok);
  assertEquals(r.result.archetype, "event");
  assertEquals(r.result.deadline, "2026-10-04");
  assertEquals(r.result.metric, "half_marathon_time");
});

Deno.test("parseGoalResponse - invented archetype coerces to open", () => {
  const r = parseGoalResponse(JSON.stringify({ archetype: "aesthetic", goal_text: "look good" }), TODAY);
  assert(r.ok);
  assertEquals(r.result.archetype, "open");
});

Deno.test("parseGoalResponse - past deadline nulled + event downgrades to open", () => {
  const r = parseGoalResponse(
    JSON.stringify({ archetype: "event", goal_text: "race", deadline: "2025-01-01" }),
    TODAY,
  );
  assert(r.ok);
  assertEquals(r.result.deadline, null);
  assertEquals(r.result.archetype, "open"); // event without a deadline is not an event
});

Deno.test("parseGoalResponse - non-date deadline nulled; target archetype survives", () => {
  const r = parseGoalResponse(
    JSON.stringify({ archetype: "target", goal_text: "squat 140kg", deadline: "soon", target_value: 140 }),
    TODAY,
  );
  assert(r.ok);
  assertEquals(r.result.deadline, null);
  assertEquals(r.result.archetype, "target");
  assertEquals(r.result.target_value, "140"); // numeric target coerced to string
});

Deno.test("parseGoalResponse - empty goal_text fails (caller falls back)", () => {
  assert(!parseGoalResponse(JSON.stringify({ archetype: "open", goal_text: "  " }), TODAY).ok);
  assert(!parseGoalResponse(JSON.stringify({ archetype: "open" }), TODAY).ok);
});

Deno.test("parseGoalResponse - garbage input fails, fenced JSON passes", () => {
  assert(!parseGoalResponse("not json at all {{{", TODAY).ok);
  assert(!parseGoalResponse(null, TODAY).ok);
  assert(!parseGoalResponse("[]", TODAY).ok);
  const fenced = "```json\n" + JSON.stringify({ archetype: "open", goal_text: "get fit" }) + "\n```";
  const r = parseGoalResponse(fenced, TODAY);
  assert(r.ok);
  assertEquals(r.result.goal_text, "get fit");
});

Deno.test("fallbackGoal - profile goal wins, else canned text", () => {
  assertEquals(fallbackGoal("lose weight").goal_text, "lose weight");
  assertEquals(fallbackGoal("").goal_text, FALLBACK_GOAL_TEXT);
  assertEquals(fallbackGoal(null).goal_text, FALLBACK_GOAL_TEXT);
  assertEquals(fallbackGoal("x").archetype, "open");
  assertStrictEquals(fallbackGoal("x").deadline, null);
});

// ── rescueGoalFromText (deterministic model-outage rescue) ────────────────────
// TODAY is 2026-07-10 throughout.

Deno.test("rescueGoalFromText - LIVE-FIRE input: typed Bronco event survives a model outage", () => {
  // The exact input the 2026-07 outage lost to a 'maintain' fallback goal.
  const r = rescueGoalFromText(
    "Bronco fitness test on 2026-09-07, need sub 5:00",
    "",
    "maintain",
    TODAY,
  );
  assertEquals(r.archetype, "event");
  assertEquals(r.deadline, "2026-09-07");
  assertEquals(r.target_value, "sub 5:00");
  assertEquals(r.goal_text, "Bronco fitness test on 2026-09-07, need sub 5:00"); // verbatim
  assertStrictEquals(r.metric, null); // never invented
});

Deno.test("rescueGoalFromText - LIVE-FIRE goal_text still drives a conditioning-dominant plan", () => {
  // Step-4 wiring: index.ts computes goalModality(goal.goal_text, goal.metric)
  // AFTER the fallback assignment, so the rescued goal must classify correctly.
  const r = rescueGoalFromText(
    "Bronco fitness test on 2026-09-07, need sub 5:00",
    "",
    "maintain",
    TODAY,
  );
  assertEquals(goalModality(r.goal_text, r.metric), "conditioning");
});

Deno.test("rescueGoalFromText - month-name dates: 'Sep 12' / '12 Sep' / 'September 12' → next occurrence", () => {
  assertEquals(rescueGoalFromText("trial game Sep 12", "", "", TODAY).deadline, "2026-09-12");
  assertEquals(rescueGoalFromText("trial game on 12 Sep", "", "", TODAY).deadline, "2026-09-12");
  assertEquals(rescueGoalFromText("wedding on September 12", "", "", TODAY).deadline, "2026-09-12");
  assertEquals(rescueGoalFromText("comp 3rd August", "", "", TODAY).deadline, "2026-08-03");
  assertEquals(rescueGoalFromText("trial game Sep 12", "", "", TODAY).archetype, "event");
});

Deno.test("rescueGoalFromText - month-name year rollover: date already passed this year → next year", () => {
  assertEquals(rescueGoalFromText("season starts Feb 3", "", "", TODAY).deadline, "2027-02-03");
  // Today itself is not strictly future → rolls a full year.
  assertEquals(rescueGoalFromText("race on 10 July", "", "", TODAY).deadline, "2027-07-10");
});

Deno.test("rescueGoalFromText - explicit past year is rejected, never rolled over", () => {
  const r = rescueGoalFromText("marathon Sep 12 2025", "", "", TODAY);
  assertStrictEquals(r.deadline, null);
  assertEquals(r.archetype, "open"); // no date, no target → open
});

Deno.test("rescueGoalFromText - past/today ISO dates rejected → open", () => {
  const past = rescueGoalFromText("race on 2025-01-01", "", "maintain", TODAY);
  assertStrictEquals(past.deadline, null);
  assertEquals(past.archetype, "open");
  assertEquals(past.goal_text, "race on 2025-01-01"); // text still kept verbatim
  const today = rescueGoalFromText("race on 2026-07-10", "", "", TODAY);
  assertStrictEquals(today.deadline, null); // not strictly future
});

Deno.test("rescueGoalFromText - impossible calendar dates rejected", () => {
  assertStrictEquals(rescueGoalFromText("comp on Feb 30", "", "", TODAY).deadline, null);
  assertStrictEquals(rescueGoalFromText("comp on 45 Sep", "", "", TODAY).deadline, null);
  assertStrictEquals(rescueGoalFromText("comp on 2026-13-40", "", "", TODAY).deadline, null);
});

Deno.test("rescueGoalFromText - target without a date → archetype 'target'", () => {
  const bw = rescueGoalFromText("deadlift 2xBW", "", "", TODAY);
  assertEquals(bw.archetype, "target");
  assertEquals(bw.target_value, "2xBW");

  const kg = rescueGoalFromText("squat 180 kg", "", "", TODAY);
  assertEquals(kg.archetype, "target");
  assertEquals(kg.target_value, "180 kg");

  const under = rescueGoalFromText("get bodyweight under 90 for summer", "", "", TODAY);
  assertEquals(under.archetype, "target");
  assertEquals(under.target_value, "under 90"); // unit-less; never swallows the next word

  const sub = rescueGoalFromText("run 5k sub-20:00", "", "", TODAY);
  assertEquals(sub.archetype, "target");
  assertEquals(sub.target_value, "sub-20:00");
});

Deno.test("rescueGoalFromText - eventText with neither date nor target → open, text kept", () => {
  const r = rescueGoalFromText("club rugby season", "", "maintain", TODAY);
  assertEquals(r.archetype, "open");
  assertEquals(r.goal_text, "club rugby season");
  assertStrictEquals(r.deadline, null);
  assertStrictEquals(r.target_value, null);
});

Deno.test("rescueGoalFromText - empty eventText: goal-ish freeText wins, archetype open", () => {
  const r = rescueGoalFromText("", "want to get fitter for footy by Sep 12", "maintain", TODAY);
  assertEquals(r.archetype, "open"); // freeText path never claims 'event'
  assertEquals(r.goal_text, "want to get fitter for footy by Sep 12");
  assertEquals(r.deadline, "2026-09-12"); // date still attached for clampWeeks
});

Deno.test("rescueGoalFromText - empty/garbage inputs → old profile-goal fallback exactly", () => {
  assertEquals(rescueGoalFromText("", "", "maintain", TODAY), fallbackGoal("maintain"));
  assertEquals(rescueGoalFromText("", "!!! ??? 123", null, TODAY), fallbackGoal(null)); // no 3 letters → not goal-ish
  assertEquals(rescueGoalFromText("", "", "", TODAY).goal_text, FALLBACK_GOAL_TEXT);
});

Deno.test("rescueGoalFromText - goal_text capped at 200 chars", () => {
  const long = "Bronco test " + "x".repeat(500);
  const r = rescueGoalFromText(long, "", "", TODAY);
  assert(r.goal_text.length <= RESCUE_GOAL_TEXT_MAX);
  assert(r.goal_text.startsWith("Bronco test"));
});

Deno.test("findRescueDate - ISO wins over month-name; scans skip invalid candidates", () => {
  assertEquals(findRescueDate("maybe 12 Sep or 2026-08-01", TODAY), "2026-08-01");
  assertEquals(findRescueDate("2025-01-01 then 12 Sep", TODAY), "2026-09-12"); // past ISO skipped
  assertStrictEquals(findRescueDate("no dates here", TODAY), null);
  assertStrictEquals(findRescueDate("", TODAY), null);
});

Deno.test("findRescueTarget - most specific pattern wins; garbage → null", () => {
  assertEquals(findRescueTarget("need sub 5:00 at 90 kg"), "sub 5:00"); // time beats plain kg
  assertEquals(findRescueTarget("sub 20 5k"), "sub 20");
  assertEquals(findRescueTarget("hold 1.5 x BW for reps"), "1.5 x BW");
  assertStrictEquals(findRescueTarget("just vibes"), null);
  assertStrictEquals(findRescueTarget(""), null);
});

// ── weakness parsing ──────────────────────────────────────────────────────────

Deno.test("parseWeaknessResponse - niggle happy path", () => {
  const r = parseWeaknessResponse(JSON.stringify({
    kind: "niggle",
    body_part: "left knee",
    description: "cranky going downstairs",
  }));
  assert(r.ok);
  assertEquals(r.result.kind, "niggle");
  assertEquals(r.result.body_part, "left knee");
  assertStrictEquals(r.result.focus_text, null);
});

Deno.test("parseWeaknessResponse - niggle WITHOUT body_part downgrades to none (no invented ledger rows)", () => {
  const r = parseWeaknessResponse(JSON.stringify({ kind: "niggle", description: "hurts sometimes" }));
  assert(r.ok);
  assertEquals(r.result.kind, "none");
  assertStrictEquals(r.result.body_part, null);
});

Deno.test("parseWeaknessResponse - focus happy path + focus without text → none", () => {
  const ok = parseWeaknessResponse(JSON.stringify({ kind: "focus", focus_text: "Stronger posterior chain" }));
  assert(ok.ok);
  assertEquals(ok.result.kind, "focus");
  assertEquals(ok.result.focus_text, "Stronger posterior chain");

  const bad = parseWeaknessResponse(JSON.stringify({ kind: "focus", focus_text: "" }));
  assert(bad.ok);
  assertEquals(bad.result.kind, "none");
});

Deno.test("parseWeaknessResponse - invented kind → none; garbage fails", () => {
  const r = parseWeaknessResponse(JSON.stringify({ kind: "injury", body_part: "knee" }));
  assert(r.ok);
  assertEquals(r.result.kind, "none");
  assert(!parseWeaknessResponse("{{{").ok);
  assert(!parseWeaknessResponse("").ok);
});

// ── plan parsing ──────────────────────────────────────────────────────────────

const VALID_PLAN = {
  program_length_weeks: 10,
  phases: [
    { phase_index: 1, phase_name: "Accumulation", block_intent: "Volume first." },
    { phase_index: 2, phase_name: "Intensification", block_intent: "Load up." },
  ],
  split: ["upper", "lower", "mobility"],
  coach_rationale: "Ten weeks to the race.",
  today_card: {
    type: "strength",
    title: "Upper Body Foundations",
    coach_note: "Ease in.",
    exercises: [
      { name: "Dumbbell Bench Press", prescription: "Setup: flat bench\nVolume: 3x8\nExecution: control down\nRest: 90s" },
      { name: "One-Arm Row", prescription: "Setup: bench support\nVolume: 3x10\nExecution: pull to hip\nRest: 60s" },
    ],
  },
};

Deno.test("parsePlanResponse - happy path, phases re-indexed 0-based", () => {
  const r = parsePlanResponse(JSON.stringify(VALID_PLAN));
  assert(r.ok);
  assertEquals(r.result.phases.map((p) => p.phase_index), [1, 2]); // model's own indices ignored
  assertEquals(r.result.phases[0].phase_name, "Accumulation");
  assertEquals(r.result.coach_rationale, "Ten weeks to the race.");
  assert(r.result.today_card !== null);
  assertEquals(r.result.today_card!.exercises.length, 2);
});

Deno.test("parsePlanResponse - no valid phases fails the plan", () => {
  assert(!parsePlanResponse(JSON.stringify({ ...VALID_PLAN, phases: [] })).ok);
  assert(!parsePlanResponse(JSON.stringify({ ...VALID_PLAN, phases: [{ block_intent: "x" }] })).ok);
  assert(!parsePlanResponse(JSON.stringify({ ...VALID_PLAN, phases: "not an array" })).ok);
  assert(!parsePlanResponse("garbage").ok);
});

Deno.test("parsePlanResponse - invalid today_card nulls out without failing the plan", () => {
  const noTitle = { ...VALID_PLAN, today_card: { type: "strength", exercises: [{ name: "Squat" }] } };
  const r1 = parsePlanResponse(JSON.stringify(noTitle));
  assert(r1.ok);
  assertStrictEquals(r1.result.today_card, null);

  const noExercises = { ...VALID_PLAN, today_card: { title: "Day 1", exercises: [] } };
  const r2 = parsePlanResponse(JSON.stringify(noExercises));
  assert(r2.ok);
  assertStrictEquals(r2.result.today_card, null);

  const missing = { ...VALID_PLAN, today_card: undefined };
  const r3 = parsePlanResponse(JSON.stringify(missing));
  assert(r3.ok);
  assertStrictEquals(r3.result.today_card, null);
});

Deno.test("parsePlanResponse - rationale capped at 400 chars", () => {
  const long = { ...VALID_PLAN, coach_rationale: "y".repeat(1000) };
  const r = parsePlanResponse(JSON.stringify(long));
  assert(r.ok);
  assertEquals(r.result.coach_rationale.length, RATIONALE_MAX);
});

Deno.test("validateTodayCard - defaults + garbage exercise rows dropped", () => {
  const c = validateTodayCard({
    title: "Session 1",
    exercises: [{ name: "Goblet Squat" }, { name: "" }, "junk", { prescription: "no name" }],
  });
  assert(c !== null);
  assertEquals(c!.type, "strength"); // default
  assertEquals(c!.coach_note, "");
  assertEquals(c!.exercises.length, 1);
  assertEquals(c!.exercises[0].prescription, "");
  assertStrictEquals(validateTodayCard(null), null);
  assertStrictEquals(validateTodayCard([]), null);
});

// ── stripViolatingExercises ───────────────────────────────────────────────────

Deno.test("stripViolatingExercises - removes flagged names case-insensitively", () => {
  const exercises = [
    { name: "Back Squat", prescription: "x" },
    { name: "Bench Press", prescription: "y" },
  ];
  const { kept, stripped } = stripViolatingExercises(exercises, [{ exercise: "back squat" }]);
  assertEquals(kept.map((e) => e.name), ["Bench Press"]);
  assertEquals(stripped, ["Back Squat"]);
});

Deno.test("stripViolatingExercises - no violations is a pass-through copy", () => {
  const exercises = [{ name: "Row", prescription: "z" }];
  const { kept, stripped } = stripViolatingExercises(exercises, []);
  assertEquals(kept, exercises);
  assert(kept !== exercises); // copy, not the same reference
  assertEquals(stripped, []);
});

// ── buildProgramStateInsert (column names pinned to the migration) ────────────

Deno.test("buildProgramStateInsert - exact column names + values", () => {
  const plan = {
    program_length_weeks: 8,
    phases: [
      { phase_index: 1, phase_name: "Base", block_intent: "Foundations." },
      { phase_index: 2, phase_name: "Build", block_intent: "Load." },
    ],
    split: ["upper", "lower", "full-body"],
    coach_rationale: "Why.",
  };
  const row = buildProgramStateInsert(UID, plan, "2026-09-01", TODAY);
  assertEquals(row, {
    user_id: UID,
    status: "active",
    plan_exists: true,
    program_length_weeks: 8,
    current_week: 1,
    week_anchor_date: "2026-07-10",
    phase_index: 1,
    phase_name: "Base",
    block_intent: "Foundations.",
    target_date: "2026-09-01",
    split: ["upper", "lower", "full-body"],
    phases: plan.phases,
    coach_rationale: "Why.",
  });
});

Deno.test("buildProgramStateInsert - null deadline + empty phases stay null-safe", () => {
  const row = buildProgramStateInsert(
    UID,
    { program_length_weeks: 8, phases: [], split: [], coach_rationale: "" },
    null,
    TODAY,
  );
  assertStrictEquals(row.target_date, null);
  assertStrictEquals(row.phase_name, null);
  assertStrictEquals(row.block_intent, null);
  assertEquals(row.plan_exists, true); // ALWAYS true
});

// ── mergeOnboardingTags ───────────────────────────────────────────────────────

Deno.test("mergeOnboardingTags - preserves existing keys, adds archetype", () => {
  const merged = mergeOnboardingTags({ intake_memory_count: 3 }, "event");
  assertEquals(merged, { intake_memory_count: 3, goal_archetype: "event" });
});

Deno.test("mergeOnboardingTags - non-object existing replaced, never throws", () => {
  assertEquals(mergeOnboardingTags(null, "open"), { goal_archetype: "open" });
  assertEquals(mergeOnboardingTags("junk", "open"), { goal_archetype: "open" });
  assertEquals(mergeOnboardingTags([1, 2], "open"), { goal_archetype: "open" });
  assertEquals(mergeOnboardingTags({ goal_archetype: "event" }, "target"), { goal_archetype: "target" });
});

// ── prompt builders (shape smoke tests — the content is model-facing) ─────────

Deno.test("buildGoalPrompt - carries today's date + all three inputs", () => {
  const { system, user } = buildGoalPrompt({
    eventText: "hyrox in november",
    freeText: "also want bigger arms",
    profileGoal: "build_muscle",
    todayIso: TODAY,
  });
  assert(system.includes("event"));
  assert(system.includes("NEVER invent"));
  assert(user.includes("2026-07-10"));
  assert(user.includes("hyrox in november"));
  assert(user.includes("build_muscle"));
  assert(user.includes("bigger arms"));
});

Deno.test("buildWeaknessPrompt - carries the note", () => {
  const { system, user } = buildWeaknessPrompt("my left knee clicks");
  assert(system.includes("niggle"));
  assert(user.includes("my left knee clicks"));
});

Deno.test("buildPlanPrompt - carries goal, days, banned keywords, memories", () => {
  const { system, user } = buildPlanPrompt({
    todayIso: TODAY,
    goal: { archetype: "event", goal_text: "half marathon", metric: null, target_value: null, deadline: "2026-10-04" },
    level: "intermediate",
    equipment: "home gym",
    days: 4,
    sessionMinutes: 45,
    injuries: [{ body_part: "left knee", description: "meniscus flare", severity: "severe" }],
    safetyHints: [{ body_part: "left knee", banned_keywords: ["squat", "lunge"] }],
    memories: [{ category: "schedule", content: "trains mornings only" }],
    weaknessNote: "niggle: left knee",
  });
  assert(system.includes("EXACTLY 4 entries"));
  assert(system.includes("mobility/prehab"));
  assert(system.includes("Setup:"));
  assert(user.includes("half marathon"));
  assert(user.includes("2026-10-04"));
  assert(user.includes("squat, lunge"));
  assert(user.includes("trains mornings only"));
  assert(user.includes("meniscus flare"));
});

Deno.test("buildPlanPrompt - no weakness → no forced mobility instruction", () => {
  const { system } = buildPlanPrompt({
    todayIso: TODAY,
    goal: { archetype: "open", goal_text: "get fit", metric: null, target_value: null, deadline: null },
    level: null,
    equipment: null,
    days: 3,
    sessionMinutes: null,
    injuries: [],
    safetyHints: [],
    memories: [],
    weaknessNote: null,
  });
  assert(!system.includes("Include one mobility/prehab slot"));
});

// ── goalModality (D4 goal-fit allocation) ─────────────────────────────────────

Deno.test("goalModality - conditioning-flavoured goals", () => {
  assertEquals(goalModality("sub-5:00 Bronco", null), "conditioning");
  assertEquals(goalModality("run a sub-20 5k", "5k_time"), "conditioning");
  assertEquals(goalModality("HYROX in October", null), "conditioning");
  assertEquals(goalModality("pass the beep test for trials", null), "conditioning");
  assertEquals(goalModality("build a bigger engine for footy", null), "conditioning");
  assertEquals(goalModality("2k erg under 7 minutes", null), "conditioning");
  assertEquals(goalModality("", "yo-yo_test_level"), "conditioning");
  assertEquals(goalModality("marathon next year", null), "conditioning");
});

Deno.test("goalModality - strength-flavoured goals", () => {
  assertEquals(goalModality("140kg back squat", "back_squat_1rm"), "strength");
  assertEquals(goalModality("bench 100kg", null), "strength");
  assertEquals(goalModality("bigger deadlift", null), "strength");
  assertEquals(goalModality("hit a 500kg powerlifting total", null), "strength");
  assertEquals(goalModality("get stronger overall", "strength"), "strength");
});

Deno.test("goalModality - conditioning wins ties; no marker → balanced", () => {
  // An engine-test goal that mentions lifting still needs a conditioning runway.
  assertEquals(goalModality("sub-5 Bronco but keep my squat", null), "conditioning");
  assertEquals(goalModality("get fitter and feel better", null), "balanced");
  assertEquals(goalModality(null, null), "balanced");
  // Word boundaries: no false positives from substrings.
  assertEquals(goalModality("handle pressure better in games", null), "balanced");
  assertEquals(goalModality("grow my crown of thorns collection", null), "balanced");
});

Deno.test("modalityDirective - dominant modality owns ceil(days/2) slots", () => {
  const c = modalityDirective("conditioning", 5);
  assert(c.includes("CONDITIONING-DOMINANT"));
  assert(c.includes("At least 3 of the 5"));
  const s = modalityDirective("strength", 4);
  assert(s.includes("STRENGTH-DOMINANT"));
  assert(s.includes("At least 2 of the 4"));
  assert(modalityDirective("balanced", 3).includes("BALANCED"));
});

Deno.test("modalityDirective - dominant variants steer toward compound slots on scarce weeks", () => {
  const c = modalityDirective("conditioning", 3);
  assert(c.includes('"lower + conditioning"'));
  assert(c.includes("max two per slot"));
  const s = modalityDirective("strength", 2);
  assert(s.includes('"upper + conditioning"'));
  assert(s.includes("max two per slot"));
});

// ── splitSlotModalities (compound split days) ─────────────────────────────────

Deno.test("splitSlotModalities - 'upper + conditioning' → two modalities", () => {
  assertEquals(splitSlotModalities("upper + conditioning"), ["upper", "conditioning"]);
});

Deno.test("splitSlotModalities - slash and ampersand separators", () => {
  assertEquals(splitSlotModalities("lower/cond"), ["lower", "cond"]);
  assertEquals(splitSlotModalities("push & engine"), ["push", "engine"]);
});

Deno.test("splitSlotModalities - standalone ' and ' separator, lowercased", () => {
  assertEquals(splitSlotModalities("Upper and Engine"), ["upper", "engine"]);
  assertEquals(splitSlotModalities("Upper AND Engine"), ["upper", "engine"]);
});

Deno.test("splitSlotModalities - 'and' inside a word is NOT a separator", () => {
  assertEquals(splitSlotModalities("band work"), ["band work"]);
});

Deno.test("splitSlotModalities - single modality passes through (hyphen untouched)", () => {
  assertEquals(splitSlotModalities("mobility"), ["mobility"]);
  assertEquals(splitSlotModalities("full-body"), ["full-body"]);
});

Deno.test("splitSlotModalities - object slots read the slotLabel keys", () => {
  assertEquals(splitSlotModalities({ focus: "Upper + Conditioning" }), ["upper", "conditioning"]);
  assertEquals(splitSlotModalities({ name: "push" }), ["push"]);
});

Deno.test("splitSlotModalities - garbage → empty array", () => {
  assertEquals(splitSlotModalities(null), []);
  assertEquals(splitSlotModalities(undefined), []);
  assertEquals(splitSlotModalities(42), []);
  assertEquals(splitSlotModalities([]), []);
  assertEquals(splitSlotModalities({}), []);
  assertEquals(splitSlotModalities("   "), []);
  assertEquals(splitSlotModalities("+ + +"), []);
});

Deno.test("splitSlotModalities - 3-way capped at 2", () => {
  assertEquals(splitSlotModalities("upper + lower + conditioning"), ["upper", "lower"]);
});

Deno.test("splitSlotModalities - dedupes repeated modalities", () => {
  assertEquals(splitSlotModalities("upper + upper"), ["upper"]);
  assertEquals(splitSlotModalities("Upper + upper + conditioning"), ["upper", "conditioning"]);
});

Deno.test("buildPlanPrompt - compound split rule + first-modality-only today_card", () => {
  const { system } = buildPlanPrompt({
    todayIso: TODAY,
    goal: { archetype: "open", goal_text: "get fit", metric: null, target_value: null, deadline: null },
    level: null,
    equipment: null,
    days: 3,
    sessionMinutes: null,
    injuries: [],
    safetyHints: [],
    memories: [],
    weaknessNote: null,
  });
  assert(system.includes('A split slot MAY pair two modalities as "X + Y"'));
  assert(system.includes("never pair more than two"));
  assert(system.includes("recovery/mobility days stay single"));
  assert(system.includes("the today_card covers ONLY the FIRST modality (X)"));
  assert(system.includes("daily continuity"));
});

Deno.test("buildPlanPrompt - carries the modality directive (default balanced)", () => {
  const base = {
    todayIso: TODAY,
    goal: { archetype: "event" as const, goal_text: "sub-5:00 Bronco", metric: "bronco_time", target_value: "5:00", deadline: "2026-08-17" },
    level: null,
    equipment: null,
    days: 4,
    sessionMinutes: null,
    injuries: [],
    safetyHints: [],
    memories: [],
    weaknessNote: null,
  };
  const cond = buildPlanPrompt({ ...base, modality: "conditioning" }).system;
  assert(cond.includes("CONDITIONING-DOMINANT"));
  assert(cond.includes("At least 2 of the 4"));
  const dflt = buildPlanPrompt(base).system; // modality omitted → balanced
  assert(dflt.includes("MODALITY MIX — BALANCED"));
});

Deno.test("buildPlanPrompt - grounding rule + log_type + honest-type card schema", () => {
  const { system } = buildPlanPrompt({
    todayIso: TODAY,
    goal: { archetype: "open", goal_text: "get fit", metric: null, target_value: null, deadline: null },
    level: null,
    equipment: null,
    days: 3,
    sessionMinutes: null,
    injuries: [],
    safetyHints: [],
    memories: [],
    weaknessNote: null,
  });
  assert(system.includes("GROUNDING"));
  assert(system.includes("ONLY constraints listed in the ACTIVE INJURIES input"));
  assert(system.includes("make no injury or safety claims"));
  assert(system.includes("log_type: string"));
  assert(system.includes('"weight_reps"'));
  assert(system.includes('"distance_time"'));
  assert(system.includes("type must HONESTLY describe the session and match split[0]"));
});

Deno.test("validateTodayCard - log_type tolerance: valid kept, garbage omitted", () => {
  const c = validateTodayCard({
    title: "Session 1",
    exercises: [
      { name: "Goblet Squat", prescription: "x", log_type: "weight_reps" },
      { name: "Tempo Run", prescription: "y", log_type: "Distance_Time" }, // normalized
      { name: "Plank", prescription: "z", log_type: "sets_of_pain" },      // invalid → omitted
      { name: "Dead Bug", prescription: "w" },                              // missing → omitted
    ],
  });
  assert(c !== null);
  assertEquals(c!.exercises[0].log_type, "weight_reps");
  assertEquals(c!.exercises[1].log_type, "distance_time");
  assertStrictEquals(c!.exercises[2].log_type, undefined);
  assertStrictEquals(c!.exercises[3].log_type, undefined);
});

// ── deriveSeedCardType (honest seed-card type, live-fire fix 2026-07-14) ──────

Deno.test("modalityWorkoutType - slot label conventions map to workout types", () => {
  assertEquals(modalityWorkoutType("upper"), "strength");
  assertEquals(modalityWorkoutType("lower"), "strength");
  assertEquals(modalityWorkoutType("full-body"), "strength");
  assertEquals(modalityWorkoutType("conditioning"), "conditioning");
  assertEquals(modalityWorkoutType("engine"), "conditioning");
  assertEquals(modalityWorkoutType("running"), "conditioning");
  assertEquals(modalityWorkoutType("mobility"), "mobility");
  assertEquals(modalityWorkoutType("rehab"), "rehab-prehab");
});

Deno.test("deriveSeedCardType - slot 'upper' → strength, model's type IGNORED", () => {
  assertEquals(deriveSeedCardType(["upper", "lower", "conditioning"], "strength"), "strength");
  // The live-fire bug: conditioning content labelled by the model — the slot wins.
  assertEquals(deriveSeedCardType(["upper", "lower", "conditioning"], "conditioning"), "strength");
  assertEquals(deriveSeedCardType(["upper"], "mobility"), "strength");
});

Deno.test("deriveSeedCardType - slot 'conditioning' → conditioning regardless of model type", () => {
  assertEquals(deriveSeedCardType(["conditioning", "upper"], "strength"), "conditioning");
  assertEquals(deriveSeedCardType(["conditioning"], null), "conditioning");
});

Deno.test("deriveSeedCardType - compound 'upper + conditioning' keeps model type when it matches a slot modality", () => {
  assertEquals(deriveSeedCardType(["upper + conditioning", "lower"], "conditioning"), "conditioning");
  assertEquals(deriveSeedCardType(["upper + conditioning", "lower"], "strength"), "strength");
  assertEquals(deriveSeedCardType(["upper + conditioning"], "Conditioning"), "conditioning"); // case-insensitive
});

Deno.test("deriveSeedCardType - compound slot + non-matching model type → first modality", () => {
  assertEquals(deriveSeedCardType(["upper + conditioning"], "mobility"), "strength");
  assertEquals(deriveSeedCardType(["conditioning + upper"], "mobility"), "conditioning");
  assertEquals(deriveSeedCardType(["upper + conditioning"], null), "strength");
});

Deno.test("deriveSeedCardType - mobility/rehab slots and degenerate input", () => {
  assertEquals(deriveSeedCardType(["mobility"], "strength"), "mobility");
  assertEquals(deriveSeedCardType(["rehab"], "strength"), "rehab-prehab");
  assertEquals(deriveSeedCardType([], "conditioning"), "strength");   // empty split → honest default
  assertEquals(deriveSeedCardType(null, "conditioning"), "strength"); // garbage split → honest default
});
