-- Add is_premium column to user_profiles
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS is_premium BOOLEAN DEFAULT FALSE;

-- Update comments for clarity
COMMENT ON COLUMN user_profiles.is_premium IS 'Determines if the user has an active premium subscription (synced via RevenueCat).';
