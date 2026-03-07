-- Add base_calorie_target to nutrition_targets
ALTER TABLE public.nutrition_targets 
ADD COLUMN IF NOT EXISTS base_calorie_target INTEGER;

-- Add activity fields to user_profiles
ALTER TABLE public.user_profiles 
ADD COLUMN IF NOT EXISTS activity_level_choice TEXT,
ADD COLUMN IF NOT EXISTS daily_burn_assumption INTEGER DEFAULT 0;

-- Function to reset calorie_target to base_calorie_target (The Shield Daily Reset)
CREATE OR REPLACE FUNCTION public.reset_daily_calories()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE public.nutrition_targets
  SET calorie_target = base_calorie_target
  WHERE base_calorie_target IS NOT NULL;
END;
$$;
