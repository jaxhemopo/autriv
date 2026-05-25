-- Atomic, server-authoritative AI rate limiting (CODE_REVIEW.md #4, also fixes the
-- #17 client-side daily-reset race). The openai-chat edge function calls this once
-- per request; the previous client-side check was bypassable by calling the function
-- directly. Uses auth.uid() so a caller can only ever increment their own counter.

CREATE OR REPLACE FUNCTION public.increment_ai_call(p_limit int)
RETURNS TABLE(allowed boolean, count_today int)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  current_count int;
BEGIN
  IF uid IS NULL THEN
    RETURN QUERY SELECT false, 0;
    RETURN;
  END IF;

  -- Upsert + roll the daily counters over atomically. Resetting workouts_today here
  -- too keeps it consistent with the client's date-based reset (which is skipped once
  -- last_reset_date == today).
  INSERT INTO public.usage_limits (user_id, ai_calls_today, last_reset_date)
  VALUES (uid, 0, today)
  ON CONFLICT (user_id) DO UPDATE
    SET ai_calls_today = CASE WHEN usage_limits.last_reset_date < today THEN 0 ELSE usage_limits.ai_calls_today END,
        workouts_today = CASE WHEN usage_limits.last_reset_date < today THEN 0 ELSE usage_limits.workouts_today END,
        last_reset_date = today
  RETURNING ai_calls_today INTO current_count;

  IF current_count >= p_limit THEN
    RETURN QUERY SELECT false, current_count;
    RETURN;
  END IF;

  UPDATE public.usage_limits
    SET ai_calls_today = ai_calls_today + 1
    WHERE user_id = uid
    RETURNING ai_calls_today INTO current_count;

  RETURN QUERY SELECT true, current_count;
END $$;

GRANT EXECUTE ON FUNCTION public.increment_ai_call(int) TO authenticated;
