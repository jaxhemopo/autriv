# Autriv Coach — Web Tester

A **disposable** thin client for driving the agentic coach (Phase 0/1) from any browser,
without a TestFlight build. Per `docs/phase-1-spec.md` §8: the brain lives in Supabase
Edge Functions; this UI is throwaway and gets deleted once the native screens exist.

It talks to the deployed edge functions on **Autriv-Prod**:
- `get-context-packet` — read-only context assembly
- `generate-workout-card` — LLM card writer + safety backstop
- `render-workout-card` — persist a hand-written card through the backstop

…and to the `biomechanics_ledger`, `readiness_check`, `agent_workout_cards` tables
directly (RLS scopes everything to the signed-in user).

## Run locally

```bash
cd coach-web-tester
npm install
npm run dev
# open http://localhost:3000
```

`.env.local` is already filled in with the Autriv-Prod URL + publishable key (safe to
expose — RLS enforces access). Sign in with your real Autriv account (password, or the
"magic link" button if you don't have a password set).

## Deploy to Vercel (optional — use it from your phone)

```bash
npm i -g vercel
vercel            # link + preview deploy
vercel --prod     # production URL
```

Set the two env vars in the Vercel project settings (same as `.env.local`):
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

For the **magic link** to work on a deployed URL, add that URL to Supabase →
Authentication → URL Configuration → Redirect URLs.

## Smoke test (no GEMINI key needed)

1. **Injuries** tab → add a `severe` injury with restriction `spinal_compression`.
2. **Readiness** tab → set the three scales, save.
3. **Today's card** tab → "Inspect context packet" → confirm your profile, the injury,
   and readiness all show up.

## Full test (needs `GEMINI_API_KEY`)

Set the secret on the project (Supabase → Project Settings → Edge Functions → Secrets,
or `supabase secrets set GEMINI_API_KEY=...`). Then "Generate today's card". With the
severe `spinal_compression` injury active, ask for a heavy lower-body session and watch
the backstop reject barbell squats/deadlifts and force a regeneration.
