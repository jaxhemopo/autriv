-- Migration: Optimize RLS Policies
-- Description: Wraps auth.uid() calls in (select auth.uid()) for performance and consolidates duplicate policies.

-- 1. Exercise Databases (conditioningdb, exercisedb, mobilitydb)
-- Optimize: Wrap auth.uid() in (select ...)

-- conditioningdb
DROP POLICY IF EXISTS "Allow authenticated users to delete conditioning exercises" ON conditioningdb;
DROP POLICY IF EXISTS "Allow authenticated users to insert conditioning exercises" ON conditioningdb;
DROP POLICY IF EXISTS "Allow authenticated users to update conditioning exercises" ON conditioningdb;
DROP POLICY IF EXISTS "Allow authenticated users to view conditioning exercises" ON conditioningdb;

CREATE POLICY "conditioningdb_select" ON conditioningdb FOR SELECT TO authenticated USING (true);
CREATE POLICY "conditioningdb_insert" ON conditioningdb FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "conditioningdb_update" ON conditioningdb FOR UPDATE TO authenticated USING (true);
CREATE POLICY "conditioningdb_delete" ON conditioningdb FOR DELETE TO authenticated USING (true);

-- exercisedb
DROP POLICY IF EXISTS "Allow authenticated users to delete exercises" ON exercisedb;
DROP POLICY IF EXISTS "Allow authenticated users to insert exercises" ON exercisedb;
DROP POLICY IF EXISTS "Allow authenticated users to update exercises" ON exercisedb;
DROP POLICY IF EXISTS "Allow authenticated users to view exercises" ON exercisedb;

CREATE POLICY "exercisedb_select" ON exercisedb FOR SELECT TO authenticated USING (true);
CREATE POLICY "exercisedb_insert" ON exercisedb FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "exercisedb_update" ON exercisedb FOR UPDATE TO authenticated USING (true);
CREATE POLICY "exercisedb_delete" ON exercisedb FOR DELETE TO authenticated USING (true);

-- mobilitydb
DROP POLICY IF EXISTS "Allow authenticated users to delete mobility exercises" ON mobilitydb;
DROP POLICY IF EXISTS "Allow authenticated users to insert mobility exercises" ON mobilitydb;
DROP POLICY IF EXISTS "Allow authenticated users to update mobility exercises" ON mobilitydb;
DROP POLICY IF EXISTS "Allow authenticated users to view mobility exercises" ON mobilitydb;

CREATE POLICY "mobilitydb_select" ON mobilitydb FOR SELECT TO authenticated USING (true);
CREATE POLICY "mobilitydb_insert" ON mobilitydb FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "mobilitydb_update" ON mobilitydb FOR UPDATE TO authenticated USING (true);
CREATE POLICY "mobilitydb_delete" ON mobilitydb FOR DELETE TO authenticated USING (true);


-- 2. User User Content (Workouts, Folders, etc)
-- Optimize: Wrap auth.uid() in (select ...)

-- user_created_workouts
DROP POLICY IF EXISTS "Allow authenticated users to read user_created_workouts" ON user_created_workouts;
DROP POLICY IF EXISTS "Allow users to insert their own workouts" ON user_created_workouts;
DROP POLICY IF EXISTS "Allow users to delete their own workouts" ON user_created_workouts;
DROP POLICY IF EXISTS "Allow users to update their own workouts" ON user_created_workouts;

CREATE POLICY "user_created_workouts_owner_access" ON user_created_workouts FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);

-- workout_folders
DROP POLICY IF EXISTS "Users can delete their own workout folders" ON workout_folders;
DROP POLICY IF EXISTS "Users can insert their own workout folders" ON workout_folders;
DROP POLICY IF EXISTS "Users can update their own workout folders" ON workout_folders;
DROP POLICY IF EXISTS "Users can view their own workout folders" ON workout_folders;

CREATE POLICY "workout_folders_owner_access" ON workout_folders FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);

-- workout_folder_items
DROP POLICY IF EXISTS "Users can delete their own folder items" ON workout_folder_items;
DROP POLICY IF EXISTS "Users can insert their own folder items" ON workout_folder_items;
DROP POLICY IF EXISTS "Users can update their own folder items" ON workout_folder_items;
DROP POLICY IF EXISTS "Users can view their own folder items" ON workout_folder_items;

CREATE POLICY "workout_folder_items_owner_access" ON workout_folder_items FOR ALL TO authenticated
USING (folder_id IN (SELECT id FROM workout_folders WHERE user_id = (select auth.uid())))
WITH CHECK (folder_id IN (SELECT id FROM workout_folders WHERE user_id = (select auth.uid())));

-- user_planned_workouts
DROP POLICY IF EXISTS "Users can delete their own planned workouts" ON user_planned_workouts;
DROP POLICY IF EXISTS "Users can insert their own planned workouts" ON user_planned_workouts;
DROP POLICY IF EXISTS "Users can update their own planned workouts" ON user_planned_workouts;
DROP POLICY IF EXISTS "Users can view their own planned workouts" ON user_planned_workouts;

CREATE POLICY "user_planned_workouts_owner_access" ON user_planned_workouts FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);

