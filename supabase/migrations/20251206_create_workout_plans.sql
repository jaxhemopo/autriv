-- Create workout_plans table which was missing
CREATE TABLE IF NOT EXISTS public.workout_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    description TEXT,
    level INTEGER DEFAULT 1, -- 1: Beginner, 2: Intermediate, 3: Advanced
    focus TEXT[], -- e.g. ['hypertrophy', 'strength']
    is_public BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.workout_plans ENABLE ROW LEVEL SECURITY;

-- Allow read access to public plans for everyone
CREATE POLICY "Public plans are viewable by everyone" 
ON public.workout_plans FOR SELECT 
USING (is_public = true);

-- Seed the Foundation (Anabolic) Program
INSERT INTO public.workout_plans (name, description, level, focus, is_public)
SELECT 
    'Anabolic', 
    'A comprehensive 12-week strength building program with 4 progressive phases', 
    2, 
    ARRAY['hypertrophy', 'strength'], 
    true
WHERE NOT EXISTS (
    SELECT 1 FROM public.workout_plans WHERE name = 'Anabolic'
);

-- Delete orphaned workout progress records that reference non-existent plans
DELETE FROM public.user_workout_progress
WHERE workout_plan_id IS NOT NULL 
AND workout_plan_id NOT IN (SELECT id FROM public.workout_plans);

-- Ensure user_workout_progress has the correct Foreign Key relationship
-- We don't drop the table, but we try to add the constraint if it doesn't exist
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE constraint_name = 'user_workout_progress_workout_plan_id_fkey'
        AND table_name = 'user_workout_progress'
    ) THEN
        ALTER TABLE public.user_workout_progress 
        ADD CONSTRAINT user_workout_progress_workout_plan_id_fkey 
        FOREIGN KEY (workout_plan_id) 
        REFERENCES public.workout_plans(id)
        ON DELETE SET NULL;
    END IF;
END $$;
