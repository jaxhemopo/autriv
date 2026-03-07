-- RLS Fix: Consolidate duplicates and enable performance optimization (select auth.uid())

-- 1. body_part_tracking
DROP POLICY IF EXISTS "Allow users to delete their own body part tracking" ON body_part_tracking;
DROP POLICY IF EXISTS "Users can delete own body part tracking" ON body_part_tracking;
DROP POLICY IF EXISTS "Users can manage their own body part tracking" ON body_part_tracking;
DROP POLICY IF EXISTS "Users can only access their own body part tracking" ON body_part_tracking;
DROP POLICY IF EXISTS "Allow users to insert their own body part tracking" ON body_part_tracking;
DROP POLICY IF EXISTS "Users can insert own body part tracking" ON body_part_tracking;
DROP POLICY IF EXISTS "Allow authenticated users to read body_part_tracking" ON body_part_tracking;
DROP POLICY IF EXISTS "Users can view own body part tracking" ON body_part_tracking;
DROP POLICY IF EXISTS "Allow users to update their own body part tracking" ON body_part_tracking;
DROP POLICY IF EXISTS "Users can update own body part tracking" ON body_part_tracking;

CREATE POLICY "body_part_tracking_owner_access"
ON body_part_tracking
FOR ALL
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);


-- 2. meal_history
DROP POLICY IF EXISTS "Users can delete their own meals" ON meal_history;
DROP POLICY IF EXISTS "Users can only access their own meal history" ON meal_history;
DROP POLICY IF EXISTS "Users can insert their own meals" ON meal_history;
DROP POLICY IF EXISTS "Users can view their own meal history" ON meal_history;
DROP POLICY IF EXISTS "Users can update their own meals" ON meal_history;

CREATE POLICY "meal_history_owner_access"
ON meal_history
FOR ALL
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);


-- 3. training_sessions
DROP POLICY IF EXISTS "Users can manage their own training data" ON training_sessions;
DROP POLICY IF EXISTS "Users can manage their own training sessions" ON training_sessions;
DROP POLICY IF EXISTS "Users can only access their own training sessions" ON training_sessions;

CREATE POLICY "training_sessions_owner_access"
ON training_sessions
FOR ALL
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);


-- 4. weekly_reviews
DROP POLICY IF EXISTS "Users can view their own weekly reviews" ON weekly_reviews;
DROP POLICY IF EXISTS "Users can insert their own weekly reviews" ON weekly_reviews;
DROP POLICY IF EXISTS "Users can update their own weekly reviews" ON weekly_reviews;
DROP POLICY IF EXISTS "Users can only access their own weekly reviews" ON weekly_reviews;

CREATE POLICY "weekly_reviews_owner_access"
ON weekly_reviews
FOR ALL
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);
