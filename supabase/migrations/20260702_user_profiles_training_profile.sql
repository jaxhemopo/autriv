-- 2026-07-02 — user_profiles: training profile columns for the agentic onboarding flow
-- (B-003 design doc: docs/onboarding-context-capture.md)
--
-- Fully additive. Adds 8 nullable / defaulted columns to user_profiles; existing rows
-- are NOT touched and NOT backfilled. New users get NULLs until they complete the new
-- flow (onboarding_complete_v2 ships as false). Legacy `level integer` and
-- `target_timeline text` columns are left alone — they already exist; onboarding just
-- needs to start writing them.
--
-- Why now: the coach-chat context packet currently has zero training-profile awareness
-- (equipment, days/week, session length, preferences). Today the model reasons blind on
-- every programming decision that should be driven by those facts. Once this migration
-- is applied, _shared/coach.ts projects the new columns into a `training_profile` block
-- on the context packet (B-003 step 1, committed in this same atomic change) so the model
-- can reason about exercise selection without relying on guesses.
--
-- Hard constraint reminder: this migration is ADDITIVE ONLY. Legacy columns, types,
-- constraints, RLS policies, and stored procedures on user_profiles are untouched.
-- Re-running is safe (every ADD COLUMN uses IF NOT EXISTS, every CHECK uses DO blocks).

-- 1. equipment_access — drives workout-gen equipment filter (see §6.2 of design doc)
ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS equipment_access text;

-- 2. training_days_per_week — drives program structure (full-body / upper-lower / PPL / bro)
ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS training_days_per_week smallint;

-- 3. preferred_session_minutes — drives session density (compound-only short vs accessory-rich long)
ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS preferred_session_minutes smallint;

-- 4. preferred_training_window — drives proactive attentiveness timing (Phase 3 alignment)
ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS preferred_training_window text;

-- 5. movement_dislikes — soft preference signal; resolver skips these in workout gen
ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS movement_dislikes jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 6. motivation_text — coach voice input (urgent vs steady), NOT for workout selection
ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS motivation_text text;

-- 7. onboarding_complete_v2 — distinguishes users who finished the new flow
-- Not-null with a defined default so downstream reads are safe; legacy users keep
-- onboarding_complete=true and get onboarding_complete_v2=false until they hit step 6+.
ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS onboarding_complete_v2 boolean NOT NULL DEFAULT false;

-- 8. onboarding_tags — catch-all jsonb for model-extracted conversational tags
ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS onboarding_tags jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ---------------------------------------------------------------------------
-- CHECK constraints (all permissive, additive — DO blocks keep re-runs idempotent).
-- PostgreSQL refuses plain ADD CONSTRAINT on a column that may already have the
-- constraint, so wrap each in a DO block that checks pg_constraint first.
-- ---------------------------------------------------------------------------

-- equipment_access: 6-value enum from design doc §5.1 + null
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'user_profiles_equipment_access_check'
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT user_profiles_equipment_access_check
            CHECK (equipment_access IS NULL OR equipment_access IN (
                'commercial_gym', 'home_gym_full', 'barbell_dumbbells',
                'dumbbells_only', 'bodyweight_only', 'mixed'
            ));
    END IF;
END $$;

-- training_days_per_week: integer 2..7 per design doc §2.1
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'user_profiles_training_days_per_week_check'
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT user_profiles_training_days_per_week_check
            CHECK (training_days_per_week IS NULL
                OR (training_days_per_week >= 2 AND training_days_per_week <= 7));
    END IF;
END $$;

-- preferred_session_minutes: 15..120 per design doc §2.1
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'user_profiles_preferred_session_minutes_check'
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT user_profiles_preferred_session_minutes_check
            CHECK (preferred_session_minutes IS NULL
                OR (preferred_session_minutes >= 15 AND preferred_session_minutes <= 120));
    END IF;
END $$;

-- preferred_training_window: 4-value enum from design doc §4 step 6 + null
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'user_profiles_preferred_training_window_check'
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT user_profiles_preferred_training_window_check
            CHECK (preferred_training_window IS NULL OR preferred_training_window IN (
                'morning', 'midday', 'evening', 'late'
            ));
    END IF;
END $$;

-- motivation_text: ≤500 chars per design doc §5.1
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'user_profiles_motivation_text_length_check'
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT user_profiles_motivation_text_length_check
            CHECK (motivation_text IS NULL OR char_length(motivation_text) <= 500);
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Comments (durable self-documentation — additive, no functional impact).
-- ---------------------------------------------------------------------------
COMMENT ON COLUMN public.user_profiles.equipment_access IS
    'Gym-equipment access tier for workout-gen filter. Values: commercial_gym | home_gym_full | barbell_dumbbells | dumbbells_only | bodyweight_only | mixed. NULL = legacy user (no onboarding v2 yet).';
COMMENT ON COLUMN public.user_profiles.training_days_per_week IS
    'Available training days per week (2..7). NULL = legacy user or skipped step 6.';
COMMENT ON COLUMN public.user_profiles.preferred_session_minutes IS
    'Target session length in minutes (15..120). NULL = legacy user.';
COMMENT ON COLUMN public.user_profiles.preferred_training_window IS
    'Preferred time-of-day for training. Values: morning | midday | evening | late. NULL = legacy user.';
COMMENT ON COLUMN public.user_profiles.movement_dislikes IS
    'Soft preference signal — model-extracted strings of movements the athlete wants to avoid. Resolver / workout-gen skip these. Defaults to empty array. Per design doc §7 rule 6, this is a preference NOT a hard ban.';
COMMENT ON COLUMN public.user_profiles.motivation_text IS
    'Free-text reason for training now (≤500 chars). Drives coach voice, NOT workout selection. NULL = legacy user.';
COMMENT ON COLUMN public.user_profiles.onboarding_complete_v2 IS
    'True iff athlete completed the v2 onboarding flow (steps 6 + 7). Distinct from legacy onboarding_complete flag — both are true for users who completed v2, but legacy users keep onboarding_complete=true with v2=false indefinitely until they hit step 6+. Safe to deprecate after 90 days.';
COMMENT ON COLUMN public.user_profiles.onboarding_tags IS
    'Freeform jsonb catch-all for model-extracted tags from the conversational intake (step 7). Defaults to empty object.';

-- ---------------------------------------------------------------------------
-- Indexes (additive, small, targeted). Helps the few queries that read these
-- columns. Most reads today go through user_id (the primary key); these are
-- forward-looking for when segmentation / analytics queries land.
-- ---------------------------------------------------------------------------

-- Low-cardinality enum columns — btree is fine; could move to partial indexes
-- if analytics traffic grows.
CREATE INDEX IF NOT EXISTS idx_user_profiles_equipment_access
    ON public.user_profiles (equipment_access)
    WHERE equipment_access IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_profiles_preferred_training_window
    ON public.user_profiles (preferred_training_window)
    WHERE preferred_training_window IS NOT NULL;

-- onboarding_complete_v2 is the gating flag for the legacy-user "fill in your
-- training profile" banner; partial index keeps it cheap as the cohort grows.
CREATE INDEX IF NOT EXISTS idx_user_profiles_onboarding_complete_v2_false
    ON public.user_profiles (user_id)
    WHERE onboarding_complete_v2 = false;
