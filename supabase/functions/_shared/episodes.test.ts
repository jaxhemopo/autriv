// Unit tests for `_shared/episodes.ts` — pure helpers for the agent_episodes
// lazy-write path (design doc §5, Titan ticket T5).
//
// Run with NO permissions flags:
//   deno test --no-config supabase/functions/_shared/episodes.test.ts
//
// Coverage scope (this cycle):
//   - classifyCardType: every bucket + unknown + null + case folding
//   - emptyTypeCounts: shape-stable zero init
//   - computeWeekStats: all three statuses, type buckets, period filtering,
//     non-array input, garbage rows
//   - computeMonthStats: sums, garbage rows, non-array input
//   - clampSummary / clampOutlook: length ceilings, null/empty/garbage
//   - summarizeReadinessForPrompt: ordering, missing scales, garbage
//   - buildWeekPromptInput: shape-stable lines, card cap
//   - buildMonthPromptInput: week-summary-only, sorted, cap
//   - shouldFireWeekEpisode: 5 reasons (no_cards, no_bounds, no_cards_in_prev_period,
//     same_week, new_week)
//   - shouldFireMonthEpisode: 5 reasons (no_week_rows, no_bounds,
//     no_week_rows_in_prev_month, same_month, new_month)
//   - buildWeekSummaryPrompt / buildMonthSummaryPrompt: shape + ceilings
//   - parseWeekSummary / parseMonthSummary: success, garbage, missing fields
//   - isEpisodesTableMissing: SQLSTATE 42P01, PGRST204, message phrasing
//
// Non-pure write paths (upsertWeekEpisode / upsertMonthEpisode /
// callEpisodeModel) are integration-tested in a future cycle once coach-chat
// wiring lands. The pure helpers above are the unit-testable surface that
// the write paths compose.

import {
  assert,
  assertEquals,
  assertNotEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  buildMonthPromptInput,
  buildMonthSummaryPrompt,
  buildWeekPromptInput,
  buildWeekSummaryPrompt,
  classifyCardType,
  clampOutlook,
  clampSummary,
  computeMonthStats,
  computeWeekStats,
  emptyTypeCounts,
  EPISODE_MONTH_SUMMARY_MAX,
  EPISODE_OUTLOOK_MAX,
  EPISODE_WEEK_SUMMARY_MAX,
  isEpisodesTableMissing,
  parseMonthSummary,
  parseWeekSummary,
  shouldFireMonthEpisode,
  shouldFireWeekEpisode,
  summarizeReadinessForPrompt,
} from "./episodes.ts";

// =============================================================================
// classifyCardType (8 tests)
// =============================================================================

Deno.test("episodes.classifyCardType - strength", () => {
  assertEquals(classifyCardType("strength"), "strength");
  assertEquals(classifyCardType("Strength"), "strength");
  assertEquals(classifyCardType("STRENGTH"), "strength");
  assertEquals(classifyCardType("  strength  "), "strength");
});

Deno.test("episodes.classifyCardType - conditioning", () => {
  assertEquals(classifyCardType("conditioning"), "conditioning");
  assertEquals(classifyCardType("Conditioning"), "conditioning");
});

Deno.test("episodes.classifyCardType - mobility", () => {
  assertEquals(classifyCardType("mobility"), "mobility");
});

Deno.test("episodes.classifyCardType - rehab-prehab (both spellings)", () => {
  assertEquals(classifyCardType("rehab-prehab"), "rehab-prehab");
  assertEquals(classifyCardType("rehab_prehab"), "rehab-prehab");
  assertEquals(classifyCardType("Rehab-Prehab"), "rehab-prehab");
});

Deno.test("episodes.classifyCardType - unknown / null / non-string → other", () => {
  assertEquals(classifyCardType("cardio"), "other");
  assertEquals(classifyCardType(""), "other");
  assertEquals(classifyCardType(null), "other");
  assertEquals(classifyCardType(undefined), "other");
  assertEquals(classifyCardType(42), "other");
  assertEquals(classifyCardType({}), "other");
  assertEquals(classifyCardType([]), "other");
});

Deno.test("episodes.emptyTypeCounts - shape-stable zero init", () => {
  const counts = emptyTypeCounts();
  assertEquals(counts.strength, 0);
  assertEquals(counts.conditioning, 0);
  assertEquals(counts.mobility, 0);
  assertEquals(counts["rehab-prehab"], 0);
  assertEquals(counts.other, 0);
});

// =============================================================================
// computeWeekStats (8 tests)
// =============================================================================

