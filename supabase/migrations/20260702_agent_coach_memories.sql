-- APPLIED to prod 2026-07-02 via MCP (see migration ledger). See docs/coach-memory-map-design.md §3.
-- Semantic memory: durable qualitative facts the coach learns about the athlete.
-- Additive only. Hard cap of 40 active rows/user is enforced in the write path
-- (edge function), not by trigger — keeps DB logic simple and testable in Deno.

create table if not exists public.agent_coach_memories (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  category         text not null check (category in
                     ('lifestyle','schedule','preference','history',
                      'equipment','motivation','constraint')),
  content          text not null check (char_length(content) <= 200),
  salience         smallint not null default 3 check (salience between 1 and 5),
  source           text not null default 'conversation' check (source in
                     ('onboarding','conversation','inferred','user_edit')),
  status           text not null default 'active' check (status in ('active','archived')),
  last_affirmed_at timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- Packet read: top-N active by salience/recency for one user.
create index if not exists agent_coach_memories_packet_idx
  on public.agent_coach_memories (user_id, status, salience desc, last_affirmed_at desc);

alter table public.agent_coach_memories enable row level security;

-- Users can see and manage their own memories (view/edit/delete UI in ProfileScreen).
create policy "own memories select" on public.agent_coach_memories
  for select using (auth.uid() = user_id);
create policy "own memories insert" on public.agent_coach_memories
  for insert with check (auth.uid() = user_id);
create policy "own memories update" on public.agent_coach_memories
  for update using (auth.uid() = user_id);
create policy "own memories delete" on public.agent_coach_memories
  for delete using (auth.uid() = user_id);
