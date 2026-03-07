-- Add flagged column to food_database for user reporting
ALTER TABLE public.food_database
ADD COLUMN IF NOT EXISTS flagged boolean DEFAULT false;

-- Add comment explaining usage
COMMENT ON COLUMN public.food_database.flagged IS 'User reported flag for inaccurate or corrupt data';
