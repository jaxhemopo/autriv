-- APPLIED to prod 2026-07-02 via MCP (see migration ledger).
-- Hardening pass driven by Supabase security advisors, run immediately after
-- the 20260702 batch was applied.
--
-- 1. The usage/analytics views run as owner (SECURITY DEFINER semantics),
--    which bypasses base-table RLS. Supabase's default schema grants made
--    them selectable by anon/authenticated over the Data API — any signed-in
--    user could read every user's spend aggregates (user_id + tokens + USD).
--    These are service-role dashboard surfaces only; revoke API-role access.
revoke select on public.coach_usage_daily              from anon, authenticated;
revoke select on public.coach_usage_daily_by_provider  from anon, authenticated;
revoke select on public.coach_usage_daily_by_user      from anon, authenticated;
revoke select on public.coach_budget_alert_candidates  from anon, authenticated;
revoke select on public.coach_usage_log_full           from anon, authenticated;
revoke select on public.coach_usage_user_rolling_7d_mv from anon, authenticated;

-- 2. flag_exercise_demo is a user-facing action (signed-in only), never anon.
revoke execute on function public.flag_exercise_demo(uuid) from anon;

-- 3. Pin search_path on the new functions (advisor: function_search_path_mutable).
alter function public.refresh_coach_usage_user_rolling_7d_mv() set search_path = public;
alter function public.fire_weekly_budget_alerts(bigint) set search_path = public;
alter function public.fire_weekly_budget_alerts_v2(bigint) set search_path = public;
alter function public.archive_old_coach_usage_logs(int) set search_path = public;
