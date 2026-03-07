-- Create weekly_reviews table to store Sunday Night AI Strategist data

CREATE TABLE IF NOT EXISTS public.weekly_reviews (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  week_start_date date NOT NULL,
  week_end_date date NOT NULL,
  data_snapshot jsonb NOT NULL, -- Stores the aggregated raw data (calories, macros, volume, steps)
  analysis_payload jsonb, -- Stores the AI generated strategy (overview, integrity, focus areas)
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  
  CONSTRAINT weekly_reviews_pkey PRIMARY KEY (id),
  CONSTRAINT weekly_reviews_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  -- Ensure only one review per week per user
  CONSTRAINT weekly_reviews_user_week_unique UNIQUE (user_id, week_start_date)
);

-- RLS Policies
ALTER TABLE public.weekly_reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own weekly reviews" 
  ON public.weekly_reviews FOR SELECT 
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own weekly reviews" 
  ON public.weekly_reviews FOR INSERT 
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own weekly reviews" 
  ON public.weekly_reviews FOR UPDATE 
  USING (auth.uid() = user_id);
