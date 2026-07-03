-- APPLIED to prod 2026-07-02 via MCP (see migration ledger). See docs/coach-memory-map-design.md §4.
-- Derived per-exercise progression state, maintained at write time when a card
-- completes with logged data. Replaces re-deriving progress from raw card JSON
-- on every coach call. Lazy-backfilled from agent_workout_cards history.

create table if not exists public.agent_exercise_state (
  user_id        uuid not null references auth.users (id) on delete cascade,
  canonical_id   uuid not null,
  display_name   text not null,
  last_logged    jsonb,          -- e.g. {"top_weight":18,"reps":8,"felt":"easy","date":"2026-06-30"}
  prev_logged    jsonb,          -- enables the "up from 16" line
  best_logged    jsonb,          -- heaviest ever, with date
  sessions_count integer not null default 0,
  last_seen_date date,
  updated_at     timestamptz not null default now(),
  primary key (user_id, canonical_id)
);

-- Packet read: most recently trained movements first.
create index if not exists agent_exercise_state_recent_idx
  on public.agent_exercise_state (user_id, last_seen_date desc);

alter table public.agent_exercise_state enable row level security;

create policy "own exercise state select" on public.agent_exercise_state
  for select using (auth.uid() = user_id);
-- Writes go through the edge functions (service role bypasses RLS), but allow
-- authenticated self-writes too so the client fold path works if ever needed.
create policy "own exercise state insert" on public.agent_exercise_state
  for insert with check (auth.uid() = user_id);
create policy "own exercise state update" on public.agent_exercise_state
  for update using (auth.uid() = user_id);
create policy "own exercise state delete" on public.agent_exercise_state
  for delete using (auth.uid() = user_id);
