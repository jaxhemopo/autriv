-- INIT: Create Storage Buckets for Production
-- Run this in the Supabase SQL Editor

-- 1. Create 'meal-images' bucket (Private by default)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'meal-images',
    'meal-images',
    false, -- Private
    10485760, -- 10MB limit
    ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = false;

-- 2. Create 'profile-images' bucket (Public)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'profile-images',
    'profile-images',
    true, -- Public
    5242880, -- 5MB limit
    ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = true;

-- 3. Ensure RLS Policies exist (Safety net, in case import failed)

-- Meal Images: Users can only see/upload their own
CREATE POLICY "Meal Images Access" ON storage.objects
FOR ALL TO authenticated
USING ( bucket_id = 'meal-images' AND owner = auth.uid() )
WITH CHECK ( bucket_id = 'meal-images' AND owner = auth.uid() );

-- Profile Images: Anyone can view, User triggers upload via function or direct RLS
-- (Note: Usually profile images need a broad SELECT policy)
CREATE POLICY "Public Profile Images" ON storage.objects
FOR SELECT TO public
USING ( bucket_id = 'profile-images' );

CREATE POLICY "User Upload Profile Images" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK ( bucket_id = 'profile-images' AND owner = auth.uid() );

-- Grant permissions just in case
GRANT ALL ON TABLE storage.buckets TO postgres, service_role;
GRANT ALL ON TABLE storage.objects TO postgres, service_role;
