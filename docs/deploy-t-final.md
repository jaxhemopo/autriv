# Deploy runbook — T-FINAL coach-chat wiring (2026-07-03)

Everything is committed and statically verified. Two functions to deploy, one
gate to run, one rollback if red. Run from the repo root on your machine.

## 0. Pre-flight (once)

```bash
cd ~/projects/autriv
deno test --no-check --no-config supabase/functions/_shared/   # expect all green incl. re-baselined prompt_budget
```

## 1. Deploy memory-maintenance (new function — nothing calls it until step 2)

```bash
npx supabase functions deploy memory-maintenance --no-verify-jwt --project-ref obxooyvmaxyypvdnqpgd
```

`--no-verify-jwt` because it's called server-to-server with the service key
(the function validates the header itself; same posture as resolve-exercise-demo).

## 2. Deploy coach-chat (the wired version)

```bash
npx supabase functions deploy coach-chat --no-verify-jwt --project-ref obxooyvmaxyypvdnqpgd
```

## 3. Regression gate — immediately

```bash
cd coach-web-tester
COACH_EMAIL=jnhemopo+jaxtest@gmail.com COACH_PASSWORD='AutrivTest!9217' DATE=$(date +%F) node run-regression.mjs
```

Green bar to check beyond the usual: the packet dump should show `memories`
(with 8-char ids), `exercise_state`, `last_week`/`last_month` (null is fine for
a fresh persona); a turn that mentions something durable ("games most
Saturdays") should produce a `remember` step in the trace; `usage_limits`
should show `coach_turns_today` incrementing.

## 4. Rollback (only if red)

The last committed-and-711-green prompt state is commit `d375646`:

```bash
git stash    # parks the wired version, loses nothing
git checkout d375646 -- supabase/functions/coach-chat/index.ts
npx supabase functions deploy coach-chat --no-verify-jwt --project-ref obxooyvmaxyypvdnqpgd
git checkout HEAD -- supabase/functions/coach-chat/index.ts && git stash pop
```

Then ping the strong-model session with the harness output.

## 5. After green

- Tell Titan: "T-FINAL deployed, un-pend the T10 §5 scenarios" (his brief already says this is the cue).
- Watch `coach_usage_log` + `usage_limits` for a day: `coach_turns_today` should track turns 1:1.
- First athlete turn of next week should produce an `agent_episodes` week row (memory-maintenance log will show it).
- Budget knobs live in `coach_tier_config` (free 10/day $0.50/mo, premium 60/day $5/mo) — tune with SQL, no redeploy.
