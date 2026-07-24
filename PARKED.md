# ⏸️ AUTRIV — PARKED

**Status:** Parked / archived. **Date:** 2026-07-24. **Decision by:** Jackson.

## Why
Not generating revenue, and the path to meaningful revenue is a large,
sustained effort. Focus and hours are going to **Digital Swish** (the agency)
where there's a partner actively closing and a faster path to cash. Autriv is
a live App Store asset kept as a call option, not an active project.

## What "parked" means here
- **No active development.** No feature work, no "Mauri"/agentic-coach revamp.
- **The Titan self-improvement loop is OFF.** As of 2026-07-24 there are no
  scheduled tasks and no local cron/launchd agent firing on this repo. Do not
  re-arm a loop against this app without a real verifier floor (see below).
- Live app stays up on the App Store; subscriptions (RevenueCat) untouched.

## State at park time
- **Branch:** `feat/memory-map`, **29 commits ahead of origin** (UNPUSHED).
- **Uncommitted working-tree changes at park:** app.json,
  supabase/functions/coach-chat/index.ts,
  supabase/functions/_shared/prompt_budget.test.ts,
  supabase/functions/onboarding-plan/pure.ts, plus untracked
  supabase/functions/_shared/coaching_doctrine.ts (+ .test.ts).
- **Last commit:** 95410be 2026-07-22 18:35:12 +0900 docs: refresh HANDOFF — weekly-review, safety screen, Big lifts, doctrine task
- Stray test artifacts in root (test-clip.png, test2.png, test3.png) — safe to bin.

## ⚠️ Before you walk away (preserve the work)
1. Commit or stash the working-tree changes above (don't lose coaching_doctrine).
2. `git push` `feat/memory-map` to origin so the 29 unpushed commits are backed up.
3. Optionally move this folder into `projects/Archive/`.

## If you ever revive
- Prod branch is `main` (protected). Needs Node 20, a root `.env`, Xcode build.
- **No test/lint on `main`** — if you want any autonomous loop later, build the
  verifier floor (CI + smoke test + lint) FIRST. Convergence ≠ correctness.
- App Store: https://apps.apple.com/jp/app/autriv/id6757311791
