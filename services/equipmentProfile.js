// equipmentProfile.js — B-003 step 3 wiring.
//
// Pure helper + thin data layer that maps a user's `equipment_access` enum value
// (captured in onboarding step 6, see docs/onboarding-context-capture.md §5.1 + §6.2)
// to the equipment-list shape `WorkoutGenerationService.runGenerationPipeline` expects.
//
// Why this module exists (rather than inlining the lookup in each screen):
//   - Centralizes the §6.2 mapping so onboarding, workout generation, and any future
//     "what gear?" prompt share one source of truth.
//   - Keeps `equipmentForAccess` as a pure function (no Supabase dep) so a Node script
//     can verify every enum value + null + invalid input without a backend.
//   - Provides one async helper (`getUserEquipmentAccess`) that screens can call
//     instead of inlining a `supabase.from('user_profiles').select(...)` block each time.
//
// Null / missing / unknown handling: ALWAYS falls back to the documented "mixed or
// null" default of `['barbell', 'dumbbells', 'bodyweight']`. This matches the legacy
// WorkoutGenerationService hardcoded default and the design doc's stated migration
// behavior — never throws, never returns an empty list (an empty list would crash
// every equipment-filtered exercise selector in the generator).

import { supabase as defaultSupabase } from '../supabaseClient';

// Lookup table. Mirrors design doc §6.2 verbatim. The keys MUST match the CHECK
// constraint in supabase/migrations/20260702_user_profiles_training_profile.sql.
export const EQUIPMENT_FOR_ACCESS = Object.freeze({
  // Full commercial facility — barbell rack, dumbbells, cable stack, machines.
  commercial_gym:  ['barbell', 'dumbbells', 'cable', 'machine', 'bodyweight'],
  // Home with a barbell + dumbbells. No cable, no machine.
  home_gym_full:   ['barbell', 'dumbbells', 'bodyweight'],
  // Barbell + dumbbells without a rack (e.g. adjustable setup). Same flat list as
  // home_gym_full for workout-gen purposes — exercises are implement-agnostic at
  // this resolution, and the model + injury cards handle the long tail.
  barbell_dumbbells: ['barbell', 'dumbbells', 'bodyweight'],
  // Dumbbells only — no barbell, no rack.
  dumbbells_only:  ['dumbbells', 'bodyweight'],
  // No equipment at all. Bodyweight movements + carries.
  bodyweight_only: ['bodyweight'],
  // Athlete flagged "mixed" — best-guess coverage that preserves today's default.
  mixed:           ['barbell', 'dumbbells', 'bodyweight'],
});

// The default returned when the enum value is missing, null, unknown, or the
// underlying column doesn't exist yet (deploy-order edge case). Matches the legacy
// hardcoded default in WorkoutGeneratorScreen.js so behavior is bit-for-bit
// preserved for every user who hasn't completed onboarding v2.
export const DEFAULT_EQUIPMENT = ['barbell', 'dumbbells', 'bodyweight'];

/**
 * Map a raw equipment_access string to the equipment list workout-gen expects.
 * Pure — safe to call from anywhere, easy to unit-verify.
 *
 * @param {string|null|undefined} access  raw value from user_profiles.equipment_access
 * @returns {string[]}  frozen list of equipment keys, never empty.
 */
export function equipmentForAccess(access) {
  if (typeof access !== 'string') return DEFAULT_EQUIPMENT;
  // Exact match first. Unknown values (typos, future enum additions, corrupt data)
  // fall through to the default — a failing-open lookup is safer than crashing
  // workout-gen on a single bad column value.
  const list = EQUIPMENT_FOR_ACCESS[access];
  if (!Array.isArray(list) || list.length === 0) return DEFAULT_EQUIPMENT;
  // Return a copy so callers can't mutate the frozen table by accident.
  return list.slice();
}

/**
 * Read the user's equipment_access from user_profiles. Designed to be called from
 * screens that hand the result to `equipmentForAccess`. Returns null on any failure
 * (missing column, RLS denial, network error) so the screen can fall back to the
 * default — never throws into the UI.
 *
 * @param {SupabaseClient} [client]  injected for testability; defaults to the app's
 *                                   shared supabase client.
 * @param {string} userId
 * @returns {Promise<string|null>}
 */
export async function getUserEquipmentAccess(client, userId) {
  if (!userId) return null;
  const sb = client || defaultSupabase;
  try {
    const { data, error } = await sb
      .from('user_profiles')
      // Column-projection so the query stays cheap even on wide profile rows.
      // Note: a fresh deploy where the migration hasn't run yet will reject this
      // SELECT with a PostgREST 400; we swallow that into null and the screen
      // falls back to the legacy default — graceful degradation.
      .select('equipment_access')
      .eq('user_id', userId)
      .maybeSingle();
    if (error || !data) return null;
    const v = data.equipment_access;
    return typeof v === 'string' && v.length > 0 ? v : null;
  } catch (_e) {
    // Defensive: never throw into the workout-gen UI. Worst case: legacy default.
    return null;
  }
}

/**
 * Convenience wrapper: fetch + resolve in one call. Returns the resolved list ready
 * to pass straight into `WorkoutGenerationService.generateFullBodyWorkout(userId,
 * difficulty, equipment)`.
 *
 * @param {SupabaseClient} [client]
 * @param {string} userId
 * @returns {Promise<string[]>}  never empty.
 */
export async function resolveEquipmentForUser(client, userId) {
  const access = await getUserEquipmentAccess(client, userId);
  return equipmentForAccess(access);
}