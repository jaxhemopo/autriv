-- Add unique constraint to user_favorite_workouts to support ON CONFLICT upserts
ALTER TABLE user_favorite_workouts 
ADD CONSTRAINT user_favorite_workouts_workout_id_key UNIQUE (workout_id);
