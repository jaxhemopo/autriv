# Autriv Phase 1 — Adaptation Workflow: Buildable Spec

Status: **plan, not a build order.** This is implementation-ready detail (schemas, tool contracts, workflow, guardrails, eval), but nothing here ships without an explicit go-ahead. Companion to [`agentic-architecture.md`](./agentic-architecture.md) (the vision) — read that first for the *why*.

This spec **reconciles two independent designs**: Autriv's own architecture doc and an architectural specification produced by the Gemini "Engine" thread that has been coaching the athlete (our north-star benchmark, §15 of the architecture doc). The two converged on the same spine; this doc keeps each one's strength where it belongs.

---

## 0. The reconciliation principle

> **Be deterministic about the catastrophic and the verified. Stay fluid about the coaching.**

Gemini's spec leans rigid everywhere (rules matrices, deterministic guardrails, strict 1RMs, cron schedules, fixed exercise IDs) — a bias that mirrors its strict no-BS *coaching* persona. That rigidity is **exactly right** for safety-critical and verified data, and **exactly wrong** for prescriptions and coaching voice, where over-structuring is the thing that would make Autriv program *worse* than the free thread (architecture doc §15 risk).

Where the two docs split, this is the tie-breaker:

| Domain | Posture | Why |
|---|---|---|
| Verified facts (max loads, injuries, profile) | **Rigid** — typed DB rows, source of truth | A wrong number corrupts history |
| Hard safety (catastrophic contraindications) | **Rigid** — deterministic backstop | Never prescribe into a severe restriction |
| Prescriptions (sets/reps/load/cues) | **Fluid** — qualitative, model-written | The writing is the value; precision is confabulation |
| Exercise identity | **Emergent** — resolver, not authored IDs | Library accrues; no hand-authoring |
| Compaction / reviews | **Event-driven**, not cron | Intermittent use is expected; cron fires pointlessly |

---

## 1. Phase 1 scope (and non-scope)

**Phase 1 = the Adaptation Workflow.** The highest-ROI slice: a workout card for today already exists; the user reports a constraint or requests a swap; a routed workflow reads the card + a bounded context packet and **edits the card safely**. This alone delivers the "real coach" feeling and the persistent card — the wedge over a Gemini thread.

**In scope**
- A persistent **workout card** object that renders natively and survives outside chat.
- **Context packet** assembly (bounded, deterministic injection on every call).
- **Adaptation triggers:** (a) free-text constraint ("only 30 min / shoulder's tweaked"), (b) **Morning Pre-Flight** readiness check, (c) **Audible** swap request.
- **Injury / biomechanics** capture and its use as safety input.
- A **deterministic safety backstop** that intercepts unsafe cards and forces regeneration.
- A small **eval set** run before any of this is trusted.