Deno.test("episodes.computeWeekStats - non-array input → zero stats", () => {
  const s = computeWeekStats(null, "2026-06-29", "2026-07-05");
  assertEquals(s.sessions_done, 0);
  assertEquals(s.sessions_planned, 0);
  assertEquals(s.types.strength, 0);
  assertEquals(s.types.conditioning, 0);
});

Deno.test("episodes.computeWeekStats - counts done + planned by status", () => {
  const cards = [
    { card_date: "2026-06-29", status: "done", workout_type: "strength" },
    { card_date: "2026-06-30", status: "done", workout_type: "strength" },
    { card_date: "2026-07-01", status: "planned", workout_type: "conditioning" },
    { card_date: "2026-07-02", status: "skipped", workout_type: "mobility" },
  ];
  const s = computeWeekStats(cards, "2026-06-29", "2026-07-05");
  assertEquals(s.sessions_done, 2);
  assertEquals(s.sessions_planned, 1);
  // Skipped does NOT count as planned.
  assertEquals(s.types.strength, 2);
  assertEquals(s.types.conditioning, 0);
});

Deno.test("episodes.computeWeekStats - period filter: cards outside [start, end] are skipped", () => {
  const cards = [
    { card_date: "2026-06-28", status: "done", workout_type: "strength" }, // before
    { card_date: "2026-07-06", status: "done", workout_type: "strength" }, // after
    { card_date: "2026-06-30", status: "done", workout_type: "strength" }, // in
  ];
  const s = computeWeekStats(cards, "2026-06-29", "2026-07-05");
  assertEquals(s.sessions_done, 1);
  assertEquals(s.types.strength, 1);
});

Deno.test("episodes.computeWeekStats - period boundaries are inclusive", () => {
  const cards = [
    { card_date: "2026-06-29", status: "done", workout_type: "strength" }, // start
    { card_date: "2026-07-05", status: "done", workout_type: "mobility" },  // end
  ];
  const s = computeWeekStats(cards, "2026-06-29", "2026-07-05");
  assertEquals(s.sessions_done, 2);
  assertEquals(s.types.strength, 1);
  assertEquals(s.types.mobility, 1);
});

Deno.test("episodes.computeWeekStats - garbage rows (null/non-object) are skipped", () => {
  const cards: unknown[] = [
    null,
    undefined,
    "not an object",
    42,
    { card_date: "2026-06-30", status: "done", workout_type: "strength" },
  ];
  const s = computeWeekStats(cards, "2026-06-29", "2026-07-05");
  assertEquals(s.sessions_done, 1);
});

Deno.test("episodes.computeWeekStats - cards with no card_date are skipped", () => {
  const cards = [
    { status: "done", workout_type: "strength" },
    { card_date: null, status: "done", workout_type: "strength" },
    { card_date: "2026-06-30", status: "done", workout_type: "strength" },
  ];
  const s = computeWeekStats(cards, "2026-06-29", "2026-07-05");
  assertEquals(s.sessions_done, 1);
});

Deno.test("episodes.computeWeekStats - type buckets accumulate independently", () => {
  const cards = [
    { card_date: "2026-06-29", status: "done", workout_type: "strength" },
    { card_date: "2026-06-30", status: "done", workout_type: "strength" },
    { card_date: "2026-07-01", status: "done", workout_type: "conditioning" },
    { card_date: "2026-07-02", status: "done", workout_type: "mobility" },
    { card_date: "2026-07-03", status: "done", workout_type: "rehab-prehab" },
    { card_date: "2026-07-04", status: "done", workout_type: "cardio" }, // → other
  ];
  const s = computeWeekStats(cards, "2026-06-29", "2026-07-05");
  assertEquals(s.types.strength, 2);
  assertEquals(s.types.conditioning, 1);
  assertEquals(s.types.mobility, 1);
  assertEquals(s.types["rehab-prehab"], 1);
  assertEquals(s.types.other, 1);
});

Deno.test("episodes.computeWeekStats - cards with no status are ignored (not counted as planned)", () => {
  const cards = [
    { card_date: "2026-06-30" },
    { card_date: "2026-07-01", status: null, workout_type: "strength" },
  ];
  const s = computeWeekStats(cards, "2026-06-29", "2026-07-05");
  assertEquals(s.sessions_done, 0);
  assertEquals(s.sessions_planned, 0);
});

// =============================================================================
// computeMonthStats (4 tests)
// =============================================================================

