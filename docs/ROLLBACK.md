# Rollback

Reverse a bad deploy. Match the rollback to the surface you shipped on
(see [DEPLOY.md](./DEPLOY.md)). **Speed matters more than tidiness — stop the bleeding first.**

## OTA update gone bad (fastest path)
The last `eas update` is breaking clients. Republish the previous good update to the
same branch so devices pull it on next launch:
```bash
eas update:list --branch production        # find the last known-good update group
eas update:republish --group <good-group-id> --branch production
```
- This is the primary lever for JS regressions — effect is near-immediate (next launch).
- If even the previous update is suspect, republish an older known-good group.
- An OTA update **cannot** fix a crash that's in the embedded native build — that needs
  a new build (below) or a halt of the release.

## Native build gone bad (already in App Review or released)
You cannot un-ship a binary. Options, fastest first:
1. **OTA patch** if the bug is in JS — ship a corrective `eas update` (above).
2. **Halt phased release** in App Store Connect to cap exposure.
3. **Expedite a fixed build**: bump build number, `eas build` + `eas submit`, request
   expedited review if user-facing/severe.

## Edge function gone bad
Redeploy the previous known-good version from git:
```bash
git checkout <last-good-sha> -- supabase/functions/<name>
supabase functions deploy <name>
git checkout HEAD -- supabase/functions/<name>   # restore working tree
```
- If a secret change caused it, re-set the prior value with `supabase secrets set`.

## Database migration gone bad
- Migrations are forward-only; **do not** hand-edit prod tables under pressure.
- Apply a new corrective migration that reverses the change. Restore from a Supabase
  point-in-time backup only as a last resort (data loss window).

## After any rollback
- [ ] Confirm the fix on a cold launch.
- [ ] Note what shipped, what broke, and the rollback in the incident log
      (**[INCIDENT.md](./INCIDENT.md)**).
- [ ] Don't re-deploy the same artifact — fix forward on a branch with the root cause addressed.
