-- Migration to fix security lints reported by Supabase
-- 1. function_search_path_mutable: Set explicit search_path for functions
-- 2. extension_in_public: Move pg_trgm extension to a dedicated extensions schema

-- Ensure key schemas exist
CREATE SCHEMA IF NOT EXISTS "extensions";

-- Grant usage on extensions schema to standard roles
GRANT USAGE ON SCHEMA "extensions" TO postgres, anon, authenticated, service_role;

-- Move pg_trgm extension to extensions schema if it exists in public
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm' AND extnamespace = 'public'::regnamespace) THEN
    ALTER EXTENSION pg_trgm SET SCHEMA "extensions";
  END IF;
END $$;

-- Fix mutable search paths for functions
-- We set search_path to 'public, extensions' to ensure access to necessary schemas while preventing search path hijacking.
-- Note: Usage of "ALTER FUNCTION name SET ..." (without argument types) works if the function name is unique in the schema.

ALTER FUNCTION public.update_updated_at_column SET search_path = public, extensions;
ALTER FUNCTION public.increment_food_usage SET search_path = public, extensions;
ALTER FUNCTION public.calculate_lift_1rm SET search_path = public, extensions;
ALTER FUNCTION public.get_protein_past_7_days SET search_path = public, extensions;
ALTER FUNCTION public.get_carbs_past_7_days SET search_path = public, extensions;
ALTER FUNCTION public.get_fat_past_7_days SET search_path = public, extensions;
ALTER FUNCTION public.get_low_confidence_foods_for_review SET search_path = public, extensions;
ALTER FUNCTION public.review_low_confidence_food SET search_path = public, extensions;
ALTER FUNCTION public.set_updated_at SET search_path = public, extensions;
ALTER FUNCTION public.update_body_part_tracking_updated_at SET search_path = public, extensions;
