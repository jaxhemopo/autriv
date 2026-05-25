-- Idempotency ledger for the revenuecat-webhook edge function.
-- Each RevenueCat event id is recorded once after processing; a replayed event
-- (RevenueCat retries) is detected here and skipped, preventing is_premium from
-- being re-flipped. See supabase/functions/revenuecat-webhook/index.ts.

create table if not exists public.revenuecat_events (
    event_id     text primary key,
    event_type   text,
    app_user_id  text,
    processed_at timestamptz not null default now()
);

-- Only the edge function (service role) reads/writes this table. Enable RLS with
-- no policies so anon/authenticated clients have no access; the service role
-- bypasses RLS.
alter table public.revenuecat_events enable row level security;