Deno.test("episodes.computeMonthStats - non-array → zero stats", () => {
  const s = computeMonthStats(null);
  assertEquals(s.sessions_done, 0);
  assertEquals(s.sessions_planned, 0);
});

Deno.test("episodes.computeMonthStats - sums sessions_done + planned across week rows", () => {
  const weekRows = [
    { stats: { sessions_done: 3, sessions_planned: 1, types: { strength: 3, conditioning: 0, mobility: 0, "rehab-prehab": 0, other: 0 } } },
    { stats: { sessions_done: 4, sessions_planned: 0, types: { strength: 2, conditioning: 1, mobility: 1, "rehab-prehab": 0, other: 0 } } },
    { stats: { sessions_done: 2, sessions_planned: 1, types: { strength: 1, conditioning: 0, mobility: 0, "rehab-prehab": 1, other: 0 } } },
  ];
  const s = computeMonthStats(weekRows);
  assertEquals(s.sessions_done, 9);
  assertEquals(s.sessions_planned, 2);
  assertEquals(s.types.strength, 6);
  assertEquals(s.types.conditioning, 1);
  assertEquals(s.types.mobility, 1);
  assertEquals(s.types["rehab-prehab"], 1);
});

Deno.test("episodes.computeMonthStats - garbage week rows are skipped (one bad row doesn't poison the rollup)", () => {
  const weekRows: unknown[] = [
    null,
    { stats: null },
    { stats: { sessions_done: "garbage" } },
    { stats: { sessions_done: 2, sessions_planned: 0, types: { strength: 2, conditioning: 0, mobility: 0, "rehab-prehab": 0, other: 0 } } },
  ];
  const s = computeMonthStats(weekRows);
  assertEquals(s.sessions_done, 2);
});

Deno.test("episodes.computeMonthStats - missing type keys don't break the sum", () => {
  // A week row from a future migration might have a partial types object.
  // The sum should still work for the keys present.
  const weekRows = [
    { stats: { sessions_done: 1, sessions_planned: 0, types: { strength: 1 } } }, // missing 4 keys
  ];
  const s = computeMonthStats(weekRows);
  assertEquals(s.sessions_done, 1);
  assertEquals(s.types.strength, 1);
  // Missing keys stay at 0.
  assertEquals(s.types.conditioning, 0);
});

// =============================================================================
// clampSummary / clampOutlook (6 tests)
// =============================================================================

Deno.test("episodes.clampSummary - string within budget passes through unchanged", () => {
  const s = "a short summary";
  assertEquals(clampSummary(s, 600), s);
});

Deno.test("episodes.clampSummary - string over budget is sliced at the ceiling", () => {
  const long = "x".repeat(1000);
  const out = clampSummary(long, 600);
  assertEquals(out.length, 600);
});

Deno.test("episodes.clampSummary - non-string input → empty string (writer treats this as a failed prompt)", () => {
  assertEquals(clampSummary(null, 600), "");
  assertEquals(clampSummary(undefined, 600), "");
  assertEquals(clampSummary(42, 600), "");
  assertEquals(clampSummary({ summary: "text" }, 600), "");
});

Deno.test("episodes.clampSummary - invalid maxChars → empty string (defensive)", () => {
  assertEquals(clampSummary("text", 0), "");
  assertEquals(clampSummary("text", -5), "");
  assertEquals(clampSummary("text", NaN), "");
});

Deno.test("episodes.clampOutlook - string under 300 → trim + return", () => {
  assertEquals(clampOutlook("  push intensity  "), "push intensity");
  assertEquals(clampOutlook("a".repeat(300)), "a".repeat(300));
});

Deno.test("episodes.clampOutlook - over 300 / null / empty → null or clamped", () => {
  assertEquals(clampOutlook(null), null);
  assertEquals(clampOutlook(undefined), null);
  assertEquals(clampOutlook(""), null);
  assertEquals(clampOutlook("   "), null);
  assertEquals(clampOutlook("a".repeat(500)), "a".repeat(300));
  assertEquals(clampOutlook(42), null);
});

// =============================================================================
// summarizeReadinessForPrompt (4 tests)
// =============================================================================

Deno.test("episodes.summarizeReadinessForPrompt - empty / non-array → empty string", () => {
  assertEquals(summarizeReadinessForPrompt(null), "");
  assertEquals(summarizeReadinessForPrompt([]), "");
  assertEquals(summarizeReadinessForPrompt("not an array"), "");
});

