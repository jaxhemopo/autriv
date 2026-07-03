-- APPLIED to prod 2026-07-02 via MCP (see migration ledger). See docs/coach-memory-map-design.md §5–6.
-- Part A: episodic weekly summaries (agent-owned; weekly_reviews untouched).
-- Part B: global exercise catalog with cached demo links.

-- ── A. agent_episodes (week summaries + month rollups) ──────────────────────
create table if not exists public.agent_episodes (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  period_type  text not null default 'week' check (period_type in ('week','month')),
  period_start date not null,
  period_end   date not null,
  summary      text not null check (char_length(summary) <= 600),  -- month rows: write path enforces <= 400
  outlook      text check (char_length(outlook) <= 300),           -- week rows only
  stats        jsonb not null default '{}'::jsonb,  -- computed rollup, not model-written
  created_at   timestamptz not null default now(),
  unique (user_id, period_type, period_start)
);

create index if not exists agent_episodes_recent_idx
  on public.agent_episodes (user_id, period_type, period_start desc);

alter table public.agent_episodes enable row level security;

create policy "own episodes select" on public.agent_episodes
  for select using (auth.uid() = user_id);
create policy "own episodes insert" on public.agent_episodes
  for insert with check (auth.uid() = user_id);
create policy "own episodes update" on public.agent_episodes
  for update using (auth.uid() = user_id);
create policy "own episodes delete" on public.agent_episodes
  for delete using (auth.uid() = user_id);

-- ── B. exercise_catalog (global, cross-user, emergent) ──────────────────────
-- Keyed by normalized name (normalizeName() in _shared/coach.ts). Consulted
-- ONLY for demo links + alias vocabulary; per-user canonical_id is unchanged,
-- so a wrong catalog match can never corrupt an athlete's weight history.
create table if not exists public.exercise_catalog (
  id              uuid primary key default gen_random_uuid(),
  normalized_name text not null unique,
  display_name    text not null,
  aliases         text[] not null default '{}',
  demo_url        text,
  demo_status     text not null default 'unresolved' check (demo_status in
                    ('unresolved','resolved','flagged','blocked')),
  demo_meta       jsonb not null default '{}'::jsonb, -- {channel,duration_s,title,rejected:[...]}
  flag_count      integer not null default 0,
  usage_count     integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Near-match prefilter (pipeline Stage 2): trigram similarity on normalized_name.
-- pg_trgm ships with Supabase; enable idempotently.
create extension if not exists pg_trgm with schema extensions;

create index if not exists exercise_catalog_name_trgm_idx
  on public.exercise_catalog using gin (normalized_name extensions.gin_trgm_ops);

-- Alias exact-hit lookup (pipeline Stage 1b).
create index if not exists exercise_catalog_aliases_idx
  on public.exercise_catalog using gin (aliases);

alter table public.exercise_catalog enable row level security;

-- Everyone (authenticated) can read the shared catalog.
create policy "catalog read" on public.exercise_catalog
  for select using (auth.role() = 'authenticated');
-- No insert/update/delete policies for regular users: writes are service-role
-- only (edge function resolve-exercise-demo). This is the cache-poisoning guard.

-- Users flag a wrong video through a SECURITY DEFINER RPC (bounded write).
create or replace function public.flag_exercise_demo(catalog_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.exercise_catalog
     set flag_count = flag_count + 1,
         demo_status = case when flag_count + 1 >= 2 then 'flagged' else demo_status end,
         updated_at = now()
   where id = catalog_id;
$$;

revoke all on function public.flag_exercise_demo(uuid) from public;
grant execute on function public.flag_exercise_demo(uuid) to authenticated;
