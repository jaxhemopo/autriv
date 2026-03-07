-- Seed the Aesthetic Program
INSERT INTO public.workout_plans (name, description, level, focus, is_public)
SELECT 
    'Aesthetic', 
    'A 10-week intermediate program focused on physique sculpting, definition, and aesthetic balance.', 
    2, 
    ARRAY['hypertrophy', 'aesthetics', 'definition'], 
    true
WHERE NOT EXISTS (
    SELECT 1 FROM public.workout_plans WHERE name = 'Aesthetic'
);
