-- Agentic Coach — Phase 0 (tool foundation)
-- Fully additive: brand-new tables only. Nothing existing is altered.
-- The old training tables/generators are retired LATER, at the production cutover.

-- 1. biomechanics_ledger — injury/restriction cards (the safety spine)
CREATE TABLE IF NOT EXISTS public.biomechanics_ledger (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    body_part text NOT NULL,
    description text NOT NULL,                  -- free text the model reads
    restriction_type text,                      -- severe set enforced by the backstop; null = note only
    tactical_adjustment text,                   -- free text ("neutral-grip pressing only")
    severity text NOT NULL DEFAULT 'active',    -- 'note' | 'active' | 'severe'
    status text NOT NULL DEFAULT 'active',      -- 'active' | 'resolved'
    noted_date date NOT NULL DEFAULT CURRENT_DATE,
    created_at timestamp with time zone NOT NULL DEFAULT now(),

    CONSTRAINT biomechanics_ledger_pkey PRIMARY KEY (id),
    CONSTRAINT biomechanics_ledger_user_id_fkey FOREIGN KEY (user_id)
        REFERENCES auth.users(id) ON DELETE CASCADE,
    CONSTRAINT biomechanics_ledger_severity_check
        CHECK (severity IN ('note', 'active', 'severe')),
    CONSTRAINT biomechanics_ledger_status_check
        CHECK (status IN ('active', 'resolved'))
);

CREATE INDEX IF NOT EXISTS biomechanics_ledger_user_status_idx
    ON public.biomechanics_ledger (user_id, status);

ALTER TABLE public.biomechanics_ledger ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own biomechanics"
    ON public.biomechanics_ledger FOR SELECT
    USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own biomechanics"
    ON public.biomechanics_ledger FOR INSERT
    WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own biomechanics"
    ON public.biomechanics_ledger FOR UPDATE
    USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own biomechanics"
    ON public.biomechanics_ledger FOR DELETE
    USING (auth.uid() = user_id);

-- 2. readiness_check — the Morning Pre-Flight (3 scales)
CREATE TABLE IF NOT EXISTS public.readiness_check (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    check_date date NOT NULL DEFAULT CURRENT_DATE,
    soreness smallint,
    joint_stiffness smallint,
    sleep_energy smallint,
    note text,
    source text NOT NULL DEFAULT 'manual',      -- 'manual' | 'auto' (auto = derived from Health sync)
    created_at timestamp with time zone NOT NULL DEFAULT now(),

    CONSTRAINT readiness_check_pkey PRIMARY KEY (id),
    CONSTRAINT readiness_check_user_id_fkey FOREIGN KEY (user_id)
        REFERENCES auth.users(id) ON DELETE CASCADE,
    CONSTRAINT readiness_check_user_date_unique UNIQUE (user_id, check_date),
    CONSTRAINT readiness_check_source_check CHECK (source IN ('manual', 'auto')),
    CONSTRAINT readiness_check_soreness_check CHECK (soreness BETWEEN 1 AND 5),
    CONSTRAINT readiness_check_stiffness_check CHECK (joint_stiffness BETWEEN 1 AND 5),
    CONSTRAINT readiness_check_energy_check CHECK (sleep_energy BETWEEN 1 AND 5)
);

ALTER TABLE public.readiness_check ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own readiness"
    ON public.readiness_check FOR SELECT
    USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own readiness"
    ON public.readiness_check FOR INSERT
    WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own readiness"
    ON public.readiness_check FOR UPDATE
    USING (auth.uid() = user_id);

-- 3. agent_workout_cards — the hero object (self-contained; NOT training_sessions)
--    The persistent, re-surfaceable workout card the agent writes.
CREATE TABLE IF NOT EXISTS public.agent_workout_cards (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    card_date date NOT NULL DEFAULT CURRENT_DATE,   -- the card's "when"
    workout_type text,                              -- 'strength' | 'mobility' | 'rehab-prehab' | 'conditioning'
    title text,
    coach_note text,                                -- one line of WHY
    status text NOT NULL DEFAULT 'planned',         -- 'planned' | 'done' | 'skipped'
    exercises jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{name, canonical_id, prescription, logged, video_link}]
    adapted_from uuid,                              -- card this was adapted from (audit trail)
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),

    CONSTRAINT agent_workout_cards_pkey PRIMARY KEY (id),
    CONSTRAINT agent_workout_cards_user_id_fkey FOREIGN KEY (user_id)
        REFERENCES auth.users(id) ON DELETE CASCADE,
    CONSTRAINT agent_workout_cards_adapted_from_fkey FOREIGN KEY (adapted_from)
        REFERENCES public.agent_workout_cards(id) ON DELETE SET NULL,
    CONSTRAINT agent_workout_cards_status_check
        CHECK (status IN ('planned', 'done', 'skipped'))
);

CREATE INDEX IF NOT EXISTS agent_workout_cards_user_date_idx
    ON public.agent_workout_cards (user_id, card_date DESC);

ALTER TABLE public.agent_workout_cards ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own cards"
    ON public.agent_workout_cards FOR SELECT
    USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own cards"
    ON public.agent_workout_cards FOR INSERT
    WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own cards"
    ON public.agent_workout_cards FOR UPDATE
    USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own cards"
    ON public.agent_workout_cards FOR DELETE
    USING (auth.uid() = user_id);
