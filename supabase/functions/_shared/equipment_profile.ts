// equipment_profile.ts — B-026 parallel module
//
// Mirrors the pure logic of services/equipmentProfile.js (cycle 9, commit 3d14a0e)
// so it can be unit-tested in isolation, with zero external dependencies, via
// the Deno test runner used by the rest of the _shared/ suite.
//
// This file is a PARALLEL MODULE in the spirit of safety.ts, cost.ts,
// decision_parse.ts, action_trace.ts, context_date_math.ts, nutrition_math.ts:
// the production source remains services/equipmentProfile.js (used by
// screens/WorkoutGeneratorScreen.js). Drift between the two copies is
// caught by the test suite (which asserts the documented spec).
//
// Source of truth: services/equipmentProfile.js. Any change to that file's
// pure helper must be replicated here, then the test suite re-validated.

// Looking glass — read the production-source eq for the canonical mapping.
// Keys MUST match the CHECK constraint in
// supabase/migrations/20260702_user_profiles_training_profile.sql, per
// docs/onboarding-context-capture.md §6.2.
export const EQUIPMENT_FOR_ACCESS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  // Full commercial facility — barbell rack, dumbbells, cable stack, machines.
  commercial_gym:  ['barbell', 'dumbbells', 'cable', 'machine', 'bodyweight'],
  // Home with a barbell + dumbbells. No cable, no machine.
  home_gym_full:   ['barbell', 'dumbbells', 'bodyweight'],
  // Barbell + dumbbells without a rack (e.g. adjustable setup). Same flat list as
  // home_gym_full for workout-gen purposes.
  barbell_dumbbells: ['barbell', 'dumbbells', 'bodyweight'],
  // Dumbbells only — no barbell, no rack.
  dumbbells_only:  ['dumbbells', 'bodyweight'],
  // No equipment at all. Bodyweight movements + carries.
  bodyweight_only: ['bodyweight'],
  // Athlete flagged "mixed" — best-guess coverage that preserves today's default.
  mixed:           ['barbell', 'dumbbells', 'bodyweight'],
});

// The default returned when the enum value is missing, null, unknown, or the
// underlying column doesn't exist yet (deploy-order edge case). Matches:
//   - the legacy hardcoded default in services/WorkoutGenerationService.js:75
//   - the design doc's stated migration behavior for legacy users
//   - the pre-cycle-9 hardcoded literals in screens/WorkoutGeneratorScreen.js
// Three sources of the same list — the test suite pins the invariant.
export const DEFAULT_EQUIPMENT: readonly string[] = Object.freeze([
  'barbell',
  'dumbbells',
  'bodyweight',
]);

/**
 * Map a raw equipment_access string to the equipment list workout-gen expects.
 * Pure — safe to call from anywhere, easy to unit-verify.
 *
 * @param access  raw value from user_profiles.equipment_access
 * @returns  frozen list of equipment keys (slice copy for valid lookups;
 *           the DEFAULT_EQUIPMENT reference for invalid input). Never empty.
 */
export function equipmentForAccess(access: unknown): string[] {
  if (typeof access !== 'string') return DEFAULT_EQUIPMENT.slice();
  // Exact match first. Unknown values (typos, future enum additions, corrupt data)
  // fall through to the default — a failing-open lookup is safer than crashing
  // workout-gen on a single bad column value.
  const list = EQUIPMENT_FOR_ACCESS[access];
  if (!Array.isArray(list) || list.length === 0) return DEFAULT_EQUIPMENT.slice();
  // Return a copy so callers can't mutate the frozen table by accident.
  return list.slice();
}
