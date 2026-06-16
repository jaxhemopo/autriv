# CLAUDE.md — Autriv

Guidance for Claude when working in this repo. Keep this file accurate; update it when structure or conventions change.

## What this is

Autriv is a **live App Store** iOS app (React Native + Expo). It does two things today:
1. **Nutrition tracking** (mature, well-structured) — AI vision/voice/text meal logging, barcode scan, macro calculation.
2. **Training / workout planning** (underused, less developed) — programs, workout generation, progression tracking.

`main` is the production branch that ships to the App Store. Treat it as protected — never commit experimental work directly to `main`; branch off it.

### Where we're headed (context, do not build unprompted)
Long-term goal is to revamp Autriv into an **agentic, context-aware training coach**. Principle: the **structured Supabase database is the source of truth**, with an LLM layer on top that reads/writes that data through tools and adapts the plan day-to-day. Design rule: *structured surfaces for DOING, conversation for CHANGING* — the model edits workout objects, it does not hold the plan in a chat transcript. A possible rename to "Mauri" is under consideration. Don't act on this section without an explicit request.

## Stack

- **Frontend:** React Native 0.81.5, React 19, Expo SDK 54. Mostly `.js` files (some `.ts`); `tsconfig.json` present but the codebase is not fully typed.
- **Navigation:** React Navigation — bottom tabs + stack navigators (see `App.js`).
- **Backend:** Supabase (Postgres + Auth + Realtime + Edge Functions in Deno).
- **AI:** runs server-side in Supabase Edge Functions (OpenAI GPT-4o vision/chat; the `ai-agent` function currently calls Gemini). API keys live as Supabase secrets, NOT in the app.
- **Other native:** Apple Health, RevenueCat (subscriptions), Skia + Reanimated (charts/animation), expo-secure-store, expo-camera.

## Running it

- Requires **Node 20 LTS**.
- Needs a `.env` at repo root (gitignored). Required vars actually read by code:
  - `EXPO_PUBLIC_SUPABASE_URL`
  - `EXPO_PUBLIC_SUPABASE_ANON_KEY`
  - `EXPO_PUBLIC_APP_NAME` (optional, defaults to "Autriv")
- **Cannot run in Expo Go** — native modules + `expo-dev-client` require a development build.
- Commands:
  - `npm install`
  - `npx expo run:ios` — first build of the dev client + launch simulator (needs Xcode + CocoaPods)
  - `npx expo start --dev-client` — day-to-day, after the dev client is built
- No test or lint script is configured on `main` yet (an `eslint-prettier` setup exists on a feature branch).

## Project structure

- `App.js` — root: 5 bottom tabs (Nutrition · Training · Log · Stats · Profile). Center "Log" button opens a modal stack for meal capture. Wrapped in `UserProvider` + `ThemeProvider`; global badge/weekly-review modals; paywall check on launch.
- `screens/` — 24 screens, split by domain (food: Nutrition/MealLog/AnalyzePhoto/Barcode/etc.; training: Training/WorkoutPlanner/WorkoutGenerator/WorkoutDetail/etc.).
- `services/` — the logic layer (~12.5k LOC). This is where most real behavior lives.
  - **Food:** `AIMealAnalysisService`, `RefinedAIAnalysisService`, `IndividualFoodGPTService`, `FoodDatabaseService`, `BarcodeFoodServiceSimple`, `MacroCalculatorService`, `MealPersistenceService`, `LocalNaturalLanguageHandler`.
  - **Training:** `TrainingService`, `WorkoutGenerationService`, `WorkoutPlanningService`, `WorkoutProgressionService`, `FoundationProgramService`, `UserProgramManagementService`, `BodyPartTrackingService`, `WorkoutFolderService`.
  - **AI/coach:** `SundayStrategistService` (weekly review), `AchievementService` (large), plus `hooks/engine/useNudgeEngine.js` + `constants/nudgeLibrary.js`.
- `components/` — UI, incl. `AiCoach/`, `nutrition/`, `training/`, `meal_analysis/`, `Auth/`, `shared/`.
- `context/` — `UserContext`, `ThemeContext`.
- `hooks/` — data + engine hooks.
- `data/` — static program definitions (`foundationProgram`, `aestheticProgram`, `performanceProgram`, `WorkoutConstants`).
- `config/AppConfig.js` — central config (reads Supabase from env; some keys hardcoded).
- `supabase/` — `migrations/`, `functions/` (edge functions), `production_schema.sql`, seed data.

## Data model (Supabase `public` schema)

Source of truth is `supabase/production_schema.sql` + `supabase/migrations/`. Key tables:
- **Identity:** `users`, `user_profiles` (goal, weight/height, level, activity).
- **Food:** `food_database` (macros + `full_nutrients` jsonb, barcode, OpenFoodFacts source), `meal_history` (ingredients jsonb + tsvector), `nutrition_targets`, `bodyweights`.
- **Training reference data:** `exercisedb` (movement pattern, progression step/mode, substitutions, contraindications), `conditioningdb`, `mobilitydb`. ← rich structured substrate for the agentic direction.
- **Training user state:** `workout_plans`, `user_workout_progress` (phase/week/day), `training_sessions` (exercises jsonb), `user_created_workouts`, `user_planned_workouts`, `user_favorite_workouts`, `workout_folders`/`workout_folder_items`, `body_part_tracking`.
- **Meta:** `usage_limits` (AI rate limiting), `user_achievements`, `weekly_reviews` (jsonb snapshots + analysis).

Edge functions: `ai-agent` (currently a thin Gemini passthrough — no tool-calling yet), `openai-chat`, `openai-vision`, `openai-test`, `revenuecat-webhook`. Active security hardening on the AI agent (prompt injection, rate limiting, model allowlist) lives on feature branches.

## Conventions & gotchas

- **Branch off `main`** for any change; keep `main` shippable. Use descriptive prefixes already in use: `feat/`, `fix/`, `chore/`, `security/`, `perf/`, `docs/`.
- **`/Safekeep/` is gitignored** — it holds the MVP doc and CSV databases locally and is NOT in the repo. Ask the user for it if needed.
- **Secrets:** never commit `.env`. AI provider keys belong in Supabase Edge Function secrets, not the client. The anon/publishable Supabase key is public-by-design (RLS-protected).
- Don't change DB schema casually — migrations are ordered in `supabase/migrations/`. A `user_completed_workouts_deprecated` table indicates a recent consolidation; prefer the current tables.
- Known cleanup smells: a stray `services/AIMealAnalysisService copy.js`, and `services/ConditioningWorkoutScreen.js` (a screen file in the services dir).

## How to work here

1. Read before editing; the services layer is large and interconnected.
2. Make focused changes on a feature branch.
3. Confirm app boots (`npx expo start --dev-client`) when changes touch runtime code.
4. Ask before schema changes, new dependencies, or anything touching billing/auth.
