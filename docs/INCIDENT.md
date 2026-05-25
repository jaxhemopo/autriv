# Incident Response

When users are hitting errors, crashes, or an outage.

## 1. Triage severity
| Sev | Looks like | Response |
| --- | --- | --- |
| **SEV1** | App unusable for many users (login broken, mass crash, backend down) | Drop everything; roll back now |
| **SEV2** | A key flow broken (meal logging, paywall, workouts) | Fix/roll back within the day |
| **SEV3** | Cosmetic, rare, or degraded-but-working | Schedule a normal fix |

When unsure, treat it as one level higher.

## 2. Where to look
- **Crashes:** App Store Connect → Apps → Autriv → Crashes. (Sentry once wired —
  audit #1 — gives screen/version/stack directly.)
- **API / DB errors:** Supabase dashboard → Logs (Postgres, Auth, Edge Functions).
- **AI features:** Edge function logs (`openai-chat`, `openai-vision`, `ai-agent`).
  Common cause: expired/over-quota `OPENAI_API_KEY`.
- **Subscriptions / paywall:** RevenueCat dashboard → events & charts; check the
  `revenuecat-webhook` function logs.
- **Recent change?** Check what last shipped on each surface (OTA update, native
  build, edge function). Most incidents correlate with the most recent deploy.

## 3. Stop the bleeding
- Caused by a deploy → **[ROLLBACK.md](./ROLLBACK.md)** for the matching surface.
- Not a deploy → mitigate at the cause (rotate a leaked/expired key, raise a quota,
  disable a feature path via OTA).

## 4. Common levers
- **Rotate OpenAI key:** issue a new key, `supabase secrets set OPENAI_API_KEY=… `,
  redeploy the affected functions, revoke the old key.
- **Rotate Supabase anon/keys:** rotate in the dashboard, update `.env.production`
  **and** EAS env, then OTA/build. (Anon key is public-safe but rotate if leaked
  alongside anything sensitive.)
- **Supabase quota hit (free tier):** check usage in the dashboard; upgrade the plan
  or shed load. Watch DB size, egress, and edge invocations.
- **Auth tokens won't decrypt after a release:** suspect `utils/LargeSecureStore.js`;
  it migrates legacy records on read — verify that path before forcing re-login.

## 5. After resolution
- [ ] Write a short timeline: what happened, when, user impact, root cause, fix.
- [ ] File follow-ups so the same class of failure can't recur (e.g. a test, a guard,
      an alert).
- [ ] If users were materially affected, decide on comms.
