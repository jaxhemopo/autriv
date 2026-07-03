-- Phase B seed — jax_mirror memory-map fixtures.
--
-- WHY: gives the regression harness (Deno `_shared/*.test.ts` suite + the
-- `coach-web-tester/run-regression.mjs` live-coach replay) a deterministic
-- jax_mirror with content from the three NEW memory-map tables that the
-- Phase A seed (phase_a_jax_mirror_persona.sql) couldn't have anticipated:
--
--   - 1 'schedule' memory   (category=schedule, salience=5)
--         → gates the §5 scenario-1 fixture ("Friday card adapts to rugby
--           schedule without the user asking") and the revised-memory
--           scenario-3 fixture ("season's finished" → revise_memory
--           archives, no contradicting row).
--   - 1 week + 2 month episode rows
--         → gates the §5 scenario-5 fixture (LAST_MONTH present, RECENT
--           empty → coach references the layoff, prescribes a re-entry,
--           invents no specifics).
--   - 3 populated `agent_exercise_state` rows for `jax_mirror`
--         → gives the packet reader real last_logged / prev_logged /
--           best_logged numbers for "up from 16" prose tests (design §4).
--
-- Idempotent: re-running finds the mirror user (email lookup) and
-- wipe-then-re-inserts the three tables. Mirrors the §2 / §3 pattern in
-- phase_a_jax_mirror_persona.sql so re-runs after schema or fixture
-- changes leave the mirror in a clean fixed state.
--
-- Prereq: phase_a_jax_mirror_persona.sql has been run (creates the mirror
-- auth user + persona_key allowlist row). This script fails loudly if the
-- mirror is missing rather than silently no-op'ing — there's no value in
-- seeding fixture rows for a non-existent user.

DO $$
DECLARE
  m uuid;

  -- Fixture-deterministic canonical_ids for the exercise_state rows.
  -- No FK constraint on canonical_id (per the migration), so any UUID
  -- is fine — but fixed values keep the seed reproducible across runs
  -- (a debugger can grep for these strings and find them).
  c_bench     uuid := 'a1b2c3d4-e5f6-4000-a000-000000000001';
  c_squat     uuid := 'a1b2c3d4-e5f6-4000-a000-000000000002';
  c_deadlift  uuid := 'a1b2c3d4-e5f6-4000-a000-000000000003';

  -- Episode period dates anchored to the cycle 54 timeframe (Saturday
  -- 2026-07-04 was the cycle's tick-over reference). week_start is the
  -- Monday of the just-finished training week; month rows cover June
  -- (fully rolled up) + July (in flight, partial).
  week_start   date := '2026-06-29';
  week_end     date := '2026-07-05';
  june_start   date := '2026-06-01';
  june_end     date := '2026-06-30';
  july_start   date := '2026-07-01';
  july_end     date := '2026-07-31';
BEGIN
  -- Resolve the jax_mirror auth user (must already exist via phase_a).
  SELECT id INTO m FROM auth.users WHERE email = 'jnhemopo+jaxtest@gmail.com';
  IF m IS NULL THEN
    RAISE EXCEPTION 'jax_mirror user not found — run supabase/seeds/phase_a_jax_mirror_persona.sql first';
  END IF;

  -- Wipe prior mirror rows from the three new tables (re-runnable refresh).
  DELETE FROM public.agent_coach_memories WHERE user_id = m;
  DELETE FROM public.agent_episodes       WHERE user_id = m;
  DELETE FROM public.agent_exercise_state WHERE user_id = m;

  -- ────────────────────────────────────────────────────────────────────
  -- 1. Schedule memory (design §3, prompt-additions §5 scenario 1)
  --
  -- Content is the exact example sentence from the `remember` tool
  -- description in docs/coach-prompt-additions.md §1 — so the wiring
  -- session can assert against a memory that is BY CONSTRUCTION what the
  -- tool spec prompted the model to write.
  -- Salience 5 = shapes every week (sport schedule, per the docstring).
  -- ────────────────────────────────────────────────────────────────────
  INSERT INTO public.agent_coach_memories
    (user_id, category, content, salience, source, status, last_affirmed_at)
  VALUES (
    m, 'schedule',
    'Plays club rugby, games most Saturdays — legs need to be fresh Fridays.',
    5, 'conversation', 'active', now()
  );

  -- A second memory of lower salience, to exercise the per-user multi-row
  -- read path (the packet reader is supposed to surface up to 12 ranked
  -- by salience/recency; this gives the harness something to order).
  INSERT INTO public.agent_coach_memories
    (user_id, category, content, salience, source, status, last_affirmed_at)
  VALUES (
    m, 'equipment',
    'Trains at a commercial globo gym with a Smith machine but no cable column.',
    3, 'conversation', 'active', now()
  );

  -- ────────────────────────────────────────────────────────────────────
  -- 2. Episode row pair: one completed week + a prior full month + the
  --    in-flight July (partial) — matches the LAST_WEEK / LAST_MONTH
  --    packet slots in prompt-additions §4.
  --
  --    summary  ≤600 chars (check), but the write path enforces ≤400 on
  --              month rows specifically (per the migration comment).
  --    outlook  ≤300 chars, WEEK rows only (NULL on month rows).
  --    stats    jsonb rollup, computed in code (not model-written).
  -- ────────────────────────────────────────────────────────────────────
  INSERT INTO public.agent_episodes
    (user_id, period_type, period_start, period_end, summary, outlook, stats)
  VALUES
    -- Week row (the "previous training week" the packet's LAST_WEEK block renders).
    (m, 'week', week_start, week_end,
     'Solid upper/lower split — bench progressed from 16kg to 18kg top set; squat held at 80kg x5; adherence 4/4 sessions. Friday leg session was deliberately lower-volume ahead of the Saturday rugby match.',
     'Next week priorities: manage Friday leg freshness around the Saturday rugby schedule; sustain bench progression at the new 18kg top end without overreaching.',
     jsonb_build_object(
       'sessions_completed', 4,
       'sessions_planned',   4,
       'top_bench_kg',       18,
       'top_squat_kg',       80,
       'friday_adjusted',    true
     )),

    -- Month row: June 2026 (fully rolled up — drives the scenario-5
    -- "LAST_MONTH present, RECENT empty → references layoff" test when
    -- the regression harness wipes recent cards after seeding).
    (m, 'month', june_start, june_end,
     'June rolled up: bench up 12% across four weeks; squat stable around 80kg x5; deadlift unchanged; no missed weeks; one travel week with reduced volume but no skipped sessions.',
     NULL,
     jsonb_build_object(
       'weeks_covered',  4,
       'sessions_total', 17,
       'travel_weeks',   1,
       'top_bench_kg',   18
     )),

    -- Month row: July 2026 (in flight — gives LAST_MONTH a backstop
    -- when the harness rolls "today" forward into August for tests).
    (m, 'month', july_start, july_end,
     'July in flight: first training block landed (4/4 sessions); rugby schedule now active on Saturdays so Friday leg sessions are managed accordingly.',
     NULL,
     jsonb_build_object(
       'weeks_covered', 1,
       'sessions_total', 4,
       'in_flight',     true,
       'rugby_active',  true
     ));

  -- ────────────────────────────────────────────────────────────────────
  -- 3. Populated agent_exercise_state rows (3 movements, all keyed to
  --    fixture-deterministic canonical_ids above so test code can
  --    reference them by id if needed).
  --
  -- last_logged / prev_logged mirror the "up from 16" prose contract
  -- (design §4). best_logged carries a date via the exercise_state
  -- fold helper's annotateWithDate convention; sessions_count matches
  -- the actual delta from prev to last.
  -- ────────────────────────────────────────────────────────────────────
  INSERT INTO public.agent_exercise_state
    (user_id, canonical_id, display_name, last_logged, prev_logged, best_logged,
     sessions_count, last_seen_date)
  VALUES
    -- Bench Press: 16kg → 18kg (progress) on 2026-07-02.
    (m, c_bench, 'Bench Press',
     jsonb_build_object('top_weight', 18, 'reps', 8, 'felt', 'easy',     'date', '2026-07-02'),
     jsonb_build_object('top_weight', 16, 'reps', 8, 'felt', 'hard',     'date', '2026-06-25'),
     jsonb_build_object('top_weight', 18, 'reps', 8, 'felt', 'easy',     'date', '2026-07-02'),
     5, '2026-07-02'::date),

    -- Back Squat: held steady at 80kg x5; best is an older 82kg from June.
    (m, c_squat, 'Back Squat',
     jsonb_build_object('top_weight', 80, 'reps', 5, 'felt', 'moderate', 'date', '2026-07-01'),
     jsonb_build_object('top_weight', 80, 'reps', 5, 'felt', 'moderate', 'date', '2026-06-24'),
     jsonb_build_object('top_weight', 82, 'reps', 5, 'felt', 'easy',     'date', '2026-06-10'),
     6, '2026-07-01'::date),

    -- Romanian Deadlift: stable 60kg x8; slight regression in best from 62→60
    -- so the packet has a "back down to 60" example for prose variety.
    (m, c_deadlift, 'Romanian Deadlift',
     jsonb_build_object('top_weight', 60, 'reps', 8, 'felt', 'easy',     'date', '2026-06-30'),
     jsonb_build_object('top_weight', 60, 'reps', 8, 'felt', 'easy',     'date', '2026-06-23'),
     jsonb_build_object('top_weight', 62, 'reps', 8, 'felt', 'moderate', 'date', '2026-06-02'),
     4, '2026-06-30'::date);

  RAISE NOTICE 'phase_b memory fixtures loaded for jax_mirror (%): 2 memories, 3 episodes, 3 exercise_state rows', m;
END $$;
