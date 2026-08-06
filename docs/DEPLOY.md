# Deploy

How to ship Autriv (iOS, bundle `com.autriv.app`, ASC app id `6730040130`).

There are **three independent deploy surfaces**. Pick the smallest one that covers your change.

| Change is… | Use | Reaches users |
| --- | --- | --- |
| JS/TS only (no new native module, no config plugin) | **OTA update** (`eas update`) | Next app launch |
| New native dep, permission, SDK/config change, or version bump | **Native build + submit** | After App Review |
| Edge function / backend logic | **Supabase deploy** | Immediately |

## 1. Pre-flight (every deploy)
- [ ] On `main`, clean working tree, changes reviewed/merged.
- [ ] `npm run lint` reviewed (see baseline note in repo — don't add new errors).
- [ ] `npx tsc --noEmit` passes.
- [ ] `npx expo-doctor` is clean.
- [ ] `.env.production` points at the **production** Supabase URL/anon key.

## 2. OTA update (JS-only changes)
```bash
eas update --branch production --message "<what changed>"
```
- Only ships the JS bundle; cannot deliver native changes. If you added a native
  module or changed `app.json`/config plugins, you **must** do a full build (§3).
- The runtime version must match the installed build, or clients won't pick it up.

## 3. Native build + App Store submit
```bash
# bump version/build first
#   app.json: expo.version (user-facing) and expo.ios.buildNumber
eas build --platform ios --profile production   # autoIncrement is on in eas.json
eas submit --platform ios --profile production   # uploads to ASC app 6730040130
```
- Then in App Store Connect: attach build to a version, submit for review.
- Prefer **phased release** so a regression hits a fraction of users first.

## 4. Supabase Edge Functions
```bash
supabase functions deploy <name>   # openai-chat | openai-vision | ai-agent | revenuecat-webhook
```
- Secrets (e.g. `OPENAI_API_KEY`) are set with `supabase secrets set KEY=… ` — never
  commit them. Verify with `supabase secrets list`.
- Deploys are immediate and affect the live app. Test against a non-prod project first
  if the change is risky.

## 5. Post-deploy verification
- [ ] Cold-launch the app: login works (token decrypts), home screen loads.
- [ ] Exercise the changed path end-to-end.
- [ ] Watch crash/error signal (App Store Connect → Crashes; Sentry once wired).
- [ ] Watch Supabase logs / edge function logs for new error spikes.

If something is wrong → **[ROLLBACK.md](./ROLLBACK.md)**.
