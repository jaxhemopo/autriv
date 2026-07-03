# Coach Memory Map — Design

**Status:** design for review. Nothing applied to prod, nothing committed. Draft DDL lives in `supabase/draft_migrations/` (NOT `supabase/migrations/` — kept out of the apply path until Jax approves).
**Companion docs:** `agentic-architecture.md` (vision), `phase-1-spec.md` (adaptation workflow), `onboarding-context-capture.md` (B-003), `HANDOFF.md`.
**Prime directive:** *store a lot, inject a little.* The DB is the memory; each call sees a bounded, high-signal packet.

---

## 1. What already exists (this doc extends, never duplicates)

`assembleContextPacket` (`_shared/coach.ts`) already injects, per call:

| Block | Source | State |
|---|---|---|
| profile + training_profile | `user_profiles` (+ B-003 columns) | ✅ live |
| injuries + safety_hints | `biomechanics_ledger` (never truncated) | ✅ live |
| goals (+ weeks_remaining) | profile.goal + `agent_goals` | ✅ live |
| recent_sessions (N=5, trimmed) | `agent_workout_cards` | ✅ live |
| today_cards / today_card | `agent_workout_cards` | ✅ live |
| program (split, today_focus) | `agent_program_state` | ✅ live |
| readiness | `readiness_check` | ✅ live |
| nutrition_summary | `meal_history` + `nutrition_targets` (aggregates only) | ✅ live |
| live (sleep/HR) | Apple Health | ⬜ stubbed null |

Cost telemetry: `coach_usage_log` (+ archive, cron, MVs, budget alerts) with exact `estimated_cost_usd` per call. Model routing: DeepSeek primary, Gemini Flash-Lite for resolver.

**The four gaps this design closes:**

1. **No semantic memory.** Facts the coach learns in conversation ("plays club rugby Saturdays", "travels for away games", "hates burpees", "two young kids, mornings only") evaporate at end of thread. This is the biggest quality gap vs the Engine thread.
2. **No episodic memory in the packet.** `weekly_reviews` exists but is never injected; the coach has a 5-card rear-view and nothing before it.
3. **Expensive progression reasoning.** The model re-derives "up from 16" from raw card JSON every call. Derived per-exercise state is cheaper and more reliable.
4. **No shared exercise catalog.** `canonical_id` is a per-user UUID; demo links can't be cached across users; `exercisedb` is empty in prod and effectively retired.

---

## 2. The memory map — five tiers

```
TIER 0  IDENTITY      user_profiles (+ B-003 cols), nutrition_targets
        who they are  → packet: profile, training_profile          ~150 tok

TIER 1  DURABLE       biomechanics_ledger, agent_goals, agent_program_state,
        constraints   agent_coach_memories (NEW)
        & context     → packet: injuries, goals, program, memories ~700 tok

TIER 2  DERIVED       agent_exercise_state (NEW, write-time maintained)
        rolling state → packet: exercise_state (top ~12)           ~300 tok

TIER 3  EPISODIC      agent_episodes (NEW, week rows + month rollups)
        the story     → packet: last_week + last_month             ~250 tok

TIER 4  RECENT/LIVE   agent_workout_cards (N=5), readiness_check,
        the window    meal_history aggregates, health sync
                      → packet: recent_sessions, today_cards,
                        readiness, nutrition_summary, live        ~1400 tok
```