Deno.test("episodes.summarizeReadinessForPrompt - one row, full scales", () => {
  const rows = [{ check_date: "2026-06-30", soreness: 2, joint_stiffness: 1, sleep_energy: 4 }];
  assertEquals(
    summarizeReadinessForPrompt(rows),
    "2026-06-30: sore 2 stiff 1 energy 4",
  );
});

Deno.test("episodes.summarizeReadinessForPrompt - rows sorted by date asc, missing scales omitted", () => {
  const rows = [
    { check_date: "2026-07-01", soreness: 3, joint_stiffness: 2, sleep_energy: 3 },
    { check_date: "2026-06-29", soreness: 1, joint_stiffness: 1, sleep_energy: 5 },
    { check_date: "2026-06-30", soreness: 2 }, // missing 2 scales
  ];
  assertEquals(
    summarizeReadinessForPrompt(rows),
    "2026-06-29: sore 1 stiff 1 energy 5; 2026-06-30: sore 2; 2026-07-01: sore 3 stiff 2 energy 3",
  );
});

Deno.test("episodes.summarizeReadinessForPrompt - all-null scales still emit a date anchor", () => {
  const rows = [{ check_date: "2026-06-30" }];
  assertEquals(summarizeReadinessForPrompt(rows), "2026-06-30: logged");
});

// =============================================================================
// buildWeekPromptInput (3 tests)
// =============================================================================

Deno.test("episodes.buildWeekPromptInput - cards-only path, no readiness", () => {
  const cards = [
    { card_date: "2026-06-30", status: "done", workout_type: "strength", title: "Upper A" },
    { card_date: "2026-07-02", status: "done", workout_type: "conditioning", title: "Easy 5k" },
  ];
  const out = buildWeekPromptInput({
    cards,
    readiness: [],
    periodStart: "2026-06-29",
    periodEnd: "2026-07-05",
  });
  // Cards sorted by date asc, lines in order: Period, Cards, Stats.
  assert(out.startsWith("Period: 2026-06-29..2026-07-05"));
  assert(out.includes("Cards (2):"));
  assert(out.includes("- 2026-06-30 strength: done — Upper A"));
  assert(out.includes("- 2026-07-02 conditioning: done — Easy 5k"));
  assert(out.includes("Stats: done=2 planned=0"));
  // No readiness line when empty.
  assert(!out.includes("Readiness:"));
});

Deno.test("episodes.buildWeekPromptInput - readiness line emitted when present", () => {
  const cards = [{ card_date: "2026-06-30", status: "done", workout_type: "strength" }];
  const readiness = [{ check_date: "2026-06-30", soreness: 2, joint_stiffness: 1, sleep_energy: 4 }];
  const out = buildWeekPromptInput({
    cards,
    readiness,
    periodStart: "2026-06-29",
    periodEnd: "2026-07-05",
  });
  assert(out.includes("Readiness: 2026-06-30: sore 2 stiff 1 energy 4"));
});

Deno.test("episodes.buildWeekPromptInput - empty cards branch prints 'Cards (0): none'", () => {
  const out = buildWeekPromptInput({
    cards: [],
    readiness: [],
    periodStart: "2026-06-29",
    periodEnd: "2026-07-05",
  });
  assert(out.includes("Cards (0): none"));
});

// =============================================================================
// buildMonthPromptInput (3 tests)
// =============================================================================

Deno.test("episodes.buildMonthPromptInput - empty week rows → 'none' marker", () => {
  assertEquals(buildMonthPromptInput([]), "Week summaries (0): none");
  assertEquals(buildMonthPromptInput(null), "Week summaries (0): none");
});

Deno.test("episodes.buildMonthPromptInput - week summaries only, sorted, outlook included", () => {
  const weekRows = [
    { period_start: "2026-07-06", period_end: "2026-07-12", summary: "wk 2", outlook: "push" },
    { period_start: "2026-06-29", period_end: "2026-07-05", summary: "wk 1" },
  ];
  const out = buildMonthPromptInput(weekRows);
  assert(out.startsWith("Week summaries (2):"));
  // Sorted asc: wk 1 first, wk 2 second.
  assert(out.indexOf("wk 1") < out.indexOf("wk 2"));
  assert(out.includes("- 2026-06-29..2026-07-05: wk 1"));
  assert(out.includes("- 2026-07-06..2026-07-12: wk 2 [next: push]"));
  // No outlook on the first one.
  assert(!out.includes("2026-06-29..2026-07-05: wk 1 [next:"));
});

