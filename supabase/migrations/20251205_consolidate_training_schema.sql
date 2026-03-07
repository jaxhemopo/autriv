-- 1. Standardize duration column (Rename 'duration' to 'duration_minutes' if it exists)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'training_sessions' AND column_name = 'duration') THEN
        ALTER TABLE public.training_sessions RENAME COLUMN duration TO duration_minutes;
    ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'training_sessions' AND column_name = 'duration_minutes') THEN
        ALTER TABLE public.training_sessions ADD COLUMN duration_minutes integer;
    END IF;
END $$;

-- 2. Ensure created_at exists
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'training_sessions' AND column_name = 'created_at') THEN
        ALTER TABLE public.training_sessions ADD COLUMN created_at timestamp with time zone default timezone('utc'::text, now()) not null;
    END IF;
END $$;

-- 3. Ensure intensity exists
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'training_sessions' AND column_name = 'intensity') THEN
        ALTER TABLE public.training_sessions ADD COLUMN intensity text;
    END IF;
END $$;

-- 4. Ensure calories_burned exists (used in stats)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'training_sessions' AND column_name = 'calories_burned') THEN
        ALTER TABLE public.training_sessions ADD COLUMN calories_burned integer;
    END IF;
END $$;

-- 5. Add new columns to training_sessions (exercises, volume, session_name)
ALTER TABLE public.training_sessions 
ADD COLUMN IF NOT EXISTS exercises jsonb,
ADD COLUMN IF NOT EXISTS volume integer,
ADD COLUMN IF NOT EXISTS session_name text;

-- 6. Migrate data from user_completed_workouts to training_sessions (if table exists)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'user_completed_workouts') THEN
        INSERT INTO public.training_sessions (
            user_id, 
            session_date, 
            duration_minutes, 
            volume, 
            exercises, 
            session_name, 
            created_at,
            intensity
        )
        SELECT 
            user_id, 
            created_at::date, 
            duration, 
            volume, 
            exercises, 
            workout_name, 
            created_at,
            'medium'
        FROM public.user_completed_workouts;
    END IF;
END $$;

-- 7. Also migrate from user_created_workouts (per user feedback)
INSERT INTO public.training_sessions (
    user_id, 
    session_date, 
    duration_minutes, 
    volume, 
    exercises, 
    session_name, 
    created_at,
    intensity
)
SELECT 
    user_id, 
    created_at::date, 
    30, -- Default duration
    0, -- Default volume
    exercises, 
    workout_name, 
    created_at,
    'medium'
FROM public.user_created_workouts
WHERE NOT EXISTS (
    SELECT 1 FROM public.training_sessions 
    WHERE training_sessions.created_at = user_created_workouts.created_at 
    AND training_sessions.user_id = user_created_workouts.user_id
);

-- 8. Rename old table to indicate deprecation (if it exists)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'user_completed_workouts') THEN
        ALTER TABLE public.user_completed_workouts RENAME TO user_completed_workouts_deprecated;
    END IF;
END $$;
