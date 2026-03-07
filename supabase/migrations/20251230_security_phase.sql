-- Security Phase: Enable RLS and enforce owner-only access

-- 1. Enable RLS on tables
ALTER TABLE meal_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE training_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE body_part_tracking ENABLE ROW LEVEL SECURITY;
ALTER TABLE weekly_reviews ENABLE ROW LEVEL SECURITY;

-- 2. Create Policies
-- meal_history
CREATE POLICY "Users can only access their own meal history"
ON meal_history
FOR ALL
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- training_sessions
CREATE POLICY "Users can only access their own training sessions"
ON training_sessions
FOR ALL
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- body_part_tracking
CREATE POLICY "Users can only access their own body part tracking"
ON body_part_tracking
FOR ALL
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- weekly_reviews
CREATE POLICY "Users can only access their own weekly reviews"
ON weekly_reviews
FOR ALL
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);
