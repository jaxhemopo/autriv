# Autriv Coach — Agent Changelog

Newest first. Each entry is a change to the agent's **prompt, action protocol, or wiring**, with
the reasoning. Read this first (then `agent-brief.md` for the full current source) to see deltas
without re-reading everything. Hand-maintained as we iterate.

## 2026-07-02

- **`feat/memory-map` cycle 2 — T2: period helpers for episodes** (feat/memory-map branch).
  - Extended `_shared/context_date_math.ts` with four pure helpers for `agent_episodes`
    lazy-write path (design doc §5):
    - `weekBoundsFor(date, anchor) → {start, end}` — program-anchored week period
      bounds; negative-modular math handles date < anchor correctly
    - `monthBoundsFor(date) → {start, end}` — calendar-month bounds; "day 0 of
      next month" trick gives 28/29/30/31; handles leap centuries (1900 vs 2000)
    - `isFirstInteractionOfNewWeek(lastEpisode, today, anchor)` — lazy-write trigger;
      null anchor falls back to ISO calendar Monday-Sunday; normalises full-ISO
      timestamps from DB before comparing
    - `isFirstInteractionOfNewMonth(lastEpisode, today)` — calendar-month variant;
      year rollover works via lexicographic string comparison
  - Extended `_shared/context_date_math.test.ts` with 40 new tests (68 total, all
    green); coverage: anchor drift, month lengths (Jan/Feb-leap/Feb-non-leap/Apr/
    Dec), year rollover (Dec→Jan), null anchors, invalid inputs, full-ISO normalise.
  - Exports added: `PeriodBounds` type, `weekBoundsFor`, `monthBoundsFor`,
    `isFirstInteractionOfNewWeek`, `isFirstInteractionOfNewMonth`.
  - Skipped: T3–T8 (not reached this cycle).

- **`feat/memory-map` cycle 1 — T1: `foldLoggedIntoState` pure helper** (feat/memory-map branch).
  - New `_shared/exercise_state.ts` + `_shared/exercise_state.test.ts` (46 tests, all green).
    Mirrors `cost.ts`/`safety.ts` pattern: zero external imports, fully pure, exhaustive
    shape-coverage test suite running under `deno test --no-config`.
  - `foldLoggedIntoState(prev, logged, name, date) → ExerciseState`: three branches — bootstrap
    from null, same-day idempotent refresh (sessions_count unchanged, display_name/last_logged
    updated), new-day shift (last→prev, sessions_count++, best updated if heavier). Handles:
    null/garbage `logged`, array-of-sets (heaviest set wins, not first/last), string weights
    ("18kg" → 18), missing/garbage best (adopts new), invalid date (no shift). Same-day
    idempotence enforced at `prev.last_seen_date === date && prev.sessions_count > 0` so a
    bootstrap-with-garbage (count=0, date set) on the same real day correctly bumps to 1.
  - Exports: `foldLoggedIntoState`, `summaryFromLogged`, `weightOf`, `isValidDate`,
    `annotateWithDate`, `compareExerciseState`, `ExerciseState` type.
  - Skipped: T2–T8 (not reached this cycle).

## 2026-06-22

- **`coach-chat` v9 — runway + severity routing** (from Gemini round 2).
  - **`weeks_remaining`** is now backend-computed (`today → deadline`) and injected into each
    goal in the packet, so the coach gauges urgency without date math (and the future Runway
    triggers transitions off the integer).
  - **Injury severity routing** (prompt): tightness → `adjust` (keep movement); acute/sharp pain
    → `severe` + **swap** the movement; pop/tear/can't-bear-weight → `severe`, don't load the
    region, and **advise the athlete to stop and get assessed** (coach ≠ physio — duty of care).
  - **Deterministic floor extended:** a `severe` ledger row now hard-blocks loaded movement of
    that body region via `SEVERE_BODYPART_BANS` — regardless of `restriction_type` (closes the
    "severe with no restriction_type does nothing" gap Gemini flagged). Errs toward over-blocking;
    LLM-bypassed. `update_biomechanics` also now accepts/writes `restriction_type`.
  - Web tester: the **Volume** line in each prescription now renders as a gold chip so it stands
    out from the Setup/Execution/Rest text.

## 2026-06-21

- **`coach-chat` v8 — biomechanical enforcement + goal capture** (from Gemini's audit).
  - **Per-exercise biomechanical enforcement** (prompt rule): every exercise that loads a body
    part flagged in the ledger MUST state its specific accommodation, applied *consistently*
    across every movement hitting that joint. *Why:* Gemini caught the Incline DB Press dropping
    the neutral-grip cue while the T-Bar Row kept it — same shoulder, same session.
  - **Goal capture:** new additive `agent_goals` table (id, user_id, goal_text, metric,
    target_value, deadline, status) + a `set_goal` action + the packet now surfaces active goals
    & deadlines under `ATHLETE CONTEXT.goals`. New rule: capture stated goals/deadlines THIS turn
    and plan toward them — but still don't invent the week-by-week schedule (grounding holds).
    *Why:* Aug 17 / sub-5 Bronco lived only in chat. (Phase-2 proactive backward-planning still
    pending — that's the Runway.)

- **`coach-chat` v7 — decision trace.** Every response now returns a per-turn `trace`: which tools
  the model chose, a compact args summary, and each step's status (`ok` / `rejected` / `noop` /
  `pending`). Surfaced in the web tester under each coach reply (🔧 lines) and in the exported
  transcript. *Why:* separate "what the model decided" from "what it said," for review.

- **`coach-chat` v6 — grounding guardrail.** Added a "STAY GROUNDED" rule: the coach must not
  invent program structure it cannot see — week index, program length, phase schedule, test days,
  "next week." It deflects honestly and answers in principle instead. *Why:* a test showed it
  confabulating "Week 1 of your 8-week program" and "test days end of this week," none of which
  exist in the Phase-1 data; it even contradicted its own earlier honesty about not seeing past plans.

- **`coach-chat` v5 — multi-action turns.** The decision protocol now takes an ordered `actions[]`
  array; a turn runs them in sequence (context packet refreshed between steps) with one backstop
  re-plan. New rule: "ACT THIS TURN, PAST TENSE — pair `log_readiness`/`update_biomechanics` WITH
  `adapt_card` in the same turn; never promise a future change." *Why:* one-action-per-turn made
  the coach log readiness, say "I'll adjust," and defer the actual card change to the next turn
  (confirmed by timestamps: readiness logged 34s before the card was adapted).

- **Exercise resolver (Ticket 0.4).** Replaced the stub in `_shared/coach.ts`: exact normalized-name
  match (free) → one cheap-model call (`gemini-2.5-flash-lite`, temp 0, thinking off) → merge only
  on a confident, real candidate match, else mint a new id. **Biased to split** (a wrong merge
  corrupts weight history; a duplicate is harmless). No alias table — the card history IS the registry.

- **`adapt_card` (Tickets 1.1/1.2).** New action with modes `adjust` / `regenerate` / `swap`; the
  `evaluate_audible` gatekeeper is folded into `swap` mode as model reasoning (not a rules table),
  per the spec. Sets `adapted_from`. Flows through the shared safety backstop like every other write.

## Known / by-design (stable — not changes)

- Phase 1 has **no macro/periodized plan** (the "Runway" is Phase 2); the grounding rule makes the
  coach deflect week/test-day questions honestly.
- Backstop is **catastrophic-only** (small severe-restriction table), not a full contraindications matrix.
- `adapted_from` is **self-referential** under the in-place one-card-per-type slot model (history
  snapshot deferred to Phase 2).
- One shared Supabase **prod** project for the app + web tester.
