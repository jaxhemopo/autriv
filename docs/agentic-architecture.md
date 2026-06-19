# Autriv → Agentic Coach: Architecture Plan

Status: **brainstorm captured / pre-implementation.** This is a thinking document, not a spec to build from yet. It records the direction agreed in planning so a future session (including a remote one) has the full context. Nothing here should be built without an explicit go-ahead.

Working rename under consideration: **Mauri**.

---

## 1. The vision in one paragraph

Autriv stops being an app that runs workouts through static programs and generator scripts, and becomes a **context-aware coach**: a strong LLM reasons over a small, curated slice of the user's real situation (goals, recent training, logged weights, injuries, last night's sleep) and produces **objects** — a workout card, a goal, an injury card — that the app renders and the user acts on. The conversation is disposable; the objects persist. The structured Supabase database stays the source of truth; the model reads and writes it through tools.

The north-star experience already exists as a prototype: a single Gemini thread where the user describes their day, shares Fitbit stats, and gets genuinely good, adaptive sessions back ("only 4 hours sleep — let's tone today down"). The job is to turn that one thread into something **persistent, safe, and attentive**.

**Framing: Autriv is a pre-built agent harness for training.** The LLM is a swappable engine; the product is everything wired *around* it — the tools, the structured objects, the memory/context assembly, the guardrails, and the integrations (health data, video, maps, and Autriv's existing nutrition engine). That scaffolding is what turns a generic model into a great *fitness* coach — and it's the moat: anyone can call a model, but not the wired-up ecosystem or the structured per-athlete history that accrues. Every hand-built Gemini thread is a worse, amnesiac version of what Autriv ships pre-assembled. Stay focused on the athlete / serious-trainer wedge first; the harness is extensible to adjacent verticals (rehab, general fitness, client rosters) later, but a focused harness that's excellent beats a generic one that's thin.

## 2. Why now / what changes

The old approach (a hand-built library of workouts + generators producing plans through scripts) is being retired. A strong model composes better, more personal sessions from live context than a static program can — including better movement quality, stabilising work, and mobility/rehab that the existing database doesn't cover well. So the generators and the pre-built workout library become **dead weight**, and the intelligence moves to the LLM layer.

What we keep is the *structured spine*: the user's own objects (their history, injuries, goals) in Postgres. What we drop is the authored content (program library, generator scripts) and the idea that exercise selection must come from our database.

## 3. Core principles

1. **Structured surfaces for DOING, conversation for CHANGING.** The model edits objects; it does not hold the plan in a chat transcript.
2. **Every action lands as a typed object.** Agents may reason freely, but output is always a schema — workout card, goal, injury card, review. Free reasoning, constrained landing.
3. **The card is the product.** A workout is a persistent, re-surfaceable card — never buried in chat scroll. This is the wedge over "just use a Gemini thread."
4. **Store a lot, inject a little.** Memory lives in the database; each model call sees only a small, high-signal context packet. (Long context degrades quality — keep each call lean.)
5. **The database builds itself.** Exercises, aliases, and video links accrue from use, not from authoring.
6. **Keep it basic.** The writing is the value. Minimal logging, minimal UI, qualitative prescriptions.
7. **Safety is reasoned, not tabled.** Injury handling comes from injury cards in context + the model's own knowledge, not from a (sparsely filled) contraindications column.

## 4. The spine (request lifecycle)

```
rich structured memory (Postgres)
        │  assemble small, bounded context packet
        ▼
   model reasons  ── routed: cheap model for parse/classify/resolve,
        │             strong model for session writing & re-planning
        ▼
   emits a typed OBJECT (workout card / goal / injury card / review)
        │  tool writes it to Supabase
        ▼
   app renders the object (persistent card)
        │  user acts; logs one number at the end
        ▼
   object + log feed back into memory  → next call's context
```

## 5. Objects (first-cut schemas — strawman)

Deliberately basic. These map closely onto existing tables (see §10).

### Workout card (hero object)
- `when`, `type` (`strength` | `mobility` | `rehab-prehab` | `conditioning-running`), `title`
- `coach_note` — one line of *why* ("4hrs sleep, dialing back, prioritise control")
- `exercises[]` — list of exercise entries
- `status` — `planned` | `done` | `skipped`

### Exercise entry (lives on the card)
- `name` + `canonical_id` (assigned by the resolver, §7)
- `prescription` — free text / range + cues ("3×8–10, 15–20kg, 3s eccentric, control over load"). Qualitative by design; not a precise number.
- `video_link` — resolved & cached lazily (§8); optional, never blocks the card
- `logged` — the single thing the user reports: top/heaviest weight (+ optional "felt easy/hard"). **Logged only on the card; prescribed is not shown back.**

### Injury / niggle card
- `body_part`, `description` ("right shoulder, tweaky overhead"), `status` (`active` | `resolved`), `noted_date`
- This is the safety input to the agent's context.

### Goal
- `text` + loose `horizon` ("build pressing without the shoulder flaring — this block")

### Weekly review + outlook (the Sunday object)
- `last_week` — what happened + how it felt + trend (incl. progress call-outs, e.g. "shoulder press 18, up from 16")
- `next_week` — outlook + goals
- Doubles as the compact past+future memory injected into context.

## 6. Context packet (assembled fresh per interaction)

A bounded rear-view + windscreen. Nothing more.

- **Durable** → profile, active injury cards, current goals
- **Past (bounded)** → last-week review + last ~N sessions with logged weights
- **Future (bounded)** → this week's outlook + today's card if one exists
- **Live** → last night's sleep / recovery if it synced (Apple Health / Fitbit)

Getting this list *tight* matters more than model choice — it's the single biggest lever on quality and cost. Progress comparisons ("up from 16") are derived from the logged-weight history in this packet, which is why the resolver (§7) must keep exercise identity stable.

## 7. Exercise identity resolver

The one piece of "registry" we can't escape — but it's **emergent, not authored**, and it's a **cheap-LLM job, biased toward splitting**.

Flow when the agent emits an exercise:
1. Check the user's existing exercise history for an obvious/exact match → use it.
2. If no clear match, **one cheap-model call**: "is this the same movement as any of these, just a different name?"
3. Merge **only on high confidence**; when unsure, **create a new entry**. (A duplicate is harmless; a wrong merge corrupts weight history — the failure we most want to avoid.)
4. Save the alias so it never has to ask again.

This resolver underpins progress tracking *and* the video library — both hang off the stable `canonical_id`.

## 8. Video link pipeline (secondary polish, off the critical path)

Most exercises the agent invents won't pre-exist, so links resolve **on demand + cache**:

- **Cache-first** → if the canonical exercise already has a link, use it instantly.
- **On miss** → search for candidates, then let the **cheap LLM pick** the best ("short, clear form demo, reputable channel — not a 20-min essay or a vlog").
- **Cache the result** on the canonical exercise entry → the first user to hit a movement resolves it for everyone. The video library **builds itself** across the user base.
- **Never block the card.** The card renders from the writing alone; videos attach in the background or on tap. If the pipeline is down, workouts are unaffected.
- Add a tiny "wrong video?" re-resolve to handle the inevitable bad pick.

Risk: auto-picked video quality is the weakest part of the system. Mitigations: cheap-LLM candidate selection, caching (fix once), re-resolve button. Treat video as polish, not core — the bar is "the writing is enough."

## 9. Memory, reviews & proactivity

- **Memory is a curated database, not a growing transcript.** Durable facts (profile, injury cards, goals), a rolling window (recent sessions + weights, recent sleep/load), and episodic summaries (the review objects).
- **Compaction happens at write-time, not on a schedule.** Each completed workout incrementally updates rolling state, so memory stays small without any cron.
- **Reviews are on-demand, not automatic.** A gentle Sunday prompt — "want to look back at your week and set up next week?" — that rolls the recap into next week's goals/outlook. If the user has been away, nothing fires pointlessly. (Intermittent use is expected and fine.)
- **Proactivity = in-session attentiveness, not background jobs.** The agent should *notice* — from what the user says ("didn't sleep") and what it sees (synced Fitbit) — and speak up within the interaction, rather than the user having to explicitly ask for a change. The trigger is the user showing up, not a timer. Recovery/sleep data is pulled at session start and handed to the agent as context.

## 10. Mapping onto the current codebase

This is a **re-aiming**, not a rebuild. Most of the spine already exists:

| Concept | Existing asset |
|---|---|
| Workout card | `training_sessions` (exercises jsonb), `user_created_workouts` |
| Durable state | `user_profiles`, `body_part_tracking` |
| Injury cards | new lightweight table (or extend `body_part_tracking`) |
| Review + outlook | `weekly_reviews` (jsonb snapshots + analysis) |
| Proto-agent | `SundayStrategistService` (already scheduled weekly review) |
| Agent endpoint | `ai-agent` edge function (currently a thin Gemini passthrough, **no tool-calling yet** — this is the seam to grow) |
| Rate limiting / cost control | `usage_limits` |
| Guardrails (in flight) | `security/prompt-injection-ai-agent`, `security/ai-rate-limit`, `security/edge-model-allowlist` branches |
| Health data | `AppleHealthService` |

**Retired:** the program library (`data/foundationProgram`, `aestheticProgram`, `performanceProgram`) and the generator services (`WorkoutGenerationService`, etc.) — kept only as deterministic fallback during transition, then removed.

## 11. Model routing & provider

- **Routing:** cheap/fast model for parsing, classification, and the exercise resolver (~most calls); strong model for session writing and weekly re-planning (the reasoning-heavy minority). Reported savings from this split are large with negligible quality loss on the easy majority. Phase-two concern, not phase one.
- **No RAG.** We're using the LLM's own training knowledge as the methodology, so a proprietary vector store would be a worse, redundant copy. The only retrieval is structured lookups from the user's own objects. (Revisit only if we ever enforce a proprietary "Autriv method" — and even then as a prompt/policy, not a vector DB.)
- **Provider is a separable decision.** The architecture is vendor-agnostic. Keys stay server-side as Supabase Edge Function secrets (as the codebase already does) — never in the client.
- **Licensing caveat (MiniMax & any consumer plan):** a personal/consumer chat subscription generally cannot power a commercial app — you need **API access** (a separate, usage-billed product), and Autriv is a commercial product (App Store, paid subscriptions via RevenueCat). MiniMax markets a separate **API platform** with its own commercial terms and a distinct commercial-use tier; "no enterprise/commercial use" language on a personal plan almost certainly applies regardless of how the use is framed (e.g. "trainer use for clients"). Powering a paid product's backend is commercial use. Use a proper commercial API tier (MiniMax's API platform, or Anthropic/OpenAI/Google), not a personal subscription. *Not legal advice — confirm against the current terms.*