Deno.test("episodes.buildMonthPromptInput - stats line is summed", () => {
  const weekRows = [
    {
      period_start: "2026-06-29",
      period_end: "2026-07-05",
      summary: "wk 1",
      stats: { sessions_done: 3, sessions_planned: 1, types: { strength: 3, conditioning: 0, mobility: 0, "rehab-prehab": 0, other: 0 } },
    },
    {
      period_start: "2026-07-06",
      period_end: "2026-07-12",
      summary: "wk 2",
      stats: { sessions_done: 2, sessions_planned: 0, types: { strength: 1, conditioning: 1, mobility: 0, "rehab-prehab": 0, other: 0 } },
    },
  ];
  const out = buildMonthPromptInput(weekRows);
  assert(out.includes("Stats: done=5 planned=1"));
});

// =============================================================================
// shouldFireWeekEpisode (5 tests)
// =============================================================================

Deno.test("episodes.shouldFireWeekEpisode - no cards → false (no_cards)", () => {
  const out = shouldFireWeekEpisode({
    lastEpisodePeriodStart: null,
    today: "2026-07-02",
    anchor: "2026-07-02",
    cardsInPrevPeriod: [],
    prevPeriodStart: "2026-06-25",
    prevPeriodEnd: "2026-07-01",
  });
  assertEquals(out.shouldWrite, false);
  assertEquals(out.reason, "no_cards");
});

Deno.test("episodes.shouldFireWeekEpisode - null prev bounds → false (no_bounds)", () => {
  const out = shouldFireWeekEpisode({
    lastEpisodePeriodStart: null,
    today: "2026-07-02",
    anchor: null,
    cardsInPrevPeriod: [{ card_date: "2026-06-30", status: "done" }],
    prevPeriodStart: null,
    prevPeriodEnd: null,
  });
  assertEquals(out.shouldWrite, false);
  assertEquals(out.reason, "no_bounds");
});

Deno.test("episodes.shouldFireWeekEpisode - cards outside prev period → false (no_cards_in_prev_period)", () => {
  // Cards exist, but they're from the CURRENT period, not the prev one.
  const out = shouldFireWeekEpisode({
    lastEpisodePeriodStart: null,
    today: "2026-07-02",
    anchor: "2026-07-02",
    cardsInPrevPeriod: [
      { card_date: "2026-07-02", status: "done" },
      { card_date: "2026-07-04", status: "done" },
    ],
    prevPeriodStart: "2026-06-25",
    prevPeriodEnd: "2026-07-01",
  });
  assertEquals(out.shouldWrite, false);
  assertEquals(out.reason, "no_cards_in_prev_period");
});

Deno.test("episodes.shouldFireWeekEpisode - same week as last episode → false (same_week)", () => {
  // lastEpisode is in the current week (per anchor math), so we are NOT
  // in a new week. (lastEpisode=2026-07-02, today=2026-07-05, anchor=2026-07-02.)
  const out = shouldFireWeekEpisode({
    lastEpisodePeriodStart: "2026-07-02",
    today: "2026-07-05",
    anchor: "2026-07-02",
    cardsInPrevPeriod: [
      { card_date: "2026-06-30", status: "done" },
    ],
    prevPeriodStart: "2026-06-25",
    prevPeriodEnd: "2026-07-01",
  });
  assertEquals(out.shouldWrite, false);
  assertEquals(out.reason, "same_week");
});

Deno.test("episodes.shouldFireWeekEpisode - new week + cards in prev period → true (new_week)", () => {
  const out = shouldFireWeekEpisode({
    lastEpisodePeriodStart: "2026-06-25", // last week
    today: "2026-07-02", // new week
    anchor: "2026-07-02",
    cardsInPrevPeriod: [
      { card_date: "2026-06-30", status: "done" },
      { card_date: "2026-07-01", status: "done" },
    ],
    prevPeriodStart: "2026-06-25",
    prevPeriodEnd: "2026-07-01",
  });
  assertEquals(out.shouldWrite, true);
  assertEquals(out.reason, "new_week");
});

// =============================================================================
// shouldFireMonthEpisode (5 tests)
// =============================================================================

Deno.test("episodes.shouldFireMonthEpisode - no week rows → false (no_week_rows)", () => {
  const out = shouldFireMonthEpisode({
    lastEpisodePeriodStart: null,
    today: "2026-07-02",
    weekRowsInPrevMonth: [],
    prevMonthStart: "2026-06-01",
    prevMonthEnd: "2026-06-30",
  });
  assertEquals(out.shouldWrite, false);
  assertEquals(out.reason, "no_week_rows");
});

