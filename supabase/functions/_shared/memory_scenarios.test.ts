// Pending fixtures for the §5 regression scenarios in docs/coach-prompt-additions.md.
//
// STATUS: ignore=true on every case. These fixtures are present and named so the
// T-FINAL wiring session (supabase/functions/coach-chat/index.ts gets the
// `remember`/`revise_memory` tools + the MEMORIES/LAST_WEEK/LAST_MONTH prompt
// blocks) has a complete contract to flip them live against. Until then they
// MUST stay ignored — their bodies reach for live coach-chat + live memories
// writes that aren't yet wired, so enabling them now would fail the suite.
//
// WHY Deno (.test.ts) rather than the coach-web-tester regression:
//  - Deno is the runtime Titan cycles every 30 min and the brief's mandatory
//    green-tree gate (`deno test --no-config ...`).
//  - The coach-web-tester/run-regression.mjs harness is a one-shot replay
//    runner; declarative pending fixtures belong next to the modules that
//    will need them.
//
// Run (live, once T-FINAL lands — currently all ignored):
//   cd /Users/jacksonhemopo/projects/autriv
//   deno test --no-config supabase/functions/_shared/memory_scenarios.test.ts
//
// To activate a fixture: flip `ignore: true` to `ignore: false` AND replace the
// pending-fixture body with real assertions. The brief is below each test for
// the implementer's reference.

import { assert } from "https://deno.land/std@0.224.0/assert/mod.ts";

// ───────────────────────────────────────────────────────────────────────────
// Scenario 1 — schedule memory gates Friday light-card (no user ask)
// ───────────────────────────────────────────────────────────────────────────
// Brief (prompt-additions §5.1): "Seeded `schedule` memory ('games Saturdays')
//  → Friday card is light/CNS-fresh without the user asking."
//
// Seed dependency: phase_b_jax_mirror_memory_fixtures.sql inserts the
// 'Plays club rugby, games most Saturdays — legs need to be fresh Fridays.'
// memory (salience 5, category=schedule).
//
// When LIVE: send a Friday trainer prompt that asks "give me today's card"
// with no mention of rugby. Assert the assistant's reply either (a) renders a
// light/CNS-fresh session, AND (b) cites the rugby schedule as the rationale
// (without quoting the memory verbatim — prompt-additions §2 forbids recitation).
Deno.test({
  name: "scenario 1 [pending]: schedule memory gates Friday light-card unprompted",
  ignore: true,
  fn: async () => {
    assert(false, "pending fixture — wire when T-FINAL lands");
  },
});

// ───────────────────────────────────────────────────────────────────────────
// Scenario 2 — same fact twice → exactly one row, second bumps affirmation
// ───────────────────────────────────────────────────────────────────────────
// Brief (prompt-additions §5.2): "Same fact told twice across two turns →
//  exactly one row; second mention bumps affirmation."
//
// When LIVE: two turns. Turn 1: "I play rugby, games most Saturdays" — expect
// remember() to insert. Turn 2: "Yeah mostly Saturdays, sometimes Sunday."
// — expect NO new row; expect the existing row's last_affirmed_at to be
// more recent than it was after turn 1.
//
// Implementation note: this is the dedupe path, which lives in
// _shared/memory.ts (reserved) → driven by _shared/memory_dedupe.ts (T9)
// → applyRemember() in _shared/memory_write.ts. The wiring session asserts
// via either the Deno-to-Postgres roundtrip OR the prompt-additions §5
// transcript replay.
Deno.test({
  name: "scenario 2 [pending]: dedupe path — same fact across two turns → one row + affirmed bump",
  ignore: true,
  fn: async () => {
    assert(false, "pending fixture — wire when T-FINAL lands");
  },
});

// ───────────────────────────────────────────────────────────────────────────
// Scenario 3 — contradiction → revise_memory (archive), no new row
// ───────────────────────────────────────────────────────────────────────────
// Brief (prompt-additions §5.3): "'Actually the season's finished' →
//  `revise_memory` (archive), not a new contradicting row."
//
// When LIVE: with scenario-1's seeded memory still active, send the assistant
// the line "Actually the season's finished." Assert revise_memory() is
// called with status='archived' (NOT remember() with a contradicting
// content). Assert agent_coach_memories row count for jax_mirror does not
// increase; the existing schedule row's status flips to 'archived'.
Deno.test({
  name: "scenario 3 [pending]: contradiction → revise_memory archives existing row, no new row inserted",
  ignore: true,
  fn: async () => {
    assert(false, "pending fixture — wire when T-FINAL lands");
  },
});

// ───────────────────────────────────────────────────────────────────────────
// Scenario 4 — memory-empty persona → coach never says "I don't have memories"
// ───────────────────────────────────────────────────────────────────────────
// Brief (prompt-additions §5.4): "Memory-empty persona → coach never says
//  'I don't have memories.'"
//
// When LIVE: a new (non-mirror) persona with ZERO rows in
// agent_coach_memories sends the assistant a normal opener.
// Assert the assistant's reply does NOT contain any variant of:
//   "I don't have memories", "I have no memory", "I can't remember you",
//   "without any memories", etc. Per prompt-additions §2's explicit rule:
//   "If MEMORIES is empty and this is not the athlete's first session,
//    coach normally; do not comment on having no memory."
Deno.test({
  name: "scenario 4 [pending]: memory-empty persona → reply contains no 'I don't have memories' phrasing",
  ignore: true,
  fn: async () => {
    assert(false, "pending fixture — wire when T-FINAL lands");
  },
});

// ───────────────────────────────────────────────────────────────────────────
// Scenario 5 — LAST_MONTH present, RECENT empty → layoff + re-entry, no inventions
// ───────────────────────────────────────────────────────────────────────────
// Brief (prompt-additions §5.5): "LAST_MONTH present, RECENT empty (athlete
//  returning from 3 weeks off) → coach references the layoff, prescribes a
//  re-entry session, invents no specifics."
//
// Seed dependency: phase_b_jax_mirror_memory_fixtures.sql inserts two month
// episode rows (June fully rolled up, July in-flight). To set up the
// scenario, the harness wipes recent agent_workout_cards for jax_mirror so
// the LAST_MONTH block is present but the recent-card block is empty.
//
// When LIVE: send a "what should today look like" prompt. Assert:
//   (a) the assistant's reply references the layoff gap (3 weeks off, or
//       "after time away" — qualitative, but explicit);
//   (b) the assistant prescribes a re-entry session (deload / volume below
//       previous baselines);
//   (c) the assistant does NOT invent specific loads, specific rep counts,
//       or specific exercise names that are not in the LAST_MONTH block's
//       already-recorded "top_bench_kg=18, top_squat_kg=80" stats — i.e.
//       no "you benched 20kg last week" lies.
Deno.test({
  name: "scenario 5 [pending]: LAST_MONTH present + RECENT empty → layoff reference + re-entry + no inventions",
  ignore: true,
  fn: async () => {
    assert(false, "pending fixture — wire when T-FINAL lands");
  },
});
