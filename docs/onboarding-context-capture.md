# Onboarding → Coach Context Capture

**Status:** Design draft (B-003 in the improvement backlog)  
**Owner:** Titan self-initiative cycle  
**Scope:** Spec only. No code in this PR. Implementation lives in follow-up cycles.

## 1. The problem (cold-start amnesia)

Today's onboarding (`screens/OnboardingScreen.js`, 5 steps: auth → profile → activity → goal → calculator) writes the following to `user_profiles` and the session:

| Field | Captured today | Used by coach? |
|---|---|---|
| `age`, `gender`, `height`, `weight` | ✅ profile step | ✅ Mifflin-St Jeor BMR (not coach-reasoned) |
| `username`, `full_name` (Apple) | ✅ | ❌ cosmetic only |
| `goal` (lose/build/maintain) | ✅ goal step | ⚠️ as a free-text string |
| `activity_level_choice` | ✅ activity step | ⚠️ used for TDEE multiplier |
| `daily_burn_assumption` | ✅ derived | ❌ not in context packet |
| `macro_split`, `target_calories` | ✅ calculator step | ❌ not in coach context packet |
| `target_timeline` | ❌ not captured | ❌ |
| **`level`** (training experience) | ❌ not captured | ❌ |
| **Equipment access** | ❌ not captured | ❌ (workout-gen defaults to `['barbell', 'dumbbells', 'bodyweight']` if missing) |
| **Training days/week** | ❌ not captured | ❌ |
| **Time per session** | ❌ not captured | ❌ |
| **Movement preferences / dislikes** | ❌ not captured | ❌ |
| **Schedule / preferred training times** | ❌ not captured | ❌ |
| **Injuries / contraindications** | ❌ onboarding doesn't capture (only manual entry later) | ✅ via `biomechanics_ledger` if user adds them |
| **Motivation context ("why now")** | ❌ | ❌ |
| **Sport / specific event target** | ⚠️ only via separate `agent_goals` flow | ✅ in packet if present |

The coach-chat context packet (`_shared/coach.ts:assembleContextPacket`) selects from `user_profiles`:

```
.select("goal, weight, height, age, level, activity_level_choice, target_timeline, gender")
```

The schema *already has* a `level` column — but onboarding doesn't write it. The model could already reason about training experience, but it gets `null` for every new user. Same goes for `target_timeline`. These are free wins that require zero schema change.

## 2. What coach-relevant data the coach needs

Distilled from reading `_shared/coach.ts` (packet assembly) + `coach-chat/index.ts` (system prompt) + the architecture doc §15 (the "Engine" benchmark). Every field below maps to a coaching decision the model currently makes blind.

