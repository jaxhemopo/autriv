-- Create usage_limits table
CREATE TABLE IF NOT EXISTS public.usage_limits (
    user_id UUID REFERENCES auth.users(id) PRIMARY KEY,
    ai_calls_today INTEGER DEFAULT 0,
    folder_count INTEGER DEFAULT 0,
    workouts_today INTEGER DEFAULT 0,
    last_reset_date DATE DEFAULT CURRENT_DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.usage_limits ENABLE ROW LEVEL SECURITY;

-- Create policies
CREATE POLICY "Users can view their own usage limits"
    ON public.usage_limits
    FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own usage limits"
    ON public.usage_limits
    FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own usage limits"
    ON public.usage_limits
    FOR UPDATE
    USING (auth.uid() = user_id);

-- Create function to handle updated_at
CREATE OR REPLACE FUNCTION handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger for updated_at
CREATE TRIGGER set_usage_limits_updated_at
    BEFORE UPDATE ON public.usage_limits
    FOR EACH ROW
    EXECUTE FUNCTION handle_updated_at();

-- Grant permissions (optional, based on your setup usually authenticated role needs access)
GRANT SELECT, INSERT, UPDATE ON public.usage_limits TO authenticated;
