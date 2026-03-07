-- Migration to add the Performance Program
INSERT INTO public.workout_plans (id, name, description, level, duration_weeks, created_at)
SELECT 
    '876e8be7-ce5e-474c-b716-35c56069f427'::uuid,
    'Performance',
    'Program for athletic and explosive development, intermediate/advanced.',
    'Intermediate/Advanced',
    12,
    '2025-12-29 22:55:03+09'::timestamptz
WHERE NOT EXISTS (
    SELECT 1 FROM public.workout_plans WHERE id = '876e8be7-ce5e-474c-b716-35c56069f427'::uuid
);
