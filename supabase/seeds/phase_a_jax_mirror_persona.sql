-- Phase A test infra — "jax_mirror" persona.
-- WHY: the regression runner (coach-web-tester/run-regression.mjs) signs in with
-- email + password, but the real Jax account is Google-OAuth only (no password to give it).
-- This mints a password-auth account that is a FAITHFUL CLONE of Jax's data so the harness
-- can replay transcripts against a Jax-equivalent athlete without touching the real account.
--
-- Idempotent: re-running finds the existing auth user by email, wipes its domain rows, and
-- re-clones fresh from the live Jax record. Safe to re-run after Jax's data changes.
--
-- Login: jnhemopo+jaxtest@gmail.com / AutrivTest!9217   (shared test password)
-- persona_key: jax_mirror   (registered in agent_test_personas → harness allowlist)

DO $$
DECLARE
  jax uuid := '6a4cff0c-8abe-4000-b513-0ed6323aa797';  -- live Jax (Google-OAuth)
  m   uuid;                                             -- the mirror
BEGIN
  -- 1. Find-or-create the password auth user (replicates the shape of a working email persona:
  --    aud/role=authenticated, encrypted_password set, email confirmed, empty token strings,
  --    matching auth.identities row with provider=email).
  SELECT id INTO m FROM auth.users WHERE email = 'jnhemopo+jaxtest@gmail.com';
  IF m IS NULL THEN
    m := gen_random_uuid();
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', m, 'authenticated', 'authenticated',
      'jnhemopo+jaxtest@gmail.com',
      extensions.crypt('AutrivTest!9217', extensions.gen_salt('bf')),
      now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Jax (mirror)"}',
      now(), now(), '', '', '', ''
    );
    INSERT INTO auth.identities (id, provider_id, user_id, identity_data, provider,
                                 last_sign_in_at, created_at, updated_at)
    VALUES (gen_random_uuid(), m::text, m,
            jsonb_build_object('sub', m::text, 'email', 'jnhemopo+jaxtest@gmail.com'),
            'email', now(), now(), now());
  END IF;

  -- 2. Wipe any prior mirror domain data (re-runnable refresh).
  DELETE FROM agent_workout_cards WHERE user_id = m;
  DELETE FROM agent_goals         WHERE user_id = m;
  DELETE FROM biomechanics_ledger WHERE user_id = m;
  DELETE FROM readiness_check      WHERE user_id = m;
  DELETE FROM agent_program_state WHERE user_id = m;

  -- 3. Profile (override username/full_name/is_test; clone the rest).
  INSERT INTO user_profiles (user_id, username, gender, weight, height, goal, profile_image,
                             age, target_timeline, fitness_plans, updated_at, level,
                             activity_level_choice, daily_burn_assumption, full_name, is_premium, is_test)
  SELECT m, 'jax_mirror', gender, weight, height, goal, profile_image, age, target_timeline,
         fitness_plans, now(), level, activity_level_choice, daily_burn_assumption,
         'Jax (mirror)', is_premium, true
  FROM user_profiles WHERE user_id = jax
  ON CONFLICT (user_id) DO UPDATE SET
     target_timeline = EXCLUDED.target_timeline, fitness_plans = EXCLUDED.fitness_plans,
     weight = EXCLUDED.weight, height = EXCLUDED.height, goal = EXCLUDED.goal,
     age = EXCLUDED.age, is_test = true, updated_at = now();

  -- 4. Clone domain rows with fresh PKs (adapted_from nulled — lineage is display-only).
  INSERT INTO agent_goals (id, user_id, goal_text, metric, target_value, deadline, status, created_at, updated_at)
  SELECT gen_random_uuid(), m, goal_text, metric, target_value, deadline, status, created_at, updated_at
  FROM agent_goals WHERE user_id = jax;

  INSERT INTO biomechanics_ledger (id, user_id, body_part, description, restriction_type,
                                   tactical_adjustment, severity, status, noted_date, created_at)
  SELECT gen_random_uuid(), m, body_part, description, restriction_type, tactical_adjustment,
         severity, status, noted_date, created_at
  FROM biomechanics_ledger WHERE user_id = jax;

  INSERT INTO agent_workout_cards (id, user_id, card_date, workout_type, title, coach_note,
                                   status, exercises, adapted_from, created_at, updated_at)
  SELECT gen_random_uuid(), m, card_date, workout_type, title, coach_note, status, exercises,
         NULL, created_at, updated_at
  FROM agent_workout_cards WHERE user_id = jax;

  INSERT INTO readiness_check (id, user_id, check_date, soreness, joint_stiffness, sleep_energy, note, source, created_at)
  SELECT gen_random_uuid(), m, check_date, soreness, joint_stiffness, sleep_energy, note, source, created_at
  FROM readiness_check WHERE user_id = jax;

  -- 5. Program state (the Phase A spine).
  INSERT INTO agent_program_state (user_id, status, plan_exists, program_length_weeks, current_week,
                                   week_anchor_date, phase_index, phase_name, block_intent, target_date,
                                   split, phases, coach_rationale)
  SELECT m, 'active', plan_exists, program_length_weeks, current_week, week_anchor_date, phase_index,
         phase_name, block_intent, target_date, split, phases, coach_rationale
  FROM agent_program_state WHERE user_id = jax AND status = 'active';

  -- 6. Register in the harness allowlist.
  INSERT INTO agent_test_personas (user_id, persona_key, note)
  VALUES (m, 'jax_mirror', 'Password-auth mirror of Jax (Google-OAuth) for the email/password regression harness.')
  ON CONFLICT (persona_key) DO UPDATE SET user_id = EXCLUDED.user_id, note = EXCLUDED.note;

  RAISE NOTICE 'jax_mirror ready: %', m;
END $$;
