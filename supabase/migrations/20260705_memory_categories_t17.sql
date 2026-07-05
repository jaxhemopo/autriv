-- APPLIED to prod 2026-07-05 via MCP (see migration ledger).
-- T17 (Jax-approved): add sport_calendar + travel memory categories.
-- Constraint replacement only — no data touched; all existing rows satisfy
-- the widened check. Keep in sync with _shared/memory.ts MEMORY_CATEGORIES.
alter table public.agent_coach_memories
  drop constraint if exists agent_coach_memories_category_check;
alter table public.agent_coach_memories
  add constraint agent_coach_memories_category_check
  check (category in ('lifestyle','schedule','preference','history',
                      'equipment','motivation','constraint',
                      'sport_calendar','travel'));
