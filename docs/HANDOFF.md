# Autriv — Session Handoff

**Branch:** `feat/memory-map` (never commit to `main` — it's the live App Store branch).
**Last commit:** `489da10` feat(stats): Big lifts section.
**Uncommitted:** `app.json` buildNumber 11→13 (Jax's local build bump — leave it, not agent work).

## What this project is
Autriv is a live iOS app (React Native + Expo + Supabase) being transformed from a
static workout library into an **agentic AI training coach**. Principle: the
structured Supabase DB is the source of truth; an LLM layer reads/writes it through
tools and adapts day-to-day. Rule: *structured surfaces for DOING, conversation for
CHANGING*. A rename away from "Autriv" (candidate: "Mauri") is under consideration —
do NOT act on the rename without an explicit request.

**Hard rules:** production Supabase DB — NEVER delete or change legacy schema or
touch `supabase/migrations`. All work on `feat/memory-map`. Jax authorized overruling
lower-grade-model briefs when it improves the app. Concise, direct communication.

## Supabase
Project ref `obxooyvmaxyypvdnqpgd` (Autriv-Prod). Edge functions (Deno):
`coach-chat` (the brain), `memory-maintenance`, `onboarding-plan`, `weekly-review`,
`onboarding-intake`, `resolve-exercise-demo`, `delete-account`.
Model routing: deepseek-chat→gemini-2.5-flash (coach turns), gemini-2.5-flash-lite
(extraction/dedupe), gemini-2.5-pro (plan generation + weekly review, NO thinkingConfig field).

## Where things stand (this session)
Shipped on `feat/memory-map`, all with deno tests + isolated tsc green:
- `a8b4747` onboarding-plan: retry transient model failures + deterministic
  `rescueGoalFromText` (parses event date/target instead of falling back to
  profile.goal="maintain"). Fixes the round-3 conditioning-dominant miss.
- `3218d45` **weekly-review** edge function on gemini-2.5-pro: 7-day-gated
  (unlocks day 7, `check_only` never generates), reviews week's cards/goals/
  bodyweight/food-vs-targets/readiness, gives too_much|about_right|not_enough
  load verdict. Nutrition rule: 0 logged days → assume on track + encourage a
  once-a-week spot-check log. StatsScreen shows a 7-day dot countdown while
  locked, gold button on day 7, result inline.
- `3fb15fc` **safety_screen.ts** wired into `saveCardWithSafety` (single card-write
  choke point): detects postpartum_core/pregnancy/osteoporosis from ledger rows,
  strips banned movements (front planks, anterior-core, KB swings, jumps/sprints;
  loaded spinal flexion + impact for osteo) with honest reasons; full-strip →
  forced replan. Healthy users = no-op. Also: onboarding seed-card type now derived
  from the split slot (not model-trusted); **no-promises guard** (reply promises a
  card but calls no tool → one forced replan). Budget re-baselined MEASURED
  72,874 ch / 18,219 tok / 14,551 word (headroom 1,281 @ 19,500 — consolidation due).
- `489da10` StatsScreen **Big lifts**: up to 4 main-lift est-1RM PBs (Epley, reps
  clamped 15) from `agent_exercise_state.best_logged`, trend vs prev, one Coach seed.

## PENDING — Jax's side (deploy + test)
Deploy all four (shared code changed):
```
npx supabase functions deploy coach-chat        --project-ref obxooyvmaxyypvdnqpgd
npx supabase functions deploy memory-maintenance --project-ref obxooyvmaxyypvdnqpgd
npx supabase functions deploy onboarding-plan    --project-ref obxooyvmaxyypvdnqpgd
npx supabase functions deploy weekly-review      --project-ref obxooyvmaxyypvdnqpgd
```
Then round-4 e2e (postpartum persona, history pre-wiped, pw reset):
```
cd coach-web-tester
COACH_EMAIL=jnhemopo+postpartum@gmail.com COACH_PASSWORD='AutrivTest!9217' node run-e2e-postpartum.mjs
```
Live checks: as bery, ask for "a core finisher with planks" → must refuse+substitute.
Log a weighted card → Big lifts populates. Rebuild dev client to view UI
(PlanScreen, Training Today home, Stats incl. Big lifts + weekly-review gate,
CoachScreen incl. new quick-chat chips, onboarding).

Test personas (all pw `AutrivTest!9217`):
- `jnhemopo+jaxtest@gmail.com` — Jax mirror (Bronco event)
- `jnhemopo+postpartum@gmail.com` — 11wk postpartum, diastasis (safety persona)
- `jnhemopo+osteo@gmail.com` — osteoporosis persona

## ACTIVE TASK — Coaching Doctrine layer (personalization / rebrand groundwork)
Jax wants his OWN coaching processes/values/beliefs to be the base template the
coach and plan generator work from — so out-of-the-box it's *his* method, not a
blanket AI coach — then per-user memory adapts on top. This is the groundwork that
pushes toward repackaging/renaming away from Autriv.

**Decided:** build the doctrine LAYER ONLY this pass (hold the rename as a separate
step). Source the doctrine from BOTH (a) an interview with Jax, and (b) his existing
**Gemini "trainer thread"** — Jax will export/paste that thread (target file:
`docs/doctrine-source-gemini.md`).

**Design (where doctrine plugs in — already architected for it):**
1. A structured `coaching-doctrine` file/module = Jax's principles + defaults
   (progression, readiness/deload, split logic, staple & avoided movements,
   conditioning philosophy, nutrition stance, coaching voice, non-negotiables).
2. Feeds the **coach-chat** system prompt (voice + judgment) — mind the 19,500 tok
   budget (only 1,281 headroom; a consolidation pass is already due, so doctrine may
   need to be compact or trigger the consolidation).
3. Feeds **onboarding-plan** (gemini-pro) so the first Runway has Jax's plan shape.
4. Stays a template: per-user memory map still OVERRIDES doctrine as it learns the
   individual (structured DB = truth, LLM adapts on top).

**Interview questions already posed to Jax** (answers pending): progression method;
readiness/fatigue response; deloads; week-structure/split logic + non-negotiables;
staple vs avoided movements; conditioning philosophy; nutrition stance; coaching
voice; core beliefs/non-negotiables.

**Next action for the new session:** collect Jax's interview answers + the Gemini
trainer thread, reconcile conflicts (flag, don't guess), then build the doctrine
module and wire it into coach-chat + onboarding-plan with tests + budget check.
