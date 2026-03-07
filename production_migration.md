# Production Migration Plan: Dev -> Prod 🚀

This guide outlines the steps to clone your current development Supabase project (`trueform-dev`) to a new, clean "Production" project (`trueform-prod`) for Apple submission.

## Phase 1: Create Production Project
1.  Log in to the [Supabase Dashboard](https://supabase.com/dashboard).
2.  Click **"New Project"**.
3.  **Name**: `TrueForm` (or `Autriv` - whatever the public app name is).
4.  **Region**: Choose the same region as your dev project (e.g., US East) for best latency match.
5.  **Plan**: Select **Free** (Tier limits: 500MB database, 1GB file storage, 50k monthly active users - ample for launch).
6.  **Password**: Generate a strong database password and **save it safely**. You will need this for the migration commands.
7.  Wait for the database to finish provisioning (takes ~2 minutes).

## Phase 2: Dump Schema & Seed Data (✅ DONE)
**I have already run these commands for you!** The files are ready in your `supabase/` folder:
- `supabase/production_schema.sql` (Full Schema)
- `supabase/production_seed_data.sql` (Seed Data)

You can skip strictly to Phase 3.

*(For reference, this is what I ran:)*
```bash
# Dump Schema
/opt/homebrew/opt/postgresql@17/bin/pg_dump --clean --if-exists --schema-only "YOUR_DB_URL" > supabase/production_schema.sql

# Dump Seed Data
/opt/homebrew/opt/postgresql@17/bin/pg_dump --data-only --column-inserts -t workout_plans -t exercises -t food_database -t nutrition_targets "YOUR_DB_URL" > supabase/production_seed_data.sql
```

## Phase 3: Restore to Production
Now we apply these files to your new Production project.

1.  **Get Prod Connection String**: Go to your **New Production Project** -> Settings -> Database -> Connection String -> URI.
2.  **Run Restore**:

```bash
# 1. Apply Schema
psql "YOUR_PROD_DB_CONNECTION_STRING" < supabase/production_schema.sql

# 2. Apply Seed Data
psql "YOUR_PROD_DB_CONNECTION_STRING" < supabase/production_seed_data.sql
```

*> Note: If you don't have `psql` locally, you can paste the content of these SQL files into the SQL Editor of your new project, but the files might be large.*

## Phase 4: Storage & Config
Some things don't transfer with SQL and need manual setup in the Dashboard.

1.  **Storage Buckets**:
    *   The SQL migration *should* create the `storage.buckets` entries, but verify in **Storage** tab.
    *   Ensure `meal-images` and `profile-images` exist.
    *   Ensure they are set to **Public** if required (Profile images usually are).

2.  **Auth Settings**:
    *   Go to **Authentication -> Providers**.
    *   **Email**: Enable. *Critical: Turn OFF "Confirm email" if you want frictionless onboarding for App Review, or keep it on but ensure you provide a verified test account to Apple.*
    *   **Apple**: Configure with your Bundle ID (`com.autriv.app`) and Service ID.
    *   **Google**: Add your iOS Client IDs.

3.  **Edge Functions (if any)**:
    *   If you have deployed functions (like `openai-proxy`), you need to deploy them to the new project.
    *   `supabase link --project-ref <NEW_PROD_REF>` (Careful, this switches your local CLI context).
    *   `supabase functions deploy <function_name>`
    *   **Set Secrets**: `supabase secrets set OPENAI_API_KEY=sk-... --project-ref <NEW_PROD_REF>`

## Phase 5: Build & Submit
1.  **Update `.env`**:
    *   Change `EXPO_PUBLIC_SUPABASE_URL` to the **NEW** Production URL.
    *   Change `EXPO_PUBLIC_SUPABASE_ANON_KEY` to the **NEW** Production Anon Key.
2.  **Update EAS Secrets**:
    *   If you build with EAS, update the secrets there too: `eas secret:push`.
3.  **Increment Build Number**:
    *   Update `app.json` / `app.config.js` version code.
4.  **Build**:
    *   `eas build --platform ios`

## Checklist Before Submission ✅
- [ ] Production DB has Schema + Seed Data (Programs/Exercises).
- [ ] Production DB has NO test users (clean slate).
- [ ] Storage buckets exist.
- [ ] Auth providers (Apple/Google) configured for Prod project.
- [ ] App is pointing to Prod URL/Anon Key.
- [ ] You have created **one** test account in Prod for Apple Reviewers to use.