Target packet budget: **≤ 3.2K tokens** total (today's packet runs 2–4K; the three new blocks add ~600 and are offset by trimming — see §7). At DeepSeek input pricing, a 3.2K-token packet costs **$0.000864/call** — packet size is a quality lever far more than a cost one, which is exactly why each tier is bounded.

### 2.1 Design rules

- **Every tier has a hard cap.** Memories: 12 injected. Exercise state: 12 movements. Episodes: 1. Recent: 5. No tier can grow the packet unboundedly.
- **Write-time compaction, no crons** (architecture §9). Completed cards update `agent_exercise_state` in the same transaction path as `saveCardWithSafety`. Week rollover writes an episode lazily — on the first interaction of a new week, not on a Sunday timer.
- **Memories are typed objects, not transcript.** The coach calls a `remember` tool; free reasoning, constrained landing — same pattern as cards.
- **Deletion is a first-class op.** Users can view and delete any memory (trust line, and App Store review will look for it).

---

## 3. Semantic memory — `agent_coach_memories` (NEW)

The durable, qualitative layer. One row = one fact worth knowing next month.

```
agent_coach_memories
  id              uuid pk
  user_id         uuid → auth.users
  category        text CHECK (lifestyle | schedule | preference | history |
                              equipment | motivation | constraint)
  content         text        -- ONE sentence, ≤200 chars, model-written
  salience        smallint    -- 1..5, model-assigned, decays (see hygiene)
  source          text CHECK (onboarding | conversation | inferred | user_edit)
  status          text CHECK (active | archived)
  last_affirmed_at timestamptz -- bumped when re-mentioned or re-used
  created_at / updated_at
```

**Write path — a new `remember` coach tool** (alongside write_card/adapt_card/etc.):

```
remember({ category, content, salience })      → insert
revise_memory({ id, content?, status? })       → update/archive
```

System-prompt rule: *"When the athlete tells you something that will still matter in a month — schedule, lifestyle, equipment change, a strong preference, sport context — call `remember`. One sentence. Do not store session details (cards already do), numbers (exercise state does), or anything they'd be surprised to see written down."* The last clause is the privacy guardrail: no health-adjacent inferences, no relationship details beyond logistics.

**Injection:** top 12 by `(salience desc, last_affirmed_at desc)`, `status='active'`, rendered as a flat bullet list. ~15–25 tok each → ≤300 tok worst case.

**Hygiene (bounded by construction):**
- Hard cap **40 active rows/user**. At 41, the write path auto-archives the lowest-salience, oldest row. No cleanup job needed.
- Cheap-model **dedupe check at write time**: before insert, one Flash-Lite call comparing the candidate against the 40 existing `content` strings ("same fact?") — same pattern and model as the exercise resolver. On match → bump `last_affirmed_at` + salience instead of inserting.
- **Decay at read time, not write time:** memories with `last_affirmed_at` > 120 days old rank as if salience −1. No mutation, fully deterministic, testable as a pure function.

**UI:** a "What your coach remembers" list in ProfileScreen — view, edit, delete. This is also the App-Store-facing privacy story.

## 4. Derived state — `agent_exercise_state` (NEW)

Kills the "re-derive progress from raw JSON every call" waste and makes "18, up from 16" a lookup, not an inference.

```
agent_exercise_state
  user_id       uuid → auth.users
  canonical_id  uuid           -- pk (user_id, canonical_id)
  display_name  text           -- last-seen name for this movement
  last_logged   jsonb          -- e.g. {"top_weight": 18, "reps": 8, "felt": "easy"}
  prev_logged   jsonb          -- the one before (enables the "up from" line)
  best_logged   jsonb          -- heaviest ever, with date
  sessions_count int
  last_seen_date date
  updated_at    timestamptz
```

**Write path:** maintained inside the existing card-completion flow (where a card flips to `done` with logged data) — same request, no cron. Pure helper `foldLoggedIntoState(prev, logged)` in `_shared/`, unit-tested like `cost.ts`/`safety.ts`.

**Injection:** top 12 by `last_seen_date desc`, one line each:
`Incline DB press — last 18kg×8 (up from 16), best 20kg, 14 sessions`
~300 tok. With this block, `recent_sessions` can eventually drop the `logged` fields entirely (further trim, later ticket).

**Backfill:** one-off script folds existing `agent_workout_cards` history through the same pure helper. Idempotent, run per-user on first packet assembly if state is empty (lazy backfill — no migration data pass).

## 5. Episodic memory — `agent_episodes` (NEW): week + month layers

The compact story-so-far, at two zoom levels. The packet's rear-view becomes a telescope: **5 raw cards (this week, full detail) → last-week episode (condensed) → last-month rollup (ultra-condensed)**. Each layer is roughly 4× the time span at a fraction of the tokens — bounded and layered like human memory.

```
agent_episodes
  id           uuid pk
  user_id      uuid → auth.users
  period_type  text CHECK (week | month)
  period_start date / period_end date   -- unique (user_id, period_type, period_start)
  summary      text    -- week ≤600 chars / month ≤400 chars (see below)
  outlook      text    -- ≤300 chars: intent for the next period (week rows only)
  stats        jsonb   -- {sessions_done, sessions_planned, types:{...}} (computed, not model-written)
  created_at
```

**Weekly write path — lazy, event-driven (architecture §9):** on the first coach interaction of a new week (`week_anchor_date` math already exists in `context_date_math.ts`), if last week has ≥1 card and no week row → one cheap-model call summarizes last week's cards + readiness into `summary` (what happened + how it felt + trend, e.g. *"3 of 4 sessions done, upper strength trending up (incline press 18→20), right hamstring tight all week, skipped Friday conditioning — travel"*), carries `outlook` forward from program state. If the user was away, nothing fires.

**Monthly write path — summary of summaries:** on the first interaction of a new calendar month, if last month has ≥1 week row and no month row → one cheap-model call compresses that month's **week summaries** (not raw cards — input is already 4–5 × 600 chars) into a ≤400-char rollup: trajectory, standout progress, recurring issues, adherence pattern. E.g. *"June: 14/17 sessions across 4 weeks. Strength up across the board (press +4kg, trap-bar +10kg). Hamstring niggle weeks 2–3, resolved. Adherence dips on travel weeks."* `stats` is the arithmetic rollup of the week rows' stats — computed in code, never model-written, so the numbers can't drift.

**Compression ladder (why nothing unbounded ever enters the packet):**

```
cards (raw jsonb) ──▶ week summary (≤600 chars) ──▶ month rollup (≤400 chars)
   ~1400 tok/wk            ~150 tok                     ~100 tok
```

Older months simply age out of the packet (only the most recent month row is injected) but stay in the table — a future "season review" or trainer-facing history view reads them for free. `weekly_reviews` / SundayStrategist stays untouched as the legacy UI surface; `agent_episodes` is the agent-owned compact form (they can converge later).

**Injection:** most recent week row (~150 tok) + most recent month row (~100 tok). Both null-safe — a new user just has neither block.

## 6. Shared exercise catalog + demo-link pipeline (NEW)

Implements architecture §8 ("the database builds itself") and the ask: *the LLM invents the exercise; we check our cache for a demo video; on a miss we fetch the best short demo link online and cache it for everyone.*

**Stance on the legacy `exercisedb`: retired, not seeded from.** The whole point of the agentic direction is that the LLM's own movement vocabulary beats the authored library — the good exercises it conjures for unique circumstances (a hamstring-safe posterior-chain day, a hotel-room shoulder session) were never going to be in a hand-authored table. Seeding the catalog from `exercisedb` would anchor the vocabulary to the rigid legacy set and import its naming conventions as false "canonical" spellings. The catalog starts **empty** and accrues purely from what the coach actually prescribes. `exercisedb` stays in the schema untouched (production constraint) but nothing new reads it.

### 6.1 `exercise_catalog` — global, cross-user, emergent

```
exercise_catalog
  id              uuid pk
  normalized_name text UNIQUE   -- normalizeName() output, the join key
  display_name    text
  aliases         text[]        -- accrued from resolver matches
  demo_url        text          -- the cached link (YouTube only, v1)
  demo_status     text CHECK (unresolved | resolved | flagged | blocked)
  demo_meta       jsonb         -- {channel, duration_s, title, picked_by_model}
  flag_count      int default 0 -- "wrong video" taps; ≥2 → status 'flagged' → re-resolve
  usage_count     int default 0 -- how many cards reference it (popularity = trust)
  created_at / updated_at
```

**RLS:** SELECT for all authenticated users; INSERT/UPDATE **service-role only** (edge functions). Users never write the shared catalog directly — that's the cache-poisoning guard.

**Relationship to the per-user resolver:** unchanged. `canonical_id` stays per-user (per-user identity protects weight history — phase-1-spec §0). The catalog is keyed by `normalized_name` and consulted *only* for the demo link + alias vocabulary. A wrong catalog match can show a suboptimal video; it can never corrupt an athlete's history. Coupling stays loose by design.

### 6.2 `resolve-exercise-demo` edge function (NEW) — the full pipeline

Invoked **fire-and-forget after `saveCardWithSafety` returns** (the card is already saved and rendering; this never blocks it — architecture §8). Input: `{ card_id, exercises: [{name}] }`.

**Per exercise, four stages:**

**Stage 1 — exact cache hit (free, no model call).**
`normalizeName(name)` → look up `exercise_catalog` by `normalized_name`, then by `aliases @> ARRAY[norm]`. If found with `demo_status='resolved'` → write `video_link` onto the card row's exercise entry (UI-only field, still stripped from packets), bump `usage_count`. Done — this is the steady-state path for ~everything once the catalog warms up.

**Stage 2 — near-match (one Flash-Lite call, only on exact miss).**
Prefilter candidates with `pg_trgm` similarity on `normalized_name` (top ~15, similarity > 0.3), then one cheap-model call: *"Would a form demo of one of these EXISTING movements correctly teach this NEW movement? Same implement and pattern required; a minor variation (stance width, grip, tempo) is acceptable for a demo."* Two outcomes:
- **Match** → reuse that row's `demo_url`, and append the new normalized name to the row's `aliases` — the next athlete who gets this exact phrasing hits Stage 1 for free.
- **No match** → Stage 3.

Note the bias here is the **opposite of the identity resolver**: the resolver splits aggressively because a wrong merge corrupts weight history; the demo matcher merges comfortably because the worst case is a slightly-off video, which is recoverable via the flag flow. Two different jobs, two different biases — kept as two separate prompts on purpose.

**Stage 3 — fetch the best link online (only for a genuinely novel movement).**
1. Insert the catalog row (`demo_status='unresolved'`) first — so a concurrent request for the same movement sees it and skips (poor-man's lock via the `normalized_name` unique constraint; on conflict, back off).
2. **YouTube Data API search** (API, not scraping — reliable, ToS-clean, free quota ≈100 searches/day which is plenty since this fires once per novel movement *globally*): query `"<display name> exercise form"`, `videoDuration=short`, `videoEmbeddable=true`, top 5 results with title/channel/duration.
3. **One Flash-Lite call picks the winner**: *"short, clear form demonstration of exactly this movement, reputable strength/physio channel — not a 20-min essay, not a vlog, not a compilation, not a 'top 10'."* Returns an index or `none`.
4. Winner → `demo_url` + `demo_meta` (`{video_id, channel, duration_s, title, picked_by_model}`), `demo_status='resolved'`. `none` or API failure → row stays `unresolved`; retried on next encounter but throttled to once per 7 days via `updated_at`. The card is already live either way.

**Stage 4 — self-healing (flag flow).**
User long-presses the exercise → "Wrong video?" → `flag_exercise_demo` RPC. At `flag_count ≥ 2`, status flips to `flagged`; next resolution pass pushes the bad `video_id` into `demo_meta.rejected[]` and re-runs Stage 3 excluding everything in `rejected`. Flags reset on successful re-resolve. Quality converges because a fix is global: one athlete's flag fixes the video for the whole user base — same economics as the cache itself.

**Failure economics:** every failure mode degrades to "no play icon" — quota exhausted, API down, model returns `none`, no candidates. The card and the coaching never notice. Cost when everything runs: one API search (free quota) + ≤2 Flash-Lite calls ≈ **$0.0002 per novel movement ever, globally**. Steady state is Stage 1: a single indexed SELECT.

**Client:** exercise card shows a play icon when `video_link` exists; tap opens the link (in-app browser or YouTube); long-press → "Wrong video?". No link, no icon — the writing is enough (§8: video is polish, never critical path).

## 7. Packet integration (changes to `_shared/coach.ts`)

New `ContextPacket` fields, all additive and null-safe like `training_profile`:

```ts
memories: { category: string; content: string }[];        // ≤12, tier 1
exercise_state: {                                          // ≤12, tier 2
  name: string; last: unknown; prev: unknown; best: unknown; sessions: number;
}[];
last_week:  { period: string; summary: string; outlook: string } | null;  // tier 3
last_month: { period: string; summary: string } | null;                   // tier 3
```

Token budget after integration (worst case, fully-populated user):

| Block | Budget |
|---|---|
| profile + training_profile | 150 |
| injuries + safety_hints | 250 |
| goals | 120 |
| **memories (new)** | **300** |
| program | 150 |
| **exercise_state (new)** | **300** |
| **last_week + last_month (new)** | **250** |
| recent_sessions (5) | 700 (drop `logged` once exercise_state ships → −300) |
| today_cards | 400 |
| readiness + live | 60 |
| nutrition_summary | 150 |
| **total** | **~2.8K** ✅ under 3.2K cap |

Guard: extend the existing `prompt_budget` regression test with per-block ceilings so a future change can't silently blow the packet.

## 8. Onboarding v2 → memory map (extends B-003, doesn't replace it)

B-003 (`onboarding-context-capture.md`) stands as written: step 6 form → `user_profiles` columns (migration already exists), step 7 conversational intake. **One upgrade:** step 7's extraction target becomes the memory map, not just profile columns:

- `movement_dislikes`, `motivation_text` → `user_profiles` (as spec'd, packet already reads them).
- Everything else worth keeping ("rugby season ends October", "shift worker", "home gym in the garage but travels 2 weeks/month") → **`agent_coach_memories` rows with `source='onboarding'`**, written by the same extraction call.
- Injury mentions → `biomechanics_ledger` (as spec'd).

This makes the intake question honest: *"anything you want me to know?"* actually persists as coach memory from day one — the difference between "a generic calculation" and a coach that knew you from the first session. The extraction is one cheap-model call with a fixed JSON schema; evaluate against a fixture set (B-003 §9) before trusting it.

Cold-start packet for a brand-new user: profile + training_profile + onboarding memories + empty tiers. The coach's first card is already lifestyle-aware, not template-shaped.

## 9. Cost control & profitability

Telemetry is already strong (`coach_usage_log` + alerts + MVs). What's missing is **enforcement tied to tier** and **degradation instead of refusal**.

### 9.1 Unit economics (DeepSeek primary, current pricing)

| | tokens/turn (in/out) | $/turn | 150 turns/mo | 400 turns/mo |
|---|---|---|---|---|
| coach turn | ~4K / ~600 | $0.0017 | $0.26 | $0.70 |
| + resolver/dedupe (Flash-Lite) | ~1K / ~100 | $0.00014 | $0.02 | $0.06 |
| episode/intake calls | amortized | — | ~$0.01 | ~$0.02 |
| **per active user/month** | | | **~$0.29** | **~$0.78** |

Against a standard fitness-app subscription price, margin is comfortable **if and only if free-tier usage is capped and abuse is bounded** — one scripted user hammering the endpoint matters more than average behavior. Hence:

### 9.2 Tier budgets — extend `usage_limits` (additive columns)

```
usage_limits + coach_turns_today        int default 0
             + coach_cost_month_usd     numeric(8,4) default 0
             + month_anchor             date          -- resets the monthly accumulator
```

Config lives in a tiny new `coach_tier_config` table (not code constants — tunable without redeploy):

```
coach_tier_config (tier text pk, daily_turns int, monthly_cost_cap_usd numeric, model text)
  free:    10/day,  $0.50/mo,  deepseek
  premium: 60/day,  $5.00/mo,  deepseek
```

Enforced in `coach-chat` before the model call (same place the current rate limit lives); the accumulator increments from the same code path that writes `coach_usage_log` — one source of truth for spend.

### 9.3 Degradation ladder (never a dead coach)

1. Under budget → normal.
2. Daily turns hit → coach still *renders* (cards, memory list, program view all work — they're DB reads); chat replies with one templated line + upsell. Structured surfaces for DOING survive the cap by design.
3. Monthly cost cap hit (premium, pathological) → route to Flash-Lite with a trimmed packet (tiers 0–2 only) rather than refuse. Log `degraded=true` in usage log for visibility.
4. Provider outage → existing fallback chain (deepseek → gemini) unchanged.

### 9.4 Cost effects of this design

Every new memory tier **reduces** marginal cost: memories/episode/exercise_state replace raw history the model would otherwise need (or hallucinate around). Write-time compaction costs one Flash-Lite call at capture (~$0.0001) to save re-derivation on every subsequent turn. The catalog amortizes demo resolution globally. The memory map *is* the cost strategy.

## 10. Rollout phases

| Phase | Ships | Depends on |
|---|---|---|
| **M1** | `agent_coach_memories` + `remember`/`revise_memory` tools + packet injection + memory list UI | migration review |
| **M2** | `agent_exercise_state` + fold helper + lazy backfill + packet line; trim `logged` from recent_sessions | M1 patterns |
| **M3** | `agent_episodes` (week + month) + lazy rollover writes + packet blocks | date-math helpers (exist) |
| **M4** | `exercise_catalog` + `resolve-exercise-demo` + client play icon + flag RPC | YouTube API key (Supabase secret) |
| **M5** | Onboarding steps 6/7 (B-003) with intake → memories | M1 |
| **M6** | Tier budgets + degradation ladder | none (parallel-safe) |

Each phase: additive migration → regression harness green (extend persona seeds with memories/episodes) → deploy function → app change last. Order within the app release cycle is Jax's call; M1/M2/M6 are backend-only and invisible until the prompt uses them, so they can ship ahead of the App Store build.

**Eval additions (extend the 985-line harness, don't fork it):**
- Memory: seeded persona with a `schedule` memory ("night shifts") → does the coach schedule around it unprompted?
- Memory hygiene: telling the coach the same fact twice → 1 row, not 2.
- Exercise state: does the card note "up from X" without raw history in the packet?
- Catalog: flagged video → different video after re-resolve.
- Budget: turn 11 on free tier → templated reply, cards still render.

## 11. Open questions for Jax

1. **Memory categories** — is the 7-value CHECK list right for rugby/pro-athlete life (add `travel`? `sport_calendar`?)
2. **Free-tier numbers** — 10 turns/day, $0.50/mo cap: gut-check against what you want the free experience to feel like.
3. **YouTube Data API** vs scraping for demo search: API recommended (reliable, free at this scale, ToS-clean). Need a Google Cloud key as a Supabase secret. OK?
4. ~~Seed the catalog from legacy data?~~ **Decided: no.** The catalog is emergent-only — legacy `exercisedb` stays retired and nothing seeds from it (Jax, 2026-07-02: the LLM's vocabulary for unique circumstances beats the rigid authored set; seeding would anchor to it).
5. **Rename (Mauri):** pure branding at this layer — nothing in this design hard-codes "Autriv" except `EXPO_PUBLIC_APP_NAME`. A rename is a separate app-config + App Store ticket; no schema impact. Park it until the memory work lands?
