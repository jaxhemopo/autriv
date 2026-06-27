-- Phase A seed — lift Jax's plan prose into structured agent_program_state.
-- Idempotent: safe to re-run. Targets ONE account (the primary test athlete).
--
-- Source prose (user_profiles.target_timeline):
--   "8 weeks total, currently Week 1. Phase 1: Accumulation, Structural Density and Tissue
--    Resilience. Low-volume high-yield mechanical tension (3-4 specific lifts per session);
--    avoid high-rep junk volume and post-lift steady-state running."
-- Primary goal deadline (agent_goals): 2026-08-17 (rugby team report; sub-5:00 Bronco).
--
-- ⚠ TWO VALUES TO CONFIRM (only you know your real microcycle):
--   • week_anchor_date — Week 1 begins Mon 2026-06-22 (microcycle starts Monday; Aug 17 is a Mon).
--   • split            — index 0 = Monday. Today (Tue 06-23) = index 1 = 'upper' (matches today's card).

DO $$
DECLARE
    jax uuid := '6a4cff0c-8abe-4000-b513-0ed6323aa797';
BEGIN
    -- 1. Mark + register as a test persona (analytics isolation + harness allowlist).
    UPDATE public.user_profiles SET is_test = true WHERE user_id = jax;

    INSERT INTO public.agent_test_personas (user_id, persona_key, note)
    VALUES (jax, 'jax', 'Primary test athlete — 111kg rugby, return-to-team structural phase.')
    ON CONFLICT (persona_key) DO UPDATE SET user_id = EXCLUDED.user_id, note = EXCLUDED.note;

    -- 2. Archive any prior active plan, then insert the structured current state.
    UPDATE public.agent_program_state
       SET status = 'archived', updated_at = now()
     WHERE user_id = jax AND status = 'active';

    INSERT INTO public.agent_program_state (
        user_id, status, plan_exists,
        program_length_weeks, current_week, week_anchor_date,
        phase_index, phase_name, block_intent, target_date,
        split, phases, coach_rationale
    ) VALUES (
        jax, 'active', true,
        8, 1, DATE '2026-06-22',
        1, 'Accumulation',
        'Structural density & tissue resilience. Low-volume high-yield mechanical tension '
          || '(3-4 specific lifts per session); avoid high-rep junk volume and post-lift '
          || 'steady-state running.',
        DATE '2026-08-17',
        -- positional 7-day skeleton, index 0 = Monday; today_focus = split[(today - week_anchor_date) mod 7]
        '["lower","upper","conditioning","upper","lower","recovery","recovery"]'::jsonb,
        NULL,  -- phases arc reserved for the Phase 2 Runway
        'Phase 1 of an 8-week build to report in peak structural condition by Aug 17. Bias '
          || 'supported/unilateral tension over maximal axial load; remodel left calf/ankle '
          || 'and protect the rib cage. Lay aerobic base before sharpening the Bronco.'
    );
END $$;
