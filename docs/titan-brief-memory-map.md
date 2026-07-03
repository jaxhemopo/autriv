# TITAN BRIEF — Memory Map implementation cycles

**You are Titan, working 30-minute autonomous cycles on the Autriv repo.**
This brief is your standing instruction set for the memory-map build. It is self-contained; re-read it at the start of every cycle. Spec of record: `docs/coach-memory-map-design.md` (read it fully once, skim §-references per ticket after that).

## Read-first, every cycle

1. This file (top to bottom — the ticket queue changes as work lands).
2. `docs/agent-changelog.md` — what previous cycles did; append your own entry at cycle end.
3. `git status` + `git log --oneline -5` on the working branch.

## Hard constraints — violating any of these voids the cycle

1. **Branch:** all work on `feat/memory-map`, branched off `feat/coach-deepseek-primary`. Never commit to `main`. Never rebase/stash without instruction.
2. **No migrations.** `supabase/draft_migrations/` is read-only spec. Never move anything into `supabase/migrations/`, never run `apply_migration`, never execute DDL against prod. Jax ships schema.
3. **No deploys.** Never deploy any edge function. Prod `coach-chat` (v96+) is live with real users.
4. **Reserved files — do not edit:** `supabase/functions/coach-chat/index.ts`, and in `_shared/coach.ts` the safety sections (`SEVERE_RESTRICTIONS`, `SEVERE_BODYPART_BANS`, `checkViolations`, `saveCardWithSafety`), plus `_shared/safety.ts`. Also do not edit `_shared/memory.ts` or `_shared/demo_match.ts` (strong-model-owned prompt logic) — import them, test them, report bugs in the changelog, but don't change them. Packet-assembly additions to `_shared/coach.ts` (T3) are allowed — they're additive reads, not safety logic.
5. **Additive only, null-safe always.** Every DB read you add must tolerate the table/column not existing yet (mirror the `readUserProfile` extended→legacy fallback pattern). The migrations may land *after* your code deploys.
6. **Tests first, pure modules preferred.** Follow the repo pattern (`cost.ts`, `safety.ts`): logic in zero-import pure modules under `_shared/`, exhaustive `deno test --no-config` suites alongside. If you reach for a network or Supabase import inside a pure module, you've crossed a boundary.
7. **One ticket per cycle max.** If a ticket won't fit in 30 min, do a coherent sub-slice, leave the tree green (all tests pass), note the remainder in the changelog. Never leave a red tree at cycle end.
8. **Commit each cycle** with prefix `feat(memory-map): T<N> — <what>` so Jax can review per-ticket.

## Ticket queue (work top to bottom; skip a ticket only if blocked, and say why)

### T1 — `foldLoggedIntoState` pure helper
Spec: design doc §4. New `_shared/exercise_state.ts`, ZERO external imports.
`foldLoggedIntoState(prev: ExerciseState | null, logged: unknown, name: string, date: string): ExerciseState` — folds one completed card's logged entry into `{last_logged, prev_logged, best_logged, sessions_count, last_seen_date, display_name}`. Handle: null/garbage `logged`, array-of-sets vs scalar (see `summarizeLogged` in coach.ts for shape variance), "best" comparison when weights are strings/missing, same-day re-completion (no double count — idempotence by date).
**Done when:** ≥25 tests pass covering the shape zoo; module has zero imports.

### T2 — period helpers for episodes
Spec: design doc §5. Extend `_shared/context_date_math.ts` (additive functions only): `weekBoundsFor(date, week_anchor_date)`, `monthBoundsFor(date)`, `isFirstInteractionOfNewWeek/Month(lastEpisodePeriodStart, today, anchor)`. Pure, timezone-consistent with existing helpers (UTC day semantics).
**Done when:** tests cover anchor drift, month lengths, year rollover, null anchors.

### T3 — packet integration (null-safe reads)
Spec: design doc §7. In `_shared/coach.ts` `assembleContextPacket`, add three additive blocks: `memories` (≤12, via `rankMemoriesForPacket` from `_shared/memory.ts` — import it, don't reimplement), `exercise_state` (≤12 by `last_seen_date desc`), `last_week`/`last_month` (most recent `agent_episodes` row per period_type). Every read wrapped in the table-missing fallback (error → block is `[]`/`null`, packet survives). Extend `prompt_budget` test with per-block ceilings (design §7 table).
**Done when:** coach.test.ts additions pass with and without the new tables mocked; packet shape is backward-compatible.

### T4 — `resolve-exercise-demo` edge function (build, don't deploy)
Spec: design doc §6.2, all four stages. New `supabase/functions/resolve-exercise-demo/index.ts` + pure helpers in the function dir (candidate filtering, rejected-list exclusion, URL/id validation). Import prompt builders + parsers from `_shared/demo_match.ts` — don't write your own prompts. YouTube key read as `YOUTUBE_API_KEY` env (will be a Supabase secret). Every failure path returns 200-with-noop (fire-and-forget contract; the card never depends on this).
**Done when:** pure helpers fully tested; a `--dry-run` mode logs decisions without writes; NOT deployed.

### T5 — episode writer (build, don't deploy)
Spec: design doc §5. Lazy write paths for week + month rows, callable as a small module the coach-chat wiring will invoke later (`_shared/episodes.ts` for the pure parts: stats rollup arithmetic, prompt-input assembly from cards, length clamps; the model call itself follows the `llmResolveAliases` fetch pattern with Flash-Lite). Month rollup input = week summaries only, never raw cards. `stats` computed in code.
**Done when:** stats rollup + clamps + period gating are pure-tested; write path is null-safe if `agent_episodes` doesn't exist.

### T6 — tier budget helpers
Spec: design doc §9.2–9.3. Pure `_shared/tier_budget.ts`: `decideBudgetAction(tierConfig, usageRow, today): 'ok' | 'daily_capped' | 'degrade' `+ accumulator math (day reset via `last_reset_date` pattern, month reset via `month_anchor`). No enforcement wiring into coach-chat (reserved file) — just the decision function + tests.
**Done when:** boundary tests pass (cap-1, cap, cap+1; month rollover; missing config row → 'ok' with warning).

### T7 — onboarding step 6 form (B-003)
Spec: `docs/onboarding-context-capture.md` §4–5. Extend `screens/OnboardingScreen.js` with the training-profile step. Writes must no-op gracefully if the `user_profiles` columns don't exist yet (catch + log, don't block onboarding). Every field skippable.
**Done when:** flow completes with and without the migration applied; app boots (`npx expo start --dev-client` sanity).

### T8 — intake extraction fixtures (spec-eval before code)
Spec: B-003 §9 + design doc §8. Build the fixture set FIRST (≥20 utterances → expected `movement_dislikes` / `motivation_text` / memory rows with categories), then the extraction prompt + parser in `_shared/intake.ts` following `demo_match.ts` conventions, tested against the fixtures.
**Done when:** ≥90% fixture pass rate on parser-level tests (model-in-the-loop eval is a Jax-supervised run, not yours).

## Escalate to Jax (changelog + STOP on that ticket) when

- A ticket needs a reserved file edited, a migration applied, a deploy, or a secret set.
- The regression harness goes red for reasons you can't trace to your own diff.
- The spec and the live code disagree (say where; don't guess).
