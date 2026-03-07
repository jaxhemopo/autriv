-- Hardening public.handle_updated_at function to resolve Supabase Lint 0011
-- This prevents search_path injection attacks by fixing the path to 'public'.

CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public;

-- Also hardening reset_daily_calories
CREATE OR REPLACE FUNCTION public.reset_daily_calories()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.nutrition_targets
  SET calorie_target = base_calorie_target
  WHERE base_calorie_target IS NOT NULL;
END;
$$;