Deno.test("episodes.shouldFireMonthEpisode - null prev bounds → false (no_bounds)", () => {
  const out = shouldFireMonthEpisode({
    lastEpisodePeriodStart: null,
    today: "2026-07-02",
    weekRowsInPrevMonth: [{ period_start: "2026-06-29" }],
    prevMonthStart: null,
    prevMonthEnd: null,
  });
  assertEquals(out.shouldWrite, false);
  assertEquals(out.reason, "no_bounds");
});

Deno.test("episodes.shouldFireMonthEpisode - week rows outside prev month → false (no_week_rows_in_prev_month)", () => {
  const out = shouldFireMonthEpisode({
    lastEpisodePeriodStart: null,
    today: "2026-07-02",
    weekRowsInPrevMonth: [
      { period_start: "2026-05-29" }, // wrong month
      { period_start: "2026-07-01" }, // wrong month (current)
    ],
    prevMonthStart: "2026-06-01",
    prevMonthEnd: "2026-06-30",
  });
  assertEquals(out.shouldWrite, false);
  assertEquals(out.reason, "no_week_rows_in_prev_month");
});

Deno.test("episodes.shouldFireMonthEpisode - same month as last episode → false (same_month)", () => {
  const out = shouldFireMonthEpisode({
    lastEpisodePeriodStart: "2026-07-01", // already wrote a July row
    today: "2026-07-15",
    weekRowsInPrevMonth: [{ period_start: "2026-06-29" }],
    prevMonthStart: "2026-06-01",
    prevMonthEnd: "2026-06-30",
  });
  assertEquals(out.shouldWrite, false);
  assertEquals(out.reason, "same_month");
});

Deno.test("episodes.shouldFireMonthEpisode - new month + week rows in prev month → true (new_month)", () => {
  const out = shouldFireMonthEpisode({
    lastEpisodePeriodStart: "2026-06-01", // June row exists
    today: "2026-07-02", // we're in July now
    weekRowsInPrevMonth: [
      { period_start: "2026-06-29", summary: "wk" },
    ],
    prevMonthStart: "2026-06-01",
    prevMonthEnd: "2026-06-30",
  });
  assertEquals(out.shouldWrite, true);
  assertEquals(out.reason, "new_month");
});

// =============================================================================
// Prompt builders (2 tests)
// =============================================================================

Deno.test("episodes.buildWeekSummaryPrompt - includes both ceilings in the prompt", () => {
  const p = buildWeekSummaryPrompt("INPUT");
  assert(p.system.length > 0);
  assert(p.user.includes("INPUT"));
  assert(p.user.includes(String(EPISODE_WEEK_SUMMARY_MAX)));
  assert(p.user.includes(String(EPISODE_OUTLOOK_MAX)));
  assert(p.system.includes(String(EPISODE_WEEK_SUMMARY_MAX)));
  assert(p.system.includes(String(EPISODE_OUTLOOK_MAX)));
});

Deno.test("episodes.buildMonthSummaryPrompt - includes the month ceiling, no outlook directive", () => {
  const p = buildMonthSummaryPrompt("INPUT");
  assert(p.system.length > 0);
  assert(p.user.includes("INPUT"));
  assert(p.user.includes(String(EPISODE_MONTH_SUMMARY_MAX)));
  assert(p.system.includes(String(EPISODE_MONTH_SUMMARY_MAX)));
  // The system prompt must instruct the model to NOT include outlook.
  assert(p.system.toLowerCase().includes("no outlook"));
});

// =============================================================================
// Response parsers (6 tests)
// =============================================================================

Deno.test("episodes.parseWeekSummary - success path clamps to design ceilings", () => {
  const text = JSON.stringify({
    summary: " 3 of 4 sessions done, strength trending up.  ",
    outlook: " push intensity next week  ",
  });
  const out = parseWeekSummary(text);
  assert(out !== null);
  assertEquals(out.summary, "3 of 4 sessions done, strength trending up.");
  assertEquals(out.outlook, "push intensity next week");
});

Deno.test("episodes.parseWeekSummary - over-ceiling summary is clamped", () => {
  const text = JSON.stringify({ summary: "x".repeat(2000), outlook: null });
  const out = parseWeekSummary(text);
  assert(out !== null);
  assertEquals(out.summary.length, EPISODE_WEEK_SUMMARY_MAX);
  assertEquals(out.outlook, null);
});

