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
3. **No deploys to existing edge functions.** New edge functions (first deploy) are fine to ship. Existing edge functions (e.g. `coach-chat` v105+, currently live with real users) must not be removed or altered — Titan never modifies a deployed function in place; supervised wiring sessions (T-FINAL) are the only path for that work. Rollback for a new deploy is `supabase functions delete <name> --project-ref obxooyvmaxyypvdnqpgd`. Rule updated 2026-07-03 by Jax ("edge functions are fine as long as you don't remove or alter existing ones").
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

---

# PHASE 2 (T9+) — added 2026-07-03 after the strong-model audit

## State corrections — update your world model

1. **All memory-map migrations are APPLIED to prod** (2026-07-02, via MCP): `agent_coach_memories`, `agent_exercise_state`, `agent_episodes`, `exercise_catalog`, `coach_tier_config`, the `usage_limits` budget columns, AND all ten previously-pending `20260702_*` analytics migrations (cost logging is live; both pg_cron jobs active). Stop listing these as parked. Constraint #2 still holds for anything NEW.
2. **Cycle-27 escalation: resolved, option (a).** The COACHING_RULES edit is committed (`d375646`) with the budget re-baselined to 15,745 / MAX 17,300. Stop tracking the diff.
3. **Branch integrity fixed:** `_shared/memory.ts` + `_shared/demo_match.ts` are now committed (`2ebe838`), as are the design docs and applied migration files (`3ff221b`).
4. `resolve-exercise-demo` deploy remains gated only on the `YOUTUBE_API_KEY` secret (Jax).

## Process change — idle cycles

Stop committing idle-cycle changelog entries. An idle cycle = no file change, no commit, nothing. Append to `docs/agent-changelog.md` only when a cycle takes an action. (Cycles 9–52 produced ~44 no-op commits; history should be signal.)

## Ticket queue T9+ (same hard constraints as T1–T8, same one-per-cycle rule)

### T9 — memory write path module
New `supabase/functions/_shared/memory_write.ts` (Supabase-coupled wrapper; pure logic stays in `memory.ts` — import, don't reimplement):
`applyRemember(supabase, userId, {category, content, salience})` → dedupe check via `buildMemoryDedupePrompt` + one Flash-Lite call (copy the `llmResolveAliases` fetch pattern from `_shared/coach.ts`) → on match, bump `last_affirmed_at`/salience; on new, insert with eviction via `pickEvictionCandidate` at the 40-cap. `applyRevise(supabase, userId, {id, content?, status?})` → ownership-checked update. Model-call failure → insert without dedupe (never lose a memory to a flaky call).
**Done when:** decision logic (match/insert/evict paths, failure fallback) is pure-tested; no reserved file touched.

### T10 — regression seeds + scenarios for memory/episodes
Extend the persona seeds (`supabase/seeds/`) with: a `schedule` memory ("games most Saturdays"), a week + month episode row pair, and populated `agent_exercise_state` rows for `jax_mirror`. Add the five scenarios from `docs/coach-prompt-additions.md` §5 to the harness as pending fixtures (they go live when the wiring ships).
**Done when:** seeds are idempotent; harness runs green with seeds applied (scenarios marked pending, not failing).

### T11 — "What your coach remembers" UI
ProfileScreen list item → screen reading `agent_coach_memories` (RLS handles scoping): view, edit content, delete. Writes set `source='user_edit'` and bump `last_affirmed_at`. Null-safe if the table read fails.
**Done when:** app boots; screen handles empty-state and 40-row state.

### T12 — memory-maintenance edge function (episode rollover host)
New `supabase/functions/memory-maintenance/index.ts` (build, don't deploy): invoked fire-and-forget with `{user_id, date}`; runs the T5 episode writer's lazy week/month rollover checks. This is the non-reserved host for episode writing — coach-chat wiring later just adds one fire-and-forget invoke.
**Done when:** T5 module is the only logic (this is plumbing); dry-run mode; not deployed.

### T14 — onboarding step 7: conversational intake wiring (DONE 2026-07-05, strong-model session — `579906a`; deploy is Jax-gated, see changelog)
The T8 extraction module (`_shared/intake.ts` + fixtures) needs its host + screen. New edge function `onboarding-intake` (pattern-copy memory-maintenance: POST `{user_id, text}`, service-role writes, 200-noop failures): runs the T8 extractor → writes `movement_dislikes`/`motivation_text`/`onboarding_tags` to `user_profiles`, injury mentions → `biomechanics_ledger`, everything else durable → `agent_coach_memories` with `source='onboarding'` via `applyRemember`. Then extend OnboardingScreen with the optional step 7 free-text turn ("anything you want me to know?" + Skip), calling the function fire-and-forget.
**Done when:** function built (not deployed — flag for Jax), screen skippable, extractor fixture tests still green.

### T15 — client polish: demo play icon + capped-state UI (DONE 2026-07-05, strong-model session — `afe8822`)
(a) Exercise rows render a play icon when the exercise entry has `video_link`; tap opens it; long-press → "Wrong video?" → `flag_exercise_demo` RPC (needs the catalog id — read `exercise_catalog` by normalized name, or skip flag UI if not found). (b) Coach chat handles the `capped: true` response shape: render the reply, keep the cards interactive, show the upgrade affordance for free tier.
**Done when:** app boots; no-link and capped states degrade invisibly.

### T-FINAL — coach-chat wiring (DONE 2026-07-03, strong-model session)
Wired and committed: `remember`/`revise_memory` tools + runTool cases (short-id prefix resolution for revise), MEMORY-AWARE + REAR-VIEW prompt rules, action-enum + ACTIONS docs, tier budget gate (daily cap → templated reply with cards still rendering; monthly cap → degrade to gemini with no deepseek fallback), usage accumulator write-back, fire-and-forget invokes of memory-maintenance (per turn) and resolve-exercise-demo (per successful card save), memories packet block now carries 8-char ids. Prompt re-baselined: 67,891 chars / 16,973 tokens / MAX 18,700. **Deploy is Jax-gated — see docs/deploy-t-final.md. Do not deploy.** After Jax deploys and the harness is green, the five §5 pending scenarios from T10 go live (that's your cue to un-pend them).
Wiring `remember`/`revise_memory` tools, the MEMORY/REAR-VIEW prompt sections, tier-budget enforcement, and the memory-maintenance invoke into `coach-chat/index.ts` is a supervised strong-model + Jax session working from `docs/coach-prompt-additions.md`. Do not pre-stage diffs for it; the file is under active edit by Jax and patches would rot. Your T9/T10/T12 outputs are its dependencies — flag in the changelog when all three are green.
