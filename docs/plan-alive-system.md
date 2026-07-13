# System plan — keeping the plan ALIVE (Path B) + onboarding goal-fit (Path A)

**Status:** approved-in-flight (Jax mission brief 2026-07-11, corrected by strong-model audit). Implementation follows this doc in the same session.

## 0. Corrected diagnosis

The mission's audited account runs a **Phase-A seeded plan** (pre-onboarding-plan, pre-v2-onboarding). Defects #2/3/4/5/6 are that stale data + undeployed fixes, NOT current-code bugs — verified: onboarding-plan already enforces split==training_days (forceSplitLength), clamps weeks 4–16, writes a 1-based phase arc, derives event plans from deadline, and never leaves plan_exists=false; log_type/honest-type/no-blend/no-swap prompt rules are committed (need coach-chat deploy); AgentCardHygiene retires stale planned cards. The REAL structural gaps:

1. **No plan-write tool** (#1) — the coach reads agent_program_state, nothing can revise it.
2. **Rotting clock** — current_week/phase_index are stored snapshots that go stale (current_week=1 at day 18).
3. **No daily card continuity** (#8) — only onboarding seeds a card; every later day falls back to "Build".
4. **Goal-fit allocation** (#2's real lesson) — the plan prompt doesn't explicitly derive the modality MIX from the goal archetype; a running-test goal could still get a lifter's split.

## 1. Design decisions (with justification)

**D1 — The clock is DERIVED, never trusted.** `current_week = f(week_anchor_date, today)` and `phase = f(current_week, phases[])`, computed at packet-assembly time in pure helpers. The stored columns remain (legacy readers) but the packet always shows derived truth, and coach-chat lazily writes-back the derived values when they differ (self-healing, no cron). Phase transitions are therefore **automatic by derivation** — the coach doesn't "decide" week 5 has started; it observes it. The coach ACTS on transitions (new block_intent shows in the packet; WEEKLY-REVIEW discusses it) but cannot forget to advance time.

**D2 — One plan tool: `update_plan`, guarded like everything else.** Coach action with args {split?, phases?, block_intent?, program_length_weeks?, target_date?, coach_rationale?, reason}. Deterministic server-side guards in `_shared/plan_write.ts` (mirror of onboarding-plan/pure.ts): split forced to training_days_per_week, weeks clamped 4–16, phases validated/re-indexed 1-based with week ranges summing to length, target_date must parse/future-or-null, archive-then-insert (never mutate history), plan_exists always true. Used for: goal change, injury restructure, missed-weeks compression, athlete capacity change. NOT used for phase ticks (D1 handles those). Prompt rule: update_plan is RARE and requires a stated reason; day-to-day flex is adapt_card.

**D3 — Daily continuity is LAZY, host = memory-maintenance.** On its per-turn/screen-open invoke: if today is a training day per the (derived) split and no non-skipped card exists → generate today's card with ONE gemini-2.5-flash call (grounded in split focus, exercise_state, injuries/safety hints, level/equipment; Setup/Volume/Execution/Rest prescriptions; log_type per exercise) → through saveCardWithSafety (resolver + backstop). Rest days write nothing. Failure → Today's existing "Build" fallback (graceful, never blocks). Client: TrainingScreen fires memory-maintenance on load (fire-and-forget) so the card exists even if the user never opens chat. Why lazy-not-cron: fires only for active users, no scheduling infra, idempotent via the one-card-per-day-per-type check already in saveCardWithSafety. Why flash-not-pro: daily-frequency cost; the plan (pro-authored) constrains it tightly. Why not deterministic templates: the writing IS the product (architecture doc §15).

**D4 — Goal-fit allocation in onboarding-plan.** The pro-model prompt gains an explicit MODALITY MIX directive derived from archetype+metric: running/conditioning test → conditioning-dominant split with a progression toward the test distance/time and lifting in support; strength metric → strength-dominant; open-ended → balanced. Plus a GROUNDING rule: the rationale may only cite constraints present in the injuries input (mirrors the coach's data-not-instructions posture). Event goals already taper via deadline-derived phases; keep.

**D5 — Model routing unchanged** (deepseek chat / pro plan+replan? — no: update_plan executes structured edits the coach reasons about in-context; deepseek emits the action, guards make it safe. Full from-scratch re-plans go through... the coach proposing update_plan with complete args is acceptable v1; if quality disappoints, a v2 can have update_plan(mode:'regenerate') call pro server-side. Noted as future).

## 2. Invariants enforced (where)

| Invariant | Enforcement |
|---|---|
| split length == training_days_per_week | plan_write guards (tool) + onboarding-plan (existing) |
| weeks 4–16; phases 1-based, ranges sum | plan_write + shared with onboarding-plan pure logic |
| current_week/phase never stale | derived at read (clock.ts), lazy write-back |
| one card/day/type; honest type; log_type | saveCardWithSafety (existing) + daily-gen prompt + committed prompt rules |
| modality fixed by split; no unprompted swaps | committed prompt rules (deploy pending) |
| no ungrounded constraint claims | onboarding-plan prompt rule + coach DATA-NOT-INSTRUCTIONS (existing) |
| stale planned cards retired | AgentCardHygiene (client) + memory-maintenance retire pass (server, added for belt+braces) |
| plan_exists never false post-onboarding | onboarding-plan fallback (existing) + plan_write guard |

## 3. Work order

1. `_shared/plan_clock.ts` — deriveCurrentWeek/derivePhaseFor + tests (pure).
2. `_shared/plan_write.ts` — applyPlanRevision with guards + tests (pure logic separated; supabase-coupled wrapper).
3. coach.ts packet: program block uses derived week/phase; expose phases summary (~40 tok) so the coach can see the arc.
4. coach-chat (reserved, strong-model): update_plan tool (ACTIONS bullet, runTool case → plan_write, replan-skip default, PLAN-MANAGEMENT prompt rule), lazy clock write-back, prompt re-baseline.
5. memory-maintenance: ensure-today-card pass (D3) + server-side stale retire; TrainingScreen fire-and-forget invoke on load.
6. onboarding-plan: modality-mix + grounding prompt hardening (D4).
7. Report + deploy list. Stale Phase-A plan on the audited account: after deploy, one coach turn "re-plan my program for the Bronco" exercises update_plan end-to-end and replaces it — the live-fire test.

## 4. Deploy list (after merge)
coach-chat, memory-maintenance, onboarding-plan. No schema changes required (all columns exist).