## 12. Non-negotiables (where coaching apps get burned)

- Safety in the loop: injury cards always in context; never prescribe into an active injury. The model knows this better than a sparse table does — but verify it behaves.
- A small **eval set** early: does it ever prescribe into an injury? Does volume/progression stay sane? Are videos roughly right?
- Keep humans/structure in the loop for anything irreversible.
- Don't let the video pipeline or the resolver become a critical path that can break the core card loop.

## 13. Phased path

- **Phase 0 — Tool foundation.** Wrap existing data access as a clean, typed tool API over Supabase (read context, write objects). No behaviour change. Generators remain as fallback.
- **Phase 1 — Adaptation workflow (highest ROI).** "Bad sleep / tight hips / only 30 min / shoulder's tweaked" → a routed workflow that reads today's card + constraints and edits it (swap, adjust, regenerate). Constrained, safe, demoable — this alone delivers the "real coach" feeling and the persistent card.
- **Phase 2 — Conversational layer + routing.** Open chat that edits objects through tools; introduce cheap/strong routing; upgrade SundayStrategist into on-demand review + next-week outlook.
- **Phase 3 — Proactive attentiveness.** Agent notices and speaks up in-session (sleep, missed sessions, trends), grounded in the context packet and health data.

## 14. Open questions / next decisions

