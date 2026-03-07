-- Security Hardening: Secure RLS Policy for Storage
-- 1. We assume previous insecure policies like "Public Access" or "Allow All" need to be removed.
-- You should verify policy names in your dashboard and drop them if necessary, e.g.:
-- DROP POLICY IF EXISTS "Public Access" ON storage.objects;
-- DROP POLICY IF EXISTS "Give me all access" ON storage.objects;

-- 2. Create the "Owner Only" access policy:
-- This ensures users can only access/upload to the folder matching their auth.uid()
CREATE POLICY "Users can only access their own folder"
ON storage.objects FOR ALL 
TO authenticated
USING (bucket_id = 'meal-images' AND (storage.foldername(name))[1] = auth.uid()::text)
WITH CHECK (bucket_id = 'meal-images' AND (storage.foldername(name))[1] = auth.uid()::text);
