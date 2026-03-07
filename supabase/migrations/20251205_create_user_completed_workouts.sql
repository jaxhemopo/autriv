-- Create user_completed_workouts table
create table if not exists public.user_completed_workouts (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users not null,
  workout_id text,
  workout_name text,
  duration integer,
  volume integer,
  exercises jsonb,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Set up RLS (Row Level Security)
alter table public.user_completed_workouts enable row level security;

create policy "Users can view their own completed workouts"
  on public.user_completed_workouts for select
  using (auth.uid() = user_id);

create policy "Users can insert their own completed workouts"
  on public.user_completed_workouts for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own completed workouts"
  on public.user_completed_workouts for update
  using (auth.uid() = user_id);

create policy "Users can delete their own completed workouts"
  on public.user_completed_workouts for delete
  using (auth.uid() = user_id);