Deno.test("episodes.parseWeekSummary - null / empty / non-JSON / missing summary → null", () => {
  assertEquals(parseWeekSummary(null), null);
  assertEquals(parseWeekSummary(""), null);
  assertEquals(parseWeekSummary("not json"), null);
  assertEquals(parseWeekSummary('{"outlook":"x"}'), null);
  assertEquals(parseWeekSummary('{"summary":""}'), null);
  assertEquals(parseWeekSummary('{"summary":42}'), null);
});

Deno.test("episodes.parseMonthSummary - success path clamps to 400", () => {
  const text = JSON.stringify({ summary: " June: 14/17 sessions, strength up. " });
  const out = parseMonthSummary(text);
  assert(out !== null);
  assertEquals(out.summary, "June: 14/17 sessions, strength up.");
});

Deno.test("episodes.parseMonthSummary - over-ceiling summary is clamped", () => {
  const text = JSON.stringify({ summary: "x".repeat(1000) });
  const out = parseMonthSummary(text);
  assert(out !== null);
  assertEquals(out.summary.length, EPISODE_MONTH_SUMMARY_MAX);
});

Deno.test("episodes.parseMonthSummary - null / empty / non-JSON / missing summary → null", () => {
  assertEquals(parseMonthSummary(null), null);
  assertEquals(parseMonthSummary(""), null);
  assertEquals(parseMonthSummary("not json"), null);
  assertEquals(parseMonthSummary("{}"), null);
  assertEquals(parseMonthSummary('{"summary":""}'), null);
  assertEquals(parseMonthSummary('{"summary":42}'), null);
});

// =============================================================================
// isEpisodesTableMissing (4 tests)
// =============================================================================

Deno.test("episodes.isEpisodesTableMissing - SQLSTATE 42P01 (Postgres undefined_table)", () => {
  assertEquals(isEpisodesTableMissing({ code: "42P01", message: "relation does not exist" }), true);
  assertEquals(isEpisodesTableMissing({ code: "42P01", message: "undefined_table" }), true);
});

Deno.test("episodes.isEpisodesTableMissing - PostgREST PGRST204 (schema-cache miss)", () => {
  assertEquals(isEpisodesTableMissing({ code: "PGRST204", message: "Could not find a relationship" }), true);
});

Deno.test("episodes.isEpisodesTableMissing - 'does not exist' message phrasing", () => {
  assertEquals(isEpisodesTableMissing({ message: "relation \"public.agent_episodes\" does not exist" }), true);
  assertEquals(isEpisodesTableMissing({ message: "table \"foo\" does not exist" }), true);
  assertEquals(isEpisodesTableMissing({ message: "column \"x\" does not exist" }), true);
});

Deno.test("episodes.isEpisodesTableMissing - real errors are NOT misclassified", () => {
  // RLS denial / JWT expiry / network errors all look very different.
  assertEquals(isEpisodesTableMissing({ code: "42501", message: "permission denied" }), false);
  assertEquals(isEpisodesTableMissing({ code: "PGRST301", message: "JWT expired" }), false);
  assertEquals(isEpisodesTableMissing({ message: "Connection refused" }), false);
  assertEquals(isEpisodesTableMissing(null), false);
  assertEquals(isEpisodesTableMissing(undefined), false);
  assertEquals(isEpisodesTableMissing("error string"), false);
});

// =============================================================================
// Schema sanity (1 test) — keep the public surface visible
// =============================================================================

Deno.test("episodes schema: T5 pure module exports the documented public surface", () => {
  // Constants
  assertEquals(typeof EPISODE_WEEK_SUMMARY_MAX, "number");
  assertEquals(typeof EPISODE_MONTH_SUMMARY_MAX, "number");
  assertEquals(typeof EPISODE_OUTLOOK_MAX, "number");
  // Pure helpers
  assertEquals(typeof classifyCardType, "function");
  assertEquals(typeof emptyTypeCounts, "function");
  assertEquals(typeof computeWeekStats, "function");
  assertEquals(typeof computeMonthStats, "function");
  assertEquals(typeof clampSummary, "function");
  assertEquals(typeof clampOutlook, "function");
  assertEquals(typeof summarizeReadinessForPrompt, "function");
  assertEquals(typeof buildWeekPromptInput, "function");
  assertEquals(typeof buildMonthPromptInput, "function");
  assertEquals(typeof shouldFireWeekEpisode, "function");
  assertEquals(typeof shouldFireMonthEpisode, "function");
  assertEquals(typeof buildWeekSummaryPrompt, "function");
  assertEquals(typeof buildMonthSummaryPrompt, "function");
  assertEquals(typeof parseWeekSummary, "function");
  assertEquals(typeof parseMonthSummary, "function");
  // Non-pure table-missing detector (the rest of the non-pure surface
  // — upsertWeekEpisode / upsertMonthEpisode / callEpisodeModel — is
  // tested in a future cycle once coach-chat wiring lands).
  assertEquals(typeof isEpisodesTableMissing, "function");
  // And the constants match the design §5 ceilings.
  assertEquals(EPISODE_WEEK_SUMMARY_MAX, 600);
  assertEquals(EPISODE_MONTH_SUMMARY_MAX, 400);
  assertEquals(EPISODE_OUTLOOK_MAX, 300);
});

