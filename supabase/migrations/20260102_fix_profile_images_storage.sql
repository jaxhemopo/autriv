-- Ensure profile-images bucket exists
insert into storage.buckets (id, name, public)
values ('profile-images', 'profile-images', true)
on conflict (id) do update set public = true;

-- Drop existing policies to avoid duplicates
drop policy if exists "Users can upload their own profile image" on storage.objects;
drop policy if exists "Users can update their own profile image" on storage.objects;
drop policy if exists "Users can view profile images" on storage.objects;
drop policy if exists "Users can delete their own profile image" on storage.objects;
drop policy if exists "Public Access to Profile Images" on storage.objects;

-- Policy 1: Allow users to upload to their own folder
create policy "Users can upload their own profile image"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'profile-images' and
  (storage.foldername(name))[1] = (select auth.uid())::text
);

-- Policy 2: Allow users to update their own profile image
create policy "Users can update their own profile image"
on storage.objects for update
to authenticated
using (
  bucket_id = 'profile-images' and
  (storage.foldername(name))[1] = (select auth.uid())::text
);

-- Policy 3: Allow public to view profile images (required for publicURL to work for others, or at least authenticated users)
-- Since public = true on bucket, we generally still need a Select policy for RLS? 
-- Actually for public buckets, separate SELECT policy is not strictly required for anonymous GET requests via public URL, 
-- BUT Supabase Client getPublicUrl() just constructs a string. The actual fetch happens by browser/app.
-- However, if we use storage.from().list() or download(), we need SELECT permission.
create policy "Public Access to Profile Images"
on storage.objects for select
to public
using ( bucket_id = 'profile-images' );

-- Policy 4: Allow users to delete their own profile image
create policy "Users can delete their own profile image"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'profile-images' and
  (storage.foldername(name))[1] = (select auth.uid())::text
);