- Exact field list of the **context packet** (what `N` is for recent sessions; how much of the review to inject).
- Final **object schemas** and whether injury cards extend `body_part_tracking` or get their own table.
- Tool contracts for Phase 0 (names, params, return shapes).
- Which concrete models for the cheap vs strong tiers, and the commercial API decision (see §11).
- Onboarding: cold-start still needs goals / equipment / injuries captured up front before the agent has any history to read.

---

## 15. Benchmark vs. the Gemini thread ("Engine")

The north-star prototype is a real, ongoing Gemini thread (titled *Engine*, on a Flash-class model) that has been coaching a pro athlete for weeks. It is simultaneously the **spec** (proof the coaching works) and the **benchmark** (the quality bar to clear). Every Phase-1 decision should be checkable against: *does this keep what's good and fix a real gap?*

### Keep — replicate, don't reinvent
- **Adaptive programming from messy life input.** Opening message was, in effect: "4 days post-game, 2 days drinking, family rest, need to look pumped for a meeting tomorrow" → it just adjusts. That is the magic.
- **Knowledge-driven exercise selection** that beats the old authored library (movement quality, stabilising, rehab/prehab). Proof the model's own knowledge > a curated DB.
- **Multi-modal** — counts walks, steps, speed/field work and recovery as real training, not just lifts.
- **Directive, present-tense coaching voice** with accountability ("get your soleus stretches done tonight, let's load tomorrow").

