# Autriv — Build Tickets (Phase 0 → 1)

Status: **build-ready specs, not yet built.** These are the executable layer under [`phase-1-spec.md`](./phase-1-spec.md). Code only on a feature branch off `main`, with explicit go-ahead. `main` ships to the App Store — never touch it directly.

Locked defaults (from planning): recent-sessions `N = 5`; injuries in a **new** `biomechanics_ledger` table; workout cards in a **new** `agent_workout_cards` table (NOT `training_sessions`); severe `restriction_type` set = `spinal_compression | axial_loading | overhead_pressing | high_impact`.

Phase 0 = the tool foundation: wrap data access as clean, typed edge-function endpoints. **Fully additive — brand-new tables + functions only; nothing existing is altered.** Generators stay as fallback.

**Cutover plan (future, not now):** when the new agentic stack is proven in production, retire the old training tables and generator services. Deleting production tables is destructive — it happens deliberately at changeover, never during the build.

---

## Ticket 0.1 — Migrations (prerequisite)

New migration file in `supabase/migrations/` (ordered, do not edit old ones).

### `biomechanics_ledger`
```sql
create table public.biomechanics_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  body_part text not null,
  description text not null,                 -- free text the model reads
  restriction_type text,                     -- severe set enforced by backstop; null = note only
  tactical_adjustment text,                  -- free text ("neutral-grip pressing only")
  severity text not null default 'active'    -- 'note' | 'active' | 'severe'
    check (severity in ('note','active','severe')),
  status text not null default 'active'      -- 'active' | 'resolved'
    check (status in ('active','resolved')),
  noted_date date not null default current_date,
  created_at timestamptz not null default now()
);
alter table public.biomechanics_ledger enable row level security;
create policy "own rows" on public.biomechanics_ledger
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create index on public.biomechanics_ledger (user_id, status);
```

### `readiness_check`
```sql
create table public.readiness_check (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  date date not null default current_date,
  soreness int check (soreness between 1 and 5),
  joint_stiffness int check (joint_stiffness between 1 and 5),
  sleep_energy int check (sleep_energy between 1 and 5),
  note text,
  source text not null default 'manual' check (source in ('manual','auto')),
  created_at timestamptz not null default now(),
  unique (user_id, date)
);
alter table public.readiness_check enable row level security;
create policy "own rows" on public.readiness_check
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
```

### `agent_workout_cards` — new table (the hero object)
Self-contained; **not** `training_sessions` (which stays untouched until cutover). Columns:
`id, user_id→auth.users, card_date, workout_type, title, coach_note, status (planned|done|skipped), exercises jsonb [{name, canonical_id, prescription, logged, video_link}], adapted_from→self, created_at, updated_at`. Per-op RLS, index on `(user_id, card_date desc)`.

> RLS note: confirm `auth.uid()` maps to `users.id` in this project; if the app keys off a different id column, adjust the policies. Verify against existing table policies before applying.

---

## Ticket 0.2 — `get_context_packet`

Read-only assembly of the bounded context packet (spec §3, §6). Lives as a Supabase Edge Function (Deno), callable by the web tester and later the native app.

**Request**
```json
{ "user_id": "uuid", "date": "2026-06-19" }
```

**Response** (`ContextPacket`)
```json
{
  "profile":   { "goal": "...", "weight": 0, "height": 0, "level": "...", "activity": "..." },
  "injuries":  [ { "body_part": "...", "description": "...", "restriction_type": "...",
                   "tactical_adjustment": "...", "severity": "active" } ],
  "goals":     [ { "text": "...", "horizon": "..." } ],
  "recent_sessions": [ { "date": "...", "title": "...", "type": "...",
                         "exercises": [ { "name": "...", "canonical_id": "...", "logged": {} } ] } ],
  "readiness": { "soreness": 3, "joint_stiffness": 2, "sleep_energy": 4, "source": "manual" } ,
  "live":      { "sleep_hours": 6.2, "rhr": 58 } ,
  "today_card": { /* training_sessions row, or null */ }
}
```

**Assembly rules**
- `profile` ← `user_profiles` (single row).
- `injuries` ← `biomechanics_ledger where status='active'`. **Never truncated** — safety input.
- `goals` ← current goals source (confirm table; `weekly_reviews.next_week` or a goals table).
- `recent_sessions` ← last **5** `training_sessions` by date desc, include only `logged` weights (not full prescriptions) to keep the packet lean.
- `readiness` ← today's `readiness_check` if present, else null.
- `live` ← latest Apple Health sleep/RHR if synced, else null.
- `today_card` ← today's `training_sessions` if one exists, else null.

