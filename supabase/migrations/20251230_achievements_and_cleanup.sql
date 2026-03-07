-- Achievement Tracking Table
CREATE TABLE IF NOT EXISTS public.user_achievements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    achievement_key TEXT NOT NULL, -- e.g., 'first_7_days', 'anchor_point'
    earned_at TIMESTAMPTZ DEFAULT now(),
    metadata JSONB DEFAULT '{}', -- Store stats like total steps or volume at time of earn
    UNIQUE(user_id, achievement_key) -- Ensure badges are only earned once
);

-- Enable RLS and Performance Optimization
ALTER TABLE public.user_achievements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own achievements" ON public.user_achievements;

CREATE POLICY "Users can view their own achievements" 
ON public.user_achievements FOR SELECT 
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own achievements" 
ON public.user_achievements FOR INSERT 
WITH CHECK (auth.uid() = user_id);

-- Cleanup Actions: Drop redundant indexes/constraints
DROP INDEX IF EXISTS idx_training_sessions_user_id_date;
-- Drop constraint if it exists (usually acts as index)
ALTER TABLE public.user_profiles DROP CONSTRAINT IF EXISTS user_profiles_user_id_key;
-- If it's just an index:
DROP INDEX IF EXISTS user_profiles_user_id_key;