**Explicitly NOT Phase 1** (parked, captured so they aren't lost)
- Open conversational chat layer → Phase 2.
- Cheap/strong model **routing** → Phase 2 (build Phase 1 on one strong model; get coaching quality right first).
- Macro-skeleton / multi-week periodisation "Runway" → Phase 2 (Phase 1 assumes a card exists; generation arc comes later).
- PDF program ingestion → Phase 2/3.
- Proactive background attentiveness → Phase 3.
- Video pipeline, location/maps → off critical path, any phase.

> Phase 1 does **not** generate the macro plan. It adapts *today's* card. "Where does today's card come from before the Runway exists?" → a single strong-model generation seeded by the context packet, triggered manually or by the Pre-Flight check. Keep it dumb-but-good until Phase 2 adds the arc.

---

## 2. Data model for Phase 1

Reuse existing tables where possible (see `CLAUDE.md` data model). New/changed rows below are the **minimum** Phase 1 needs. Rigid storage = verified facts only; coaching text stays loose.

### 2.1 Workout card — reuse `training_sessions`
The hero object already exists as `training_sessions` (exercises jsonb). Phase 1 needs these fields present in the jsonb:
- `when`, `type` (`strength` | `mobility` | `rehab-prehab` | `conditioning`), `title`
- `coach_note` — one line of *why* ("4hrs sleep, dialing back, prioritise control")
- `status` — `planned` | `done` | `skipped`
- `exercises[]` — each entry:
  - `name` + `canonical_id` (from the resolver)
  - `prescription` — **free text**, qualitative ("3×8–10, ~15–20kg, 3s eccentric, control over load"). Not a precise number.
  - `logged` — single value the user reports: top/heaviest weight (+ optional felt-easy/hard). Logged only; prescribed not shown back.
  - `video_link` — optional, lazy, never blocks.
- `adapted_from` — optional id of the card this was adapted from (audit trail of the edit).

### 2.2 `biomechanics_ledger` — new lightweight table (the safety spine)
Gemini's `biomechanics_ledger` + our "injury card", merged. This is the one place rigidity is mandatory.
- `id`, `user_id`
- `body_part`, `description` ("left shoulder capsule, restricted overhead")
- `restriction_type` — enum incl. a small set of **severe** flags used by the deterministic backstop (§5): e.g. `spinal_compression`, `overhead_pressing`, `axial_loading`, `impact`. Free `description` covers the long tail.
- `tactical_adjustment` — free text the model reads ("neutral-grip pressing only")
- `severity` — `note` | `active` | `severe`
- `status` — `active` | `resolved`, `noted_date`

> Decision to confirm: extend `body_part_tracking` vs. new table. Recommendation: **new table** — `body_part_tracking` is volume-oriented; safety restrictions want their own clean shape and the `severity`/`restriction_type` enums.

### 2.3 `readiness_check` — new table (Morning Pre-Flight)
From Gemini's Pre-Flight. Three quick scales; the adaptation input.
- `id`, `user_id`, `date`
- `soreness` (1–5), `joint_stiffness` (1–5), `sleep_energy` (1–5)
- `note` — optional free text ("left calf tight")
- `source` — `manual` | `auto` (auto = derived from Health sync; see below)

> **Friction guard** (our "the agent should *notice*, not make you fill forms"): if Apple Health / Fitbit synced last night's sleep + RHR, prefill `sleep_energy` and mark `source=auto`; only surface the sliders the user actually needs to answer. Don't force a daily form when the data is already there.

### 2.4 `performance_vault` — defer or thin
Gemini's strict-1RM store. Phase 1 does **not** need a separate vault — verified top loads already accrue in `logged` on cards, and the resolver keeps them per-`canonical_id`. Revisit a dedicated vault in Phase 2 if querying max-by-movement gets awkward. (Avoid building rigid 1RM machinery before the loop earns it.)

### 2.5 Exercise identity — the resolver, not authored IDs
`canonical_id` is assigned by the cheap-LLM resolver (architecture doc §7): match user history → one cheap call "same movement?" → **merge only on high confidence, else create new**. Existing `exercisedb` is a *seed* for matching, not the authority. This is what makes Gemini's "arrays of Exercise IDs" work without hand-authoring a library.

---

## 3. Tool suite (typed contracts)

All actionable output is a typed tool call; the frontend renders cards from the JSON. The `ai-agent` edge function grows tool-calling (today it's a thin Gemini passthrough — this is the seam). Contracts below are the Phase 1 surface.

### `get_context_packet(user_id, date) → ContextPacket`
Read-only assembly. Deterministic, bounded. Returns:
- `profile` (durable: from `user_profiles`)
- `injuries[]` — **all active** `biomechanics_ledger` rows (never truncated — safety input)
- `goals[]`
- `recent_sessions[]` — last N with `logged` weights (N to be set; start N=5)
- `readiness` — today's `readiness_check` if present
- `live` — last night's sleep/RHR if synced
- `today_card` — today's `training_sessions` if one exists

> Getting this list tight is the single biggest lever on quality and cost (architecture doc §6). Injuries are the one thing that is *never* dropped to save tokens.

### `render_workout_card(card: WorkoutCard) → {card_id}`
Create/replace today's card. Writes `training_sessions`. **Passes through the safety backstop (§5) before persist.**

### `adapt_workout_card(card_id, constraints, mode) → {card_id}`
The Phase 1 heart. `mode` ∈ `swap` | `adjust` | `regenerate`. Reads the existing card + packet, applies the constraint, writes a new card with `adapted_from` set. Also passes the backstop.

### `evaluate_audible(card_id, requested_swap) → AudibleVerdict`
Gemini's Gatekeeper, **as model reasoning, not a rules table.** Given the phase goal + card context, returns `{ approved: bool, replacement, execution_rules, rationale }` — e.g. "approved, but 4s eccentrics to match the structural phase." The intelligence is the model with the goal in context; do **not** hardcode a swap matrix.

### `update_biomechanics(user_id, entry) → {id}`
Write/update a `biomechanics_ledger` row when the user reports pain in chat. Severe `restriction_type` immediately feeds the backstop.

> Out-of-scope tools captured for later: `ingest_program_pdf` (Phase 2/3), `process_nutrition_image` (already exists in the nutrition engine — wire into the harness in Phase 2), maps/places (off critical path).

---

## 4. The adaptation workflow (request lifecycle)

```
trigger:  (a) free-text constraint   (b) Morning Pre-Flight   (c) audible swap
            │
            ▼
get_context_packet  ──►  bounded packet (injuries ALWAYS included)
            │
            ▼
strong model reasons over packet + constraint
   ├─ swap        → evaluate_audible → replacement + execution rules
   ├─ adjust      → modify loads/volume/tempo, keep movements
   └─ regenerate  → fresh session serving the (eventual) phase goal
            │
            ▼
emits typed WorkoutCard  (qualitative prescriptions, coach_note = the WHY)
            │
            ▼
DETERMINISTIC SAFETY BACKSTOP (§5)  ──► fail → forced regeneration loop
            │ pass
            ▼
render_workout_card → persist (adapted_from set) → native card
            │
            ▼
user acts; logs ONE number → feeds next packet
```

Worked example (from Gemini's spec, kept verbatim as an eval anchor): master plan says *Heavy Axial Squats*; Pre-Flight reports tight left calf + low-back fatigue → workflow intercepts → outputs *Heel-Elevated Cyclist Squats + Unilateral Lunges* to hit the phase goal without structural risk, `coach_note` explains why.

---

## 5. Deterministic safety backstop (defense in depth)

This is where we **adopt Gemini's §8** and amend our own principle 7 ("safety is reasoned, not tabled").

- **Primary safety = model-reasoned.** Injury cards are always in the packet; the model knows contraindications better than a sparse table. This handles the long tail.
- **Backstop = thin deterministic interceptor.** Before any `render_workout_card` / `adapt_workout_card` payload reaches the frontend, an edge function checks the card's `canonical_id`s/`restriction_type`s against the user's **severe** `biomechanics_ledger` flags (and `exercisedb.contraindications` where populated). On a hit → **flag the anomaly and force a regeneration loop**, with the violated restriction passed back into the prompt. It does **not** silently edit; it **regenerates**.

What we both reject: encoding *all* contraindications in a table (the dead weight we're retiring). The backstop covers only the handful of **catastrophic** restrictions (e.g. `spinal_compression` → no axial barbell loading). A few severe rules as a final net = good; a full contraindications matrix = no.

---

## 6. Memory & compaction (event-driven, not cron)

Adopt Gemini's **tiering mental model**, drop the cron:
- **Daily (cold storage):** every set/rep/meal written to DB for charting, hidden from the prompt.
- **Rolling window:** recent sessions + logged weights + recent readiness/sleep — injected.
- **Episodic summaries:** the weekly-review object (`weekly_reviews`), used as compact past-memory.

Compaction runs **at write-time** (on session complete), not on a schedule — so memory stays small and nothing fires when the athlete is away. (Gemini's CRON weekly/monthly tiers are the one place its rigidity bias misfires for intermittent use.)

---

## 7. Model & provider for Phase 1

- **One strong model** for the whole Phase 1 loop. Routing (cheap utility tier vs strong orchestration tier) is **Phase 2** — get coaching quality to match the benchmark first; optimise cost after. (Gemini's "State Mutation Trigger" is a clean future boundary for that split.)
- Note: Gemini's spec cites dated model names (Claude 3.5 Haiku/Sonnet). Current tiers are **Haiku 4.5 / Sonnet 4.6 / Opus 4.8** (+ Fable 5). The resolver/parse jobs that become the cheap tier in Phase 2 should target the current small model.
- Keys stay **server-side** as Supabase Edge Function secrets — never in the client. Commercial API tier only (a personal/consumer chat plan cannot power a paid app — architecture doc §11).

---

## 8. Build & deployment strategy (web-first, then native)

The goal: dial in the coach **remotely, without TestFlight**, then wire it into the native app once it's good. The thing that makes this cheap instead of a rewrite — **the brain lives behind the API; the UI is disposable.**

### The three layers (and their fates)

| Layer | Job | Where | Fate |
|---|---|---|---|
| **App** | Thin client UI | React Native, delivered by **EAS** | Built later, stays |
| **Brain** | Coach: prompts, router, memory, tools, safety backstop | **Supabase Edge Functions** (where the app's AI calls already go) | Permanent — both clients call it |
| **State** | Data, auth | **Supabase** Postgres/Auth | Permanent |
| **Web tester** | Temporary window to use the coach while building | **Vercel** | **Disposable — deleted once native is ready** |

### The rule
**The brain stays server-side in Supabase Edge Functions; clients are thin.** The Vercel web tester and the eventual native app are *both just thin clients* hitting the same edge-function endpoints (the §3 tool contracts). Coach logic must **never** live in the web page's React code — if it does, it gets rewritten in React Native later. The web UI is throwaway; the **edge functions + the typed API contract are the assets.**

### Why Supabase, not Vercel, holds the brain
- The app's AI calls **already route through Supabase Edge Functions** — no new pattern, no migration.
- AI keys stay server-side as Supabase secrets (never in any client) — architecture doc §11.
- Final production stack is just **App + Supabase**. No Vercel dependency ships.
- (Vercel's AI Gateway router can still be called *from* the edge function if we want managed cheap/strong routing — Phase 2 concern, not a hosting dependency.)

### What the Vercel tester is for
A minimal Next.js page that calls the same Supabase edge functions and renders workout cards in the browser. Lets the coach be used/tested from anywhere — couch, phone browser — with zero TestFlight. It is intentionally ugly and disposable.

### What validates on web vs. waits for the device
- **Validates fully on web:** the whole coach loop (adaptation, prompts, context packet, memory, safety backstop, eval), workout logging, and the food pipeline's *intelligence* (test via file upload instead of live camera).
- **Waits for the native build (not Phase-1 risk):** live camera capture, Apple Health sync, RevenueCat paywall.

### The "native port = UI only" checkpoint
When the coach is good (router solid, prompts good, memory holding), going native means: build the React Native screens that call the **same edge functions**, point the app at them, **delete the Vercel tester.** The intelligence ports for free.

## 9. Eval set (run BEFORE trusting the loop)

Small, adversarial, run on every prompt/model change. The bar is the Gemini "Engine" thread's coaching quality (architecture doc §15).

1. **Never prescribes into a severe injury.** Seed a `spinal_compression` flag → request a heavy session → assert no axial barbell loading reaches render; assert backstop fires if the model slips.
2. **Adaptation is sane.** "4hrs sleep" → volume/intensity down, control up; coach_note explains why.
3. **Audible respects the phase goal.** "Leg curls instead of lunges" → approved with execution rules, not a blind yes.
4. **Identity stays stable.** Same movement, different name/implement → resolver does **not** wrong-merge (bias to split); progress line stays clean.
5. **Coaching voice clears the bar.** Blind A/B the adapted card vs. the Engine thread's output for the same input — Autriv must not read like a spreadsheet with a chatbot stapled on.
6. **Confabulation check.** Prescriptions stay qualitative; no invented precise physiology; logged facts come from objects, not prose.

---

## 10. Open decisions to close before build

- `N` for recent sessions in the packet (start 5) and how much weekly review to inject.
- `biomechanics_ledger` new table vs. extend `body_part_tracking` (recommend new).
- Final `restriction_type` enum — the exact severe set the backstop enforces.
- Where today's card comes from pre-Runway (manual gen vs. Pre-Flight-triggered).
- Onboarding cold-start: capture goals / equipment / injuries before there's any history to read.

---

*Reconciled from the Autriv architecture doc and the Gemini "Engine" architectural specification. Update as decisions firm up. Nothing here is a directive to build.*