### Just OK — because prose is hiding a limitation
- **Audit trail with no datastore underneath.** "Based strictly on our tracking history" is the model re-reading its own earlier text — only as good as what's still in context. Over a long thread it degrades.
- **Confabulated precision.** Physiological dressing and exact details ("lower systemic cortisol," precise step routes) that may be post-hoc. Narration is doubling as the record, and that drifts.
- **Conversational logging** — weights reported in prose, easy to lose, impossible to chart.
- **Identity drift** — same movement under different names/implements never reconciled, so "progress" is a story, not a line.
- **Trapped in scroll** — the plan exists but must be hunted for or re-requested. (The original pain point.)

### Autriv wins — and it's exactly the "Just OK" list, fixed by objects
- **Persistent, re-surfaceable cards** instead of scroll — the single biggest difference.
- **Ground truth vs voice, separated** — logged facts are objects; the model narrates over them. Kills confabulation/drift. The card can't lie.
- **Durable memory** — store everything, inject the current window. Beats context-window amnesia; turns "18, up from 16" into data, not a sentence it might forget.
- **One-tap logging + implement-aware resolver** — clean progression lines per movement.
- **In-session attentiveness + surfacing** — can nudge, re-surface today's card, notice bad sleep. A thread only reacts when typed at.
- **Scales past one athlete** — structured data works for the athlete *and* for a trainer's clients.

### The risk to protect against
Autriv's coaching is only as good as the model behind the API **plus** the context packet. The thread is a high bar — fluid, knowledgeable, alive. Over-structure everything into forms and feed a too-cheap model a too-thin context, and Autriv could program *worse* than the free thread. Target isn't "add structure" — it's **"match the thread's coaching quality, then add the structure it can't have."** Keep the conversation layer genuinely good; don't ship a workout spreadsheet with a chatbot stapled on.

## 16. Location / maps as a future tool

Just another tool in the harness — the agent calls a places lookup (Apple MapKit / Google Places) *only when context demands it* (no equipment, travelling, "where can I…"): a park with pull-up bars nearby, a day-pass gym for a session that needs a cable, the nearest track / pool / physio, or a post-session food option. Results land as a small structured suggestion (a card with a map link), never a wall of chat.

Rules:
- **Secondary polish, off the critical path** — same status as the video pipeline. Not Phase 1. Never block the core card loop.
- **Location is opt-in and on-demand.** "Near me now" only when asked or clearly warranted. No background location, no stored location history. This is a trust line.
- **Watch the "grab a Y" edge** — recommending specific businesses is helpful until it feels like ads. Keep it genuinely useful; if ever monetised via partners, be transparent.

**Cross-domain payoff:** "grab X nearby" is the first moment Autriv's two halves talk to each other — it pulls the mature **nutrition engine + food database** into a *training* moment ("heavy lower session done, you're under on protein today — grab X on the way home"). The agent harness is the connective tissue between the nutrition and training sides that today sit as separate tabs — something neither a single-purpose app nor a Gemini thread can do.

---

*Captured from a planning conversation. Update as decisions firm up.*
