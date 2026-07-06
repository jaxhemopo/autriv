# Pre-TestFlight audit — 2026-07-06

Three sweeps (RN client, edge functions, prod infra). All BLOCKER/HIGH findings **fixed in this commit**; deploy list below.

## Fixed in this commit
| Sev | What | Fix |
|---|---|---|
| BLOCKER | revenuecat-webhook failed OPEN when secret env unset (anyone could set is_premium) + logged the secret | Fail closed, secret logging removed, malformed body → 400 |
| HIGH | eas.json production env baked literal placeholder strings → launch crash on TestFlight build | Real Supabase URL + anon key (public-by-design) |
| HIGH | Account deletion didn't delete the account (Apple 5.1.1(v) rejection) + missed all agent tables | New delete-account function (25 tables + auth.admin.deleteUser), screen wired to it |
| HIGH | resolve-exercise-demo: any-header auth, cross-user card_id writes, unbounded model calls | Service-key/JWT+ownership, 15-exercise cap, loop try/catch |
| HIGH | openai-chat/vision: client-chosen model, no metering (open cost hole) | gpt-4o/4o-mini allowlist, max_tokens ≤2000, 60/day via usage_limits, generic errors |
| MEDIUM | coach-chat prompt: NO anti-injection line for user-authored packet content; 3 corrupted text fragments (M-031 residue) | DATA-NOT-INSTRUCTIONS block added; fragments repaired; re-baselined 17,444 tok |
| MEDIUM | Upstream error bodies leaked to client (openai-*, ai-agent) | Stripped, logged server-side |

## Jax actions before submitting
1. **Deploy** (order matters — delete-account before the client build ships):
   `npx supabase functions deploy coach-chat memory-maintenance onboarding-intake resolve-exercise-demo revenuecat-webhook openai-chat openai-vision delete-account --no-verify-jwt=false...` — deploy each individually as before; use `--no-verify-jwt` ONLY for: coach-chat, memory-maintenance, revenuecat-webhook, resolve-exercise-demo.
2. **Verify `REVENUECAT_WEBHOOK_AUTH_HEADER` secret is set** in Supabase (webhook now rejects everything without it — check RevenueCat dashboard header matches).
3. `deno test --no-check --no-config supabase/functions/_shared/` must be green (baselines re-set).
4. Run the regression harness against deployed coach-chat (jax_mirror).
5. One **preview-profile EAS build** first — confirm the app boots and reaches Supabase (validates the eas.json fix) before the production build.
6. `npx supabase functions delete ai-agent openai-test` (retire dead endpoints; audit: LOW).
7. Strip `__DEV__` console.logs in OnboardingScreen/TrainingScreen/App.js/supabaseClient (LOW, cosmetic).
8. Post-TestFlight cleanup branch: orphaned files list in audit thread (LOW).

## Known-good (verified)
All 28 screens parse; zero broken imports; all navigate() targets resolve; permission strings complete (camera/photos/HealthKit/mic/FaceID); no secrets in client code; liability waiver force-gated; restore-purchases wired; new screens null-safe incl. airplane mode; budget accumulator + demo pipeline verified live in prod; RLS on all agent tables; both crons active; migration ledger in sync.

## Watch after deploy
- exercise_state/episodes/memories are all 0 rows — they populate on first chat turns after THIS deploy (the earlier test session ran against the pre-fold build).
- Cost: $3.14 in 48h was the duplicate-packet bug (fixed); expect ~6× lower per session. Free tier caps now enforce.
