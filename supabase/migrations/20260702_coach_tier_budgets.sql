-- APPLIED to prod 2026-07-02 via MCP (see migration ledger). See docs/coach-memory-map-design.md §9.
-- Tier-based budget enforcement: additive columns on usage_limits + a small
-- config table so caps are tunable without redeploying the edge function.

alter table public.usage_limits
  add column if not exists coach_turns_today    integer default 0,
  add column if not exists coach_cost_month_usd numeric(8,4) default 0,
  add column if not exists month_anchor         date default (date_trunc('month', current_date))::date;

create table if not exists public.coach_tier_config (
  tier                 text primary key,          -- 'free' | 'premium'
  daily_turns          integer not null,
  monthly_cost_cap_usd numeric(8,4) not null,
  model                text not null,             -- primary model for the tier
  updated_at           timestamptz not null default now()
);

-- Starting values — tune from coach_usage_log data before launch.
insert into public.coach_tier_config (tier, daily_turns, monthly_cost_cap_usd, model)
values
  ('free',    10, 0.50, 'deepseek'),
  ('premium', 60, 5.00, 'deepseek')
on conflict (tier) do nothing;

alter table public.coach_tier_config enable row level security;

-- Config is readable by everyone (client can show "X turns left today"),
-- writable only by service role / dashboard.
create policy "tier config read" on public.coach_tier_config
  for select using (auth.role() = 'authenticated');
