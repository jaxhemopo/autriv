-- Fix the Aesthetic Program duration in workout_plans
UPDATE public.workout_plans 
SET duration_weeks = 10 
WHERE name = 'Aesthetic';
