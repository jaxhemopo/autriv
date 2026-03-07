-- Fix User Deletion Cascades
-- Ensures that when a user is deleted from auth.users, their data is automatically removed from public tables.

-- 1. Fix usage_limits
-- Dropping potential constraint names to be safe
ALTER TABLE public.usage_limits DROP CONSTRAINT IF EXISTS usage_limits_user_id_fkey;
ALTER TABLE public.usage_limits ADD CONSTRAINT usage_limits_user_id_fkey 
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- 2. Fix user_workout_progress
-- This table tracks progress in foundation programs
ALTER TABLE public.user_workout_progress DROP CONSTRAINT IF EXISTS user_workout_progress_user_id_fkey;
ALTER TABLE public.user_workout_progress ADD CONSTRAINT user_workout_progress_user_id_fkey 
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- 3. Fix users (public profiles)
-- This table mirrors auth.users for profile data
-- NOTE: user_id is the column name in public.users, not id.
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_id_fkey;
ALTER TABLE public.users ADD CONSTRAINT users_id_fkey 
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- 4. Fix user_created_workouts
ALTER TABLE public.user_created_workouts DROP CONSTRAINT IF EXISTS user_created_workouts_user_id_fkey;
ALTER TABLE public.user_created_workouts ADD CONSTRAINT user_created_workouts_user_id_fkey 
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- 5. Fix training_sessions
-- Only apply if the table and column exist (it should, but safety first)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'training_sessions') THEN
        ALTER TABLE public.training_sessions DROP CONSTRAINT IF EXISTS training_sessions_user_id_fkey;
        ALTER TABLE public.training_sessions ADD CONSTRAINT training_sessions_user_id_fkey 
            FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
END $$;
