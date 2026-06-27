-- Agentic Coach — Phase A (the memory spine: program state + test isolation)
-- Fully additive: one new table for program state, one new table for the test-persona
-- allowlist, and one nullable column on user_profiles. Nothing existing is altered or dropped.
--
-- WHY: the athlete's plan/phase currently lives only as prose in user_profiles.target_timeline
-- ("8 weeks total, currently Week 1. Phase 1: Accumulation..."). The packet passes that string
-- to the model but nothing parses or mutates it, so phase/week/split are invisible to rules and
-- impossible to test. agent_program_state lifts that prose into structured, mutable state — the
-- lever for simulating phase/week transitions in the test harness.

-- 1. agent_program_state — WHERE in the plan the athlete is (the phase lever) -----------------
CREATE TABLE IF NOT EXISTS public.agent_program_state (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    status text NOT NULL DEFAULT 'active',          -- 'active' | 'archived' (one active per user)

    -- The grounding lever: false = no formal macro plan yet → coach honestly deflects
    -- week/phase questions (today's real state). true = coach MAY cite phase/week/intent.
    plan_exists boolean NOT NULL DEFAULT false,

    -- Macro arc: current position
    program_length_weeks integer,                   -- e.g. 8
    current_week integer,                           -- e.g. 1  (mutate to "jump" to week 6)
    week_anchor_date date,                          -- date current_week began (deterministic week math)
    phase_index integer,                            -- 1-based
    phase_name text,                                -- 'Accumulation'
    block_intent text,                              -- qualitative goal of this block
    target_date date,                               -- macro horizon (usually mirrors primary goal deadline)

    -- Weekly structure: ordered focus skeleton for the microcycle. Gives the model peripheral
    -- vision of the whole week so it never stacks consecutive lower-body days. Positional;
    -- today's focus = split[(today - week_anchor_date) mod length]. Vocabulary (free text):
    -- 'upper' | 'lower' | 'full' | 'conditioning' | 'mobility' | 'recovery' | 'rest'.
    split jsonb NOT NULL DEFAULT '[]'::jsonb,

    -- Richer macro arc, reserved for the Phase 2 Runway generator. Nullable / unused now.
    -- Shape: [{ "index": 1, "name": "Accumulation", "weeks": 3, "intent": "..." }, ...]
    phases jsonb,

    coach_rationale text,                           -- why this block exists (for the coach + audit)
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),

    CONSTRAINT agent_program_state_pkey PRIMARY KEY (id),
    CONSTRAINT agent_program_state_user_id_fkey FOREIGN KEY (user_id)
        REFERENCES auth.users(id) ON DELETE CASCADE,
    CONSTRAINT agent_program_state_status_check
        CHECK (status IN ('active', 'archived'))
);

-- Exactly one active plan per user (the mutation target the packet reads).
CREATE UNIQUE INDEX IF NOT EXISTS agent_program_state_one_active_idx
    ON public.agent_program_state (user_id)
    WHERE status = 'active';

ALTER TABLE public.agent_program_state ENABLE ROW LEVEL SECURITY;

-- User-scoped access (edge functions use the service role, which bypasses RLS).
CREATE POLICY "Users can view their own program state"
    ON public.agent_program_state FOR SELECT
    USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own program state"
    ON public.agent_program_state FOR INSERT
    WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own program state"
    ON public.agent_program_state FOR UPDATE
    USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own program state"
    ON public.agent_program_state FOR DELETE
    USING (auth.uid() = user_id);

-- 2. Test isolation: mark + allowlist ---------------------------------------------------------
-- is_test flags an account as a test persona so production analytics / aggregation queries can
-- exclude it (WHERE is_test = false). Brand-new column; nothing reads it yet — safe default.
ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;

-- The hard boundary for the snapshot/restore harness (Phase B): it refuses to mutate or reset
-- any user_id NOT present here. This is infra, not user data — RLS on, no public policy, so it
-- is reachable only by the service role.
CREATE TABLE IF NOT EXISTS public.agent_test_personas (
    user_id uuid NOT NULL,
    persona_key text NOT NULL,                      -- 'jax' | 'beginner_fatloss' | 'advanced_peak'
    note text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),

    CONSTRAINT agent_test_personas_pkey PRIMARY KEY (user_id),
    CONSTRAINT agent_test_personas_persona_key_unique UNIQUE (persona_key),
    CONSTRAINT agent_test_personas_user_id_fkey FOREIGN KEY (user_id)
        REFERENCES auth.users(id) ON DELETE CASCADE
);

ALTER TABLE public.agent_test_personas ENABLE ROW LEVEL SECURITY;
-- (intentionally no policies — service-role only)
