-- Migration: Fix body_part_tracking foreign key constraint
-- Description: Drops the existing foreign key constraint on body_part_tracking.user_id and re-creates it with ON DELETE CASCADE.
-- This allows users to be deleted even if they have related rows in body_part_tracking (the related rows will arguably be deleted).

BEGIN;

-- Drop the existing constraint
-- Note: The constraint name 'body_part_tracking_user_id_fkey' is the standard naming convention and was observed in the error message.
ALTER TABLE "public"."body_part_tracking"
DROP CONSTRAINT IF EXISTS "body_part_tracking_user_id_fkey";

-- Re-add the constraint with ON DELETE CASCADE
ALTER TABLE "public"."body_part_tracking"
ADD CONSTRAINT "body_part_tracking_user_id_fkey"
FOREIGN KEY ("user_id")
REFERENCES "auth"."users" ("id")
ON DELETE CASCADE;

COMMIT;