**Notes**
- Pure read; no writes. Cheap. This is the single biggest quality/cost lever — keep it tight, don't add fields speculatively.
- Returns 200 with partial packet if optional pieces (readiness/live) are missing; only `profile` + `injuries` are required.

---

## Ticket 0.3 — `render_workout_card`

Create/replace today's card. Writes `training_sessions`. **Must pass the safety backstop before persist** (spec §5).

**Request** (`WorkoutCard`)
```json
{
  "user_id": "uuid",
  "when": "2026-06-19",
  "type": "strength",
  "title": "Lower — control bias",
  "coach_note": "6h sleep, dialing back, prioritise control",
  "status": "planned",
  "exercises": [
    { "name": "Heel-elevated cyclist squat", "canonical_id": null,
      "prescription": "3×8–10, controlled, 3s down", "video_link": null }
  ],
  "adapted_from": null
}
```

**Flow**
1. Resolve each exercise `canonical_id` via the resolver (Ticket 0.4 — for 0.3 v1, stub: reuse exact-name match, else create-new; full resolver next ticket).
2. **Safety backstop:** load user's `biomechanics_ledger` severe flags; check card movements against the severe `restriction_type` set + `exercisedb.contraindications` where populated. On hit → **reject with the violated restriction** (caller/agent regenerates). Do not silently edit.
3. On pass → upsert into `training_sessions` for `(user_id, when)`.

**Response**
```json
{ "card_id": "uuid", "status": "ok" }
```
or
```json
{ "status": "rejected", "violations": [ { "exercise": "...", "restriction": "spinal_compression" } ] }
```

---

## Ticket 0.4 — Exercise identity resolver

Replaces the v1 stub in `_shared/coach.ts`. Emergent, not authored (architecture §7): the
canonical vocabulary IS the user's card history (`buildCanonicalMap`), so a resolved
`canonical_id` persists onto the saved card and is reused for free next time — **no alias
table**. **Biased toward splitting**: a duplicate canonical is harmless; a wrong merge
corrupts weight history (the failure we most want to avoid).

**Flow** (`resolveExercises`, now async):
1. Keep any explicit `canonical_id`; else reuse an **exact normalized-name** match for free.
2. For everything still unmatched, **one cheap-model call** (`gemini-2.5-flash-lite`, temp 0,
   thinking off) over the unresolved names + the user's ≤40-name vocabulary: "is this the same
   movement as any of these?" Different implement / angle / stance / elevation / unilateral /
   grip-emphasis ⇒ DIFFERENT; unsure ⇒ DIFFERENT.
3. Accept a match **only if it resolves to a real candidate id** (hallucinated names rejected);
   else mint a fresh UUID (split).
4. Any LLM failure ⇒ split. **Never throws into the write path.**

> `normalizeName` (lowercase, collapse whitespace, trim) is shared by the map builder and the
> resolver so exact-match is consistent. It does NOT strip implement/angle words — those
> distinguish movements.

## Built so far (branch `feat/agentic-coach-phase0`, uncommitted)
- ✅ **0.1** migration — `biomechanics_ledger`, `readiness_check`, `agent_workout_cards`.
- ✅ **0.2** `get-context-packet`.
- ✅ **0.3** `render-workout-card` (safety backstop).
- ✅ **0.4** exercise identity resolver (cheap-LLM, bias-to-split) — in `_shared/coach.ts`.
- ✅ **0.5** `update_biomechanics` — as a `coach-chat` action.
- ✅ **1.1** `adapt_workout_card` (swap / adjust / regenerate) — as the `coach-chat` `adapt_card` action, `adapted_from` set.
- ✅ **1.2** `evaluate_audible` — folded into `adapt_card` mode `swap` (model-reasoned gatekeeper, not a separate round-trip).
- ✅ **1.3** `generate-workout-card` — LLM writes a card from the packet, with the forced-regeneration loop around the backstop.
- ✅ **`_shared/coach.ts`** — single source of truth for context assembly, the resolver, and the backstop (`saveCardWithSafety` is the one write path render / generate / chat all use).
- ✅ **`coach-chat`** — conversational agent (structured-JSON action protocol): reply / write_card / edit_exercise / adapt_card / update_biomechanics / log_readiness.

## Next tickets (named, not yet specced)
- **1.4** — disposable Vercel web tester (calls 0.2/0.3/1.x; renders cards). *(scaffold exists in `coach-web-tester/`.)*
- **1.5** — eval harness (spec §9).
- **Chat entry UX** — proactive greeting + static chips + voice + dynamic `suggestions` (see `chat-ux-notes.md`). After the engine is proven.

---

*Build order: 0.1 → 0.2 → 0.3 prove the read/write spine end-to-end (visible in the web tester) before the adaptation logic in 1.x. Nothing here is a directive to build.*