// =============================================================================
// Cross-helper integration (1 test) — the realistic T5 week-write path
// =============================================================================

Deno.test("episodes integration: realistic week-write pipeline composes correctly", () => {
  // Scenario: 4 days into a new training block, the user is starting a
  // new program-anchored week. Last week's episode row exists from the
  // previous period_start. We have 3 done cards in the prev period.
  const today = "2026-07-09"; // Thu, anchor day
  const anchor = "2026-07-09";
  const prevStart = "2026-07-02";
  const prevEnd = "2026-07-08";

  const cards = [
    { card_date: "2026-07-02", status: "done", workout_type: "strength", title: "Lower A" },
    { card_date: "2026-07-04", status: "done", workout_type: "strength", title: "Upper A" },
    { card_date: "2026-07-06", status: "done", workout_type: "conditioning", title: "Intervals" },
  ];
  const readiness = [
    { check_date: "2026-07-02", soreness: 2, joint_stiffness: 1, sleep_energy: 4 },
    { check_date: "2026-07-05", soreness: 3, joint_stiffness: 2, sleep_energy: 3 },
  ];

  // 1. Gate: new_week + 3 cards in prev period.
  const gate = shouldFireWeekEpisode({
    lastEpisodePeriodStart: "2026-07-02", // last week's row
    today,
    anchor,
    cardsInPrevPeriod: cards,
    prevPeriodStart: prevStart,
    prevPeriodEnd: prevEnd,
  });
  // lastEpisode=2026-07-02, weekStart(today)=2026-07-09, 07-02 < 07-09 → new week.
  // Cards 07-02, 07-04, 07-06 are all in [07-02, 07-08] ✓.
  assertEquals(gate.shouldWrite, true);
  assertEquals(gate.reason, "new_week");

  // 2. Stats rollup.
  const stats = computeWeekStats(cards, prevStart, prevEnd);
  assertEquals(stats.sessions_done, 3);
  assertEquals(stats.types.strength, 2);
  assertEquals(stats.types.conditioning, 1);

  // 3. Prompt input is shape-stable + includes everything.
  const input = buildWeekPromptInput({
    cards,
    readiness,
    periodStart: prevStart,
    periodEnd: prevEnd,
  });
  assert(input.includes("Period: 2026-07-02..2026-07-08"));
  assert(input.includes("Cards (3):"));
  assert(input.includes("Readiness: 2026-07-02: sore 2 stiff 1 energy 4; 2026-07-05: sore 3 stiff 2 energy 3"));
  assert(input.includes("Stats: done=3 planned=0"));

  // 4. Prompt builder: model sees the input + ceilings.
  const prompt = buildWeekSummaryPrompt(input);
  assert(prompt.user.includes(input));
  assert(prompt.user.includes(String(EPISODE_WEEK_SUMMARY_MAX)));

  // 5. Simulated model response → parse → upsert row.
  const simulatedResponse = JSON.stringify({
    summary: " 3 of 3 sessions done, strength up across the board.  ",
    outlook: " Hold the line — same intensities next week.  ",
  });
  const parsed = parseWeekSummary(simulatedResponse);
  assert(parsed !== null);
  assertEquals(parsed.summary, "3 of 3 sessions done, strength up across the board.");
  assertEquals(parsed.outlook, "Hold the line — same intensities next week.");

  // 6. The upsert row mirrors the agent_episodes DDL shape.
  const row = {
    user_id: "user-1",
    period_type: "week" as const,
    period_start: prevStart,
    period_end: prevEnd,
    summary: parsed.summary,
    outlook: parsed.outlook,
    stats,
  };
  assertEquals(row.summary.length, parsed.summary.length);
  assertNotEquals(row.outlook, null);
  assertEquals(row.stats.sessions_done, 3);
});