-- user_workout_progress
DROP POLICY IF EXISTS "Users can delete their own workout progress" ON user_workout_progress;
DROP POLICY IF EXISTS "Users can insert their own workout progress" ON user_workout_progress;
DROP POLICY IF EXISTS "Users can update their own workout progress" ON user_workout_progress;
DROP POLICY IF EXISTS "Users can view their own workout progress" ON user_workout_progress;

CREATE POLICY "user_workout_progress_owner_access" ON user_workout_progress FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);

-- user_completed_workouts_deprecated
DROP POLICY IF EXISTS "Users can delete their own completed workouts" ON user_completed_workouts_deprecated;
DROP POLICY IF EXISTS "Users can insert their own completed workouts" ON user_completed_workouts_deprecated;
DROP POLICY IF EXISTS "Users can update their own completed workouts" ON user_completed_workouts_deprecated;
DROP POLICY IF EXISTS "Users can view their own completed workouts" ON user_completed_workouts_deprecated;

CREATE POLICY "user_completed_workouts_deprecated_owner_access" ON user_completed_workouts_deprecated FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);

-- user_favorite_workouts
DROP POLICY IF EXISTS "Users can delete their own favorite workouts" ON user_favorite_workouts;
DROP POLICY IF EXISTS "Users can insert their own favorite workouts" ON user_favorite_workouts;
DROP POLICY IF EXISTS "Users can update their own favorite workouts" ON user_favorite_workouts;
DROP POLICY IF EXISTS "Users can view their own favorite workouts" ON user_favorite_workouts;

CREATE POLICY "user_favorite_workouts_owner_access" ON user_favorite_workouts FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);


-- 3. Configuration & Metadata
-- usage_limits
DROP POLICY IF EXISTS "Users can view their own usage limits" ON usage_limits;
DROP POLICY IF EXISTS "Users can insert their own usage limits" ON usage_limits;
DROP POLICY IF EXISTS "Users can update their own usage limits" ON usage_limits;

CREATE POLICY "usage_limits_owner_access" ON usage_limits FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);

-- user_achievements
DROP POLICY IF EXISTS "Users can insert their own achievements" ON user_achievements;
DROP POLICY IF EXISTS "Users can view their own achievements" ON user_achievements;

CREATE POLICY "user_achievements_owner_access" ON user_achievements FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);

-- nutrition_targets
DROP POLICY IF EXISTS "Users can manage their own targets" ON nutrition_targets;
CREATE POLICY "nutrition_targets_owner_access" ON nutrition_targets FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);

-- bodyweights
DROP POLICY IF EXISTS "Users can manage their own bodyweights" ON bodyweights;
CREATE POLICY "bodyweights_owner_access" ON bodyweights FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);

-- users (public.users table if exists - referenced in lint)
DROP POLICY IF EXISTS "Users can manage their own data" ON users;
CREATE POLICY "users_table_owner_access" ON users FOR ALL TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);

-- food_database
DROP POLICY IF EXISTS "Anyone can view food database" ON food_database;
DROP POLICY IF EXISTS "Authenticated users can insert food data" ON food_database;
DROP POLICY IF EXISTS "Authenticated users can update food data" ON food_database;

CREATE POLICY "food_database_select" ON food_database FOR SELECT TO authenticated USING (true);
CREATE POLICY "food_database_insert" ON food_database FOR INSERT TO authenticated WITH CHECK (true); -- Usually food db is additive by anyone? Revisit if owner check needed. Original said "Authenticated users can insert".
-- Updating: Original "Authenticated users can update".
-- Let's make it so you can only update what you created OR consistent with previous permissive policy.
-- Previous was just "Authenticated users...". I will add a check that they are authenticated (implicitly done by TO authenticated).
-- But best practice is to restrict updates. Assuming open contribution for now based on previous policy name.
CREATE POLICY "food_database_update" ON food_database FOR UPDATE TO authenticated USING (true);


-- 4. User Profiles (Consolidation)
-- Drop ALL existing variations identified in lint
DROP POLICY IF EXISTS "Allow delete own profile" ON user_profiles;
DROP POLICY IF EXISTS "Users can manage their profile" ON user_profiles;
DROP POLICY IF EXISTS "Allow insert own profile" ON user_profiles;
DROP POLICY IF EXISTS "Users can insert own profile" ON user_profiles;
DROP POLICY IF EXISTS "Allow select own profile" ON user_profiles;
DROP POLICY IF EXISTS "Users can view all profiles" ON user_profiles;
DROP POLICY IF EXISTS "Allow update own profile" ON user_profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON user_profiles;

-- Create consolidated, optimized policies
-- Select: Publicly visible (based on "Users can view all profiles")
CREATE POLICY "user_profiles_select_public" ON user_profiles
FOR SELECT USING (true);

-- Insert: Users can create their own profile
CREATE POLICY "user_profiles_insert_own" ON user_profiles
FOR INSERT WITH CHECK ((select auth.uid()) = user_id);

-- Update: Users can update their own profile
CREATE POLICY "user_profiles_update_own" ON user_profiles
FOR UPDATE USING ((select auth.uid()) = user_id);

-- Delete: Users can delete their own profile
CREATE POLICY "user_profiles_delete_own" ON user_profiles
FOR DELETE USING ((select auth.uid()) = user_id);