### 2.1 Objective facts (form-friendly)
- **Equipment access** — `commercial_gym | home_gym | barbell_dumbbells | dumbbells_only | bodyweight_only | mixed`. Drives every exercise selection downstream. Without this, `WorkoutGenerationService` defaults to `['barbell', 'dumbbells', 'bodyweight']` which can mismatch both ways (a home athlete gets barbell prescriptions they can't do; a gym athlete gets a dumbbell-only filter that hides better options).
- **Training experience level** — `beginner | intermediate | advanced`. Drives prescription density (sets×reps×load %), RPE targets, complexity of movement patterns. Schema column `level` already exists on `user_profiles` — currently unused.
- **Days per week available** — `int 2..7`. Drives program structure (full-body vs upper/lower vs bro-split vs PPL).
- **Time per session** — `int 15..120` (minutes). Drives session density (compound-only short sessions vs accessory-rich long sessions).
- **Injuries / contraindications** — even a single yes/no + free-text captures *something*. Today, a brand-new user with no `biomechanics_ledger` rows has no safety input at all. The model can still reason with "no reported injuries" but it currently has to say so explicitly in coaching turns because the packet says `injuries: []`. This is fine, but the user *should* be prompted to add them.

### 2.2 Subjective preferences (better in conversation)
- **Movement dislikes** — "I hate running" / "no overhead pressing" / "I have a bad knee, no pistol squats." These are heterogeneous; a chip-picker doesn't scale, but a free-text "anything you want me to avoid?" with the model extracting structured tags is the Phase-2+ move.
- **Schedule / when they actually train** — for the post-deploy proactive attentiveness (architecture §15 — Phase 3), knowing "I train M/W/F after 6pm" lets the model nudge at the right time. Not needed for v1.
- **Motivation context ("why now")** — "wedding in 4 months" / "just want to feel stronger" / "training for Hyrox." This drives the coach's voice (urgent + specific vs steady + patient). Best captured conversationally; possible to infer from `agent_goals.deadline` when present.

### 2.3 Already captured well — leave alone
- Body composition (age/gender/height/weight) — Mifflin-St Jeor is the right level of reasoning for this; don't ask the LLM to BMR-calculate.
- Macro split — calculator works.
- Activity level — used for TDEE; the coach sees it in the packet via `activity_level_choice` already.

## 3. Design choice — hybrid, not pure conversational

The architecture doc is explicit (§15, "the risk to protect against"): *"Over-structure everything into forms and feed a too-cheap model a too-thin context, and Autriv could program worse than the free thread."*

A pure-conversational onboarding risks:
- Drop-off (chat is harder to skim than chips; users abandon onboarding).
- Hallucinated captures (model misses a field, schema stays null).
- Cost (one model call per onboarding screen vs zero).

A pure-form extension risks:
- Form fatigue (5 steps → 9 steps → 14 steps).
- Missing the subjective stuff that drives voice (motivation, dislikes).
- Looking like every other fitness app.

**Recommended: hybrid.**
- **Form captures the objective, structured, low-cardinality facts** (equipment, level, days/week, time/session, primary training time, injury prompt). These are the schema-bearing fields the workout generator + coach packet need.
- **A short conversational turn at the end** (1–3 questions, model-extracted to structured rows) captures the subjective stuff — motivation, dislikes, anything missed. Optional — user can skip.

This stays in line with "structured surfaces for DOING, conversation for CHANGING" (architecture §1).

## 4. Proposed flow

```
Step 1: auth                  [unchanged]
Step 2: profile               [unchanged]
Step 3: activity              [unchanged]  → writes activity_level_choice, daily_burn_assumption
Step 4: goal                  [unchanged]  → writes goal, target_timeline (NEW)
Step 5: calculator            [unchanged]  → writes macro_split, target_calories
Step 6: training profile      [NEW FORM]
        - Training experience (beginner/int/advanced) → writes `level`
        - Equipment access (chips)                  → writes `equipment_access`
        - Days per week (2–7)                       → writes `training_days_per_week`
        - Time per session (slider 15–120 min)      → writes `preferred_session_minutes`
        - Primary training window (morning/midday/evening/late) → writes `preferred_training_window`
        - "Any current injuries or things to avoid?" (yes/no + optional free-text) → upserts to biomechanics_ledger if yes
Step 7: conversational intake  [NEW, OPTIONAL, "Skip" button]
        - "Before we start — anything you want me to know about how you train, what you like or dislike, or why you're here?"
        - Model extracts to:
            - movement_dislikes: string[]   → user_profiles.movement_dislikes (jsonb)
            - motivation_text: string       → user_profiles.motivation_text
            - any additional tags           → user_profiles.onboarding_tags (jsonb, freeform)
        - User can hit "Skip" without penalty.
```

Drop-off safety: every form step is skippable with sensible defaults. The model reasons with "no info = assume mid-defaults" rather than refusing to coach.

## 5. Data model (additive, NULL-safe)

### 5.1 Columns to add to `user_profiles` (all nullable, all with defaults)

| Column | Type | Default | Notes |
|---|---|---|---|
| `level` | text | `null` | **Schema column already exists.** Just needs to be written. `beginner \| intermediate \| advanced`. |
| `equipment_access` | text | `null` | `commercial_gym \| home_gym_full \| barbell_dumbbells \| dumbbells_only \| bodyweight_only \| mixed`. Defaults to `mixed` if null in workout-gen fallback chain. |
| `training_days_per_week` | int2 | `null` | 2..7. Validated by CHECK constraint in migration. |
| `preferred_session_minutes` | int2 | `null` | 15..120. |
| `preferred_training_window` | text | `null` | `morning \| midday \| evening \| late`. |
| `movement_dislikes` | jsonb | `'[]'::jsonb` | array of strings; resolver skips these exercise names (token efficiency). |
| `motivation_text` | text | `null` | ≤500 chars. Used in coach voice, NOT in workout selection. |
| `onboarding_complete_v2` | bool | `false` | **NEW flag** distinguishing "finished the new flow" from "finished the old 5-step." Lets us migrate users gradually — old users keep `onboarding_complete=true` (legacy field) AND get a one-time `onboarding_complete_v2=false` until they hit the new flow. |
| `onboarding_tags` | jsonb | `'{}'::jsonb` | catch-all for model-extracted structured tags from the conversational intake. |

**Migration safety:** All columns are nullable / defaulted. Existing rows unaffected. New rows get `null` until user completes the new flow. No backfill required (old users aren't forced through the new flow — they'll see a one-time prompt on their next session to fill it in, gated on `onboarding_complete_v2 = false`).

**Hard constraint reminder:** Per the self-initiative charter, no production DB migrations are committed by Titan. The migration above is a **spec** for Jackson to review and ship. Implementation cycles will only write to these columns via additive client code.

### 5.2 Rows in `biomechanics_ledger`

If user reports an injury in step 6 or step 7, upsert a row:
- `user_id`, `body_part` (string, free-text for now), `description`, `severity` (`moderate` by default; user can mark `severe` later), `status` (`active`), `created_at`.

This reuses the existing safety backstop (architecture §10 — "extend `body_part_tracking` or get their own table" → already exists as `biomechanics_ledger`, so no schema change).

## 6. Context packet integration (additive — what `assembleContextPacket` should expose)

New fields on `ContextPacket`:

```ts
training_profile: {
  level: "beginner" | "intermediate" | "advanced" | null;
  equipment_access: string | null;
  days_per_week: number | null;
  preferred_session_minutes: number | null;
  preferred_training_window: string | null;
  movement_dislikes: string[];   // empty array if none
  motivation_text: string | null;
  onboarding_complete_v2: boolean;
} | null;
```

`null` when the user hasn't completed the new flow. Coach-prompt rule (future cycle, after this data ships): *"If `training_profile == null`, do not assume defaults — surface a one-line 'fill in your training profile to unlock tailored workouts' prompt once per session."*

The packet projection in `_shared/coach.ts` becomes:

```ts
.select("goal, weight, height, age, level, activity_level_choice, target_timeline, gender, equipment_access, training_days_per_week, preferred_session_minutes, preferred_training_window, movement_dislikes, motivation_text, onboarding_complete_v2")
```

### 6.1 Token cost

Empty `training_profile` (legacy user): `null`. No cost.

Populated: ~30–60 tokens. Negligible — the packet already runs 2–4K tokens.

### 6.2 Equipment filtering in workout selection

`WorkoutGenerationService.runGenerationPipeline(userId, difficulty, equipment, ...)` already accepts an `equipment: string[]` arg. The default `['barbell', 'dumbbells', 'bodyweight']` should be replaced with a profile-driven lookup. Spec only — no code in this PR.

```ts
const equipment = equipmentForAccess(profile.equipment_access);
// "commercial_gym" -> ["barbell", "dumbbells", "cable", "machine", "bodyweight"]
// "home_gym_full"  -> ["barbell", "dumbbells", "bodyweight"]
// "dumbbells_only" -> ["dumbbells", "bodyweight"]
// "bodyweight_only"-> ["bodyweight"]
// "mixed" or null  -> ["barbell", "dumbbells", "bodyweight"]  // legacy default
```

## 7. Prompt guidance (companion to B-011)

After the data ships, add a TRAINING-PROFILE-AWARE section to the coach-chat system prompt (parallel to the existing NUTRITION-AWARE section from cycle 3):

1. If `training_profile == null` AND first turn of a session → one-line prompt to fill it in (no nagging).
2. If `training_profile.level == 'beginner'` → bias toward simpler movement patterns; explain cues.
3. If `equipment_access` is set, never prescribe equipment the athlete doesn't have. If `null`, default to `mixed` and add a one-line "let me know what gear you have access to."
4. If `days_per_week` is set, don't suggest more sessions than that. If null, suggest 3-4 as a reasonable default and ask.
5. If `preferred_session_minutes` is set, scale density. If null, target 45–60 and ask.
6. If `movement_dislikes` is non-empty, never prescribe those movements. Don't even mention them as alternatives.
7. If `motivation_text` is set, weave it into voice (urgent vs steady, specific vs general) — but never quote it back verbatim.

## 8. Phasing

| Phase | What ships | Cycle |
|---|---|---|
| **Spec (this doc)** | This document | Cycle 5 |
| **Schema review with Jackson** | Migration SQL drafted, reviewed, agreed | Off-cycle (Jackson) |
| **Edge function integration** | `assembleContextPacket` reads new columns; new `training_profile` field added | Cycle 6+ (additive — no schema dep at runtime if migration not yet applied) |
| **Onboarding screen extension** | New step 6 form + step 7 conversational intake; writes to user_profiles | Cycle 7+ |
| **Workout-gen equipment filter** | `WorkoutGenerationService` reads `equipment_access` from profile | Cycle 8+ |
| **Coach-prompt guidance** | TRAINING-PROFILE-AWARE section | After step 6 ships |
| **Legacy user prompt** | One-time "fill in your training profile" banner gated on `onboarding_complete_v2 = false` | After step 6 ships |
| **Backfill safety review** | Audit old-user injuries: do they need a one-time prompt to add them to biomechanics_ledger? | Phase 2 — separate ticket |

## 9. Risks & mitigations

| Risk | Mitigation |
|---|---|
| **Schema change** touches production DB | Out of scope for Titan. Migration is a Jackson-owned artifact, reviewed by him. All columns are nullable / defaulted; zero impact on existing rows. |
| **Drop-off from extra steps** | Every new field has a "skip" path; defaults are sane (`mixed` equipment, no movement dislikes, etc.). The model reasons with nulls, not refusals. |
| **Conversational intake confabulation** | Skip-button is prominent. The model extraction step should be evaluated against a small fixture set (e.g., "I hate running" → `movement_dislikes: ["running"]`, "no overhead pressing" → `movement_dislikes: ["overhead press", "shoulder press"]`). Future eval cycle. |
| **Equipment misclassification** | The `equipment_access` enum is coarse on purpose. A `home_gym_full` user with a cable machine is close enough to `commercial_gym` for workout selection to work; we don't need to capture every implement. |
| **Stale training profile** | User changes gyms (home → commercial). Add a "Update training profile" entry in `ProfileScreen` for one-tap revisit. Spec'd in §10. |
| **Model uses `movement_dislikes` as gospel and over-rotates** | The dislike list is a *soft* signal — it's how the user feels today, not a safety constraint. Prompt guidance (§7 rule 6) frames it as a preference, not a hard ban. Future cycle: also add `updateBiomechanics` as the right tool when the dislike is injury-shaped. |
| **`onboarding_complete_v2` flag creates two onboards** | Acceptable for v1. After 90 days of all users having completed v2, deprecate the legacy flag in a future cycle. Until then, downstream code reads the union: `completed = onboarding_complete OR onboarding_complete_v2`. |
| **Token bloat** | The `training_profile` block is ~30–60 tokens when populated, zero when null. Acceptable. |

## 10. Spec for `ProfileScreen` (small follow-up, not in this PR)

Add a single list item: "Training profile" → opens a screen mirroring step 6 + step 7 of onboarding. Pre-fills from `user_profiles`. User can edit anytime. Writes back to the same columns.

This isn't part of B-003 implementation but it's the natural companion — without it, a user's `equipment_access` is forever frozen at onboarding, which is wrong (people move, buy gear, change gyms).

## 11. Acceptance criteria (for the implementation cycles that follow)

- [ ] All new columns are nullable / defaulted. Migration touches zero existing rows.
- [ ] OnboardingScreen extended with step 6 + step 7. Both skippable.
- [ ] `assembleContextPacket` exposes `training_profile` (additive — old callers unaffected).
- [ ] `WorkoutGenerationService` reads `equipment_access` and falls back gracefully on `null`.
- [ ] Coach-prompt adds TRAINING-PROFILE-AWARE section.
- [ ] ProfileScreen exposes "Update training profile."
- [ ] Denotest coverage expanded for the new packet projection logic.
- [ ] Manual QA: complete onboarding as a fresh user → first workout card respects equipment + days + session length.

## 12. References

- `supabase/functions/_shared/coach.ts` — `assembleContextPacket`, lines 130–end. Current packet projection.
- `supabase/functions/coach-chat/index.ts` — system prompt, safety/routing logic.
- `screens/OnboardingScreen.js` — current 5-step onboarding flow (1411 lines).
- `services/WorkoutGenerationService.js` — current equipment defaults and filter chain.
- `docs/agentic-architecture.md` — §10 (current spine), §15 (Engine benchmark), §13 (phased path).
- `docs/HANDOFF.md` — engineering state.
- Titan backlog `autriv-improvement/BACKLOG.md` — B-001..B-012.

---

*Drafted by Titan cycle 5. Next: implementation cycle(s) gated on Jackson's review of the §5.1 schema migration.*