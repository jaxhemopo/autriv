// ── Onboarding step 6: training profile (B-003) ────────────────────────────
//
// Spec: docs/onboarding-context-capture.md §4–5. Pure module — no Supabase /
// network / env deps. Mirrors the `_shared/cost.ts` / `_shared/safety.ts` /
// `_shared/tier_budget.ts` pattern (zero external imports, fully testable
// under `deno test --no-config`).
//
// This file is the **shape-of-truth** for the new step-6 form in
// screens/OnboardingScreen.js. The React Native screen mirrors the same
// enum labels and validation rules; the unit test suite here regression-
// guards the shapes so a typo in either side surfaces here, not in prod.
//
// IMPORTANT — column-type note for Jackson (escalated in the changelog):
//   The B-003 design doc lists `level` as `text` with values
//   `beginner | intermediate | advanced`, but the live `user_profiles.level`
//   column is `integer DEFAULT 1` (production_schema.sql:4151). Coach.ts
//   already projects 1→"beginner" / 2→"intermediate" / 3→"advanced" (see
//   levelIntToText at coach.ts:205). This module writes the INTEGER form
//   (1/2/3) to match the live schema — see `LEVEL_VALUES` + `levelTextToInt`.
//   A future migration could rename / convert the column; until then, the
//   screen sends integers and the packet projection maps them to text for
//   the model.

// ── Enums (single source of truth) ─────────────────────────────────────────

/** Training experience — written to user_profiles.level (integer). */
export type TrainingLevel = 1 | 2 | 3;
export const LEVEL_VALUES: readonly TrainingLevel[] = [1, 2, 3] as const;
export const LEVEL_TEXT: Record<TrainingLevel, "beginner" | "intermediate" | "advanced"> = {
  1: "beginner",
  2: "intermediate",
  3: "advanced",
};

/** Equipment access tier — written to user_profiles.equipment_access (text). */
export type EquipmentAccess =
  | "commercial_gym"
  | "home_gym_full"
  | "barbell_dumbbells"
  | "dumbbells_only"
  | "bodyweight_only"
  | "mixed";
export const EQUIPMENT_VALUES: readonly EquipmentAccess[] = [
  "commercial_gym",
  "home_gym_full",
  "barbell_dumbbells",
  "dumbbells_only",
  "bodyweight_only",
  "mixed",
] as const;
export const EQUIPMENT_LABELS: Record<EquipmentAccess, string> = {
  commercial_gym: "Commercial gym (full equipment)",
  home_gym_full: "Home gym (barbells + dumbbells)",
  barbell_dumbbells: "Barbell + dumbbells (no machines)",
  dumbbells_only: "Dumbbells only",
  bodyweight_only: "Bodyweight only",
  mixed: "Mixed / varies day to day",
};

/** Preferred training time-of-day — user_profiles.preferred_training_window (text). */
export type TrainingWindow = "morning" | "midday" | "evening" | "late";
export const WINDOW_VALUES: readonly TrainingWindow[] = [
  "morning",
  "midday",
  "evening",
  "late",
] as const;
export const WINDOW_LABELS: Record<TrainingWindow, string> = {
  morning: "Morning (5–11am)",
  midday: "Midday (11am–3pm)",
  evening: "Evening (3–8pm)",
  late: "Late (8pm+ / night shift)",
};

/** Days per week — 2..7. B-003 §2.1 + the migration CHECK constraint. */
export const DAYS_PER_WEEK_MIN = 2;
export const DAYS_PER_WEEK_MAX = 7;

/** Session minutes — 15..120. B-003 §2.1 + the migration CHECK constraint. */
export const SESSION_MINUTES_MIN = 15;
export const SESSION_MINUTES_MAX = 120;
export const SESSION_MINUTES_DEFAULT = 45;  // B-003 §7 fallback for the model

// Injury row inputs (B-003 §5.2). Severity is fixed to "moderate" for the
// step-6 form (user can mark "severe" later via the dedicated flow).
export const INJURY_SEVERITY_DEFAULT = "active" as const; // FIX: "moderate" violates the DB CHECK (note|active|severe)
export const INJURY_STATUS_DEFAULT = "active" as const;
export const INJURY_BODY_PART_MAX = 200;
export const INJURY_DESCRIPTION_MAX = 500;

// ── State types (mirror the React Native screen's useState shape) ───────────

export interface TrainingProfileFormState {
  /** "" | "1" | "2" | "3" — string because RN TextInput/Pressable return strings. */
  level: string;
  /** "" | EquipmentAccess */
  equipmentAccess: string;
  /** "" | "2".."7" */
  trainingDays: string;
  /** number — always set (slider default), used as-is if in range. */
  sessionMinutes: number;
  /** "" | TrainingWindow */
  trainingWindow: string;
  /** null = unanswered, true = has injury, false = none reported. */
  hasInjury: boolean | null;
  /** free-text injury body-part / description (one field for v1). */
  injuryText: string;
}

export const EMPTY_TRAINING_PROFILE_STATE: TrainingProfileFormState = {
  level: "",
  equipmentAccess: "",
  trainingDays: "",
  sessionMinutes: SESSION_MINUTES_DEFAULT,
  trainingWindow: "",
  hasInjury: null,
  injuryText: "",
};

// ── Mappers (text ↔ int for the level column) ───────────────────────────────

/** Map a free-text / RN string state to the integer convention for the DB. */
export function levelTextToInt(s: string | number | null | undefined): TrainingLevel | null {
  if (typeof s === "number") {
    if (s === 1 || s === 2 || s === 3) return s;
    return null;
  }
  if (typeof s !== "string") return null;
  // Accept the text labels AND the integer-as-string forms.
  const t = s.trim().toLowerCase();
  if (t === "beginner" || t === "1") return 1;
  if (t === "intermediate" || t === "2") return 2;
  if (t === "advanced" || t === "3") return 3;
  return null;
}

/** Inverse of `levelTextToInt` — for callers that already have the int. */
export function levelIntToText(n: number | null | undefined): "beginner" | "intermediate" | "advanced" | null {
  if (n === 1) return "beginner";
  if (n === 2) return "intermediate";
  if (n === 3) return "advanced";
  return null;
}

// ── Enum validation ─────────────────────────────────────────────────────────

export function isEquipmentAccess(s: unknown): s is EquipmentAccess {
  return typeof s === "string" && (EQUIPMENT_VALUES as readonly string[]).includes(s);
}

export function isTrainingWindow(s: unknown): s is TrainingWindow {
  return typeof s === "string" && (WINDOW_VALUES as readonly string[]).includes(s);
}

export function isValidDays(n: unknown): n is number {
  return typeof n === "number"
    && Number.isInteger(n)
    && n >= DAYS_PER_WEEK_MIN
    && n <= DAYS_PER_WEEK_MAX;
}

export function isValidSessionMinutes(n: unknown): n is number {
  return typeof n === "number"
    && Number.isInteger(n)
    && n >= SESSION_MINUTES_MIN
    && n <= SESSION_MINUTES_MAX;
}

// ── Row builders (what the screen upserts/inserts) ──────────────────────────

export interface TrainingProfileUpsert {
  user_id: string;
  level: TrainingLevel | null;
  equipment_access: EquipmentAccess | null;
  training_days_per_week: number | null;
  preferred_session_minutes: number;
  preferred_training_window: TrainingWindow | null;
  onboarding_complete_v2: true;
}

/**
 * Build the upsert row for `user_profiles`. Omits garbage / unset values
 * (no error — every field is skippable per B-003 §4). Always sets
 * `onboarding_complete_v2 = true` so the packet projection can surface the
 * new `training_profile` block.
 *
 * Pure: same input → same output. The screen calls this with the form
 * state, then passes the result to `supabase.from('user_profiles').upsert(...)`
 * inside a try/catch — the catch handles the "migration not applied" path.
 */
export function buildTrainingProfileUpsert(
  userId: string,
  state: TrainingProfileFormState,
): TrainingProfileUpsert {
  return {
    user_id: userId,
    level: levelTextToInt(state.level),
    equipment_access: isEquipmentAccess(state.equipmentAccess) ? state.equipmentAccess : null,
    training_days_per_week: parseIntOrNull(state.trainingDays, isValidDays),
    preferred_session_minutes: isValidSessionMinutes(state.sessionMinutes)
      ? state.sessionMinutes
      : SESSION_MINUTES_DEFAULT,
    preferred_training_window: isTrainingWindow(state.trainingWindow) ? state.trainingWindow : null,
    onboarding_complete_v2: true,
  };
}

export interface InjuryLedgerInsert {
  user_id: string;
  body_part: string;
  description: string;
  severity: typeof INJURY_SEVERITY_DEFAULT;
  status: typeof INJURY_STATUS_DEFAULT;
}

/**
 * Build the row for `biomechanics_ledger` when the user reports an injury in
 * step 6. Returns `null` if the user opted out / left the field blank — the
 * caller skips the insert. Trims + clamps text to the documented column
 * ceilings so a long free-text entry doesn't blow the schema limit.
 */
export function buildInjuryRow(
  userId: string,
  injuryText: string,
): InjuryLedgerInsert | null {
  const trimmed = (injuryText ?? "").trim();
  if (trimmed.length === 0) return null;
  // Spec §5.2: one free-text field for body_part + description (v1). We
  // use the same text in both for now — the dedicated injury flow can
  // re-split them later. Body-part gets the leading clause (first 200
  // chars), description gets the full text (first 500 chars).
  return {
    user_id: userId,
    body_part: trimmed.slice(0, INJURY_BODY_PART_MAX),
    description: trimmed.slice(0, INJURY_DESCRIPTION_MAX),
    severity: INJURY_SEVERITY_DEFAULT,
    status: INJURY_STATUS_DEFAULT,
  };
}

// ── Validation (drives the "Continue" button enabled state on the screen) ──

export interface TrainingProfileValidation {
  ok: boolean;
  /** Per-field error message; empty string = valid. First failing field disables Continue. */
  errors: {
    level: string;
    equipmentAccess: string;
    trainingDays: string;
    sessionMinutes: string;
    trainingWindow: string;
    hasInjury: string;
    injuryText: string;
  };
  /** True iff at least one field is set (skippable form — empty state is valid). */
  anyFieldSet: boolean;
}

const EMPTY_ERRORS: TrainingProfileValidation["errors"] = {
  level: "",
  equipmentAccess: "",
  trainingDays: "",
  sessionMinutes: "",
  trainingWindow: "",
  hasInjury: "",
  injuryText: "",
};

/**
 * Validate the form state. **All fields are skippable** per B-003 §4
 * "drop-off safety" — a user who hits Continue with everything blank still
 * completes onboarding. This function only flags *invalid* values (e.g.
 * `trainingDays="9"`). The screen's "Continue" button is always enabled
 * (per the spec's drop-off safety rule); the validation exists for
 * regression testing the shape and for a future "highlight invalid fields"
 * UX iteration.
 */
export function validateTrainingProfile(
  state: TrainingProfileFormState,
): TrainingProfileValidation {
  const errors = { ...EMPTY_ERRORS };
  let anyFieldSet = false;

  if (state.level !== "") {
    anyFieldSet = true;
    if (levelTextToInt(state.level) === null) {
      errors.level = "Level must be beginner, intermediate, or advanced.";
    }
  }
  if (state.equipmentAccess !== "") {
    anyFieldSet = true;
    if (!isEquipmentAccess(state.equipmentAccess)) {
      errors.equipmentAccess = `Equipment must be one of: ${EQUIPMENT_VALUES.join(", ")}.`;
    }
  }
  if (state.trainingDays !== "") {
    anyFieldSet = true;
    const n = parseIntOrNull(state.trainingDays, isValidDays);
    if (n === null) {
      errors.trainingDays = `Days per week must be an integer ${DAYS_PER_WEEK_MIN}..${DAYS_PER_WEEK_MAX}.`;
    }
  }
  if (!isValidSessionMinutes(state.sessionMinutes)) {
    errors.sessionMinutes = `Session minutes must be an integer ${SESSION_MINUTES_MIN}..${SESSION_MINUTES_MAX}.`;
  }
  // Note: sessionMinutes is NOT included in anyFieldSet — the slider has a
  // default value (SESSION_MINUTES_DEFAULT = 45), so a "form is empty"
  // check that included it would always be true. The screen's slider is
  // always controlled, and the form is "touched" only when the user
  // explicitly chose one of the other fields.
  if (state.trainingWindow !== "") {
    anyFieldSet = true;
    if (!isTrainingWindow(state.trainingWindow)) {
      errors.trainingWindow = `Training window must be one of: ${WINDOW_VALUES.join(", ")}.`;
    }
  }
  if (state.hasInjury !== null) {
    anyFieldSet = true;
    if (state.hasInjury === true && state.injuryText.trim().length === 0) {
      // The user said yes — ask for at least a body part so the insert is meaningful.
      errors.injuryText = "Tell us which body part so we can avoid loading it.";
    } else if (state.hasInjury === true && state.injuryText.trim().length > INJURY_DESCRIPTION_MAX) {
      errors.injuryText = `Injury description is too long (max ${INJURY_DESCRIPTION_MAX} characters).`;
    }
  }

  const hasAnyError = Object.values(errors).some((e) => e.length > 0);
  return { ok: !hasAnyError, errors, anyFieldSet };
}

// ── Internal helpers ────────────────────────────────────────────────────────

function parseIntOrNull(
  s: string,
  guard: (n: number) => boolean,
): number | null {
  if (typeof s !== "string" || s.trim().length === 0) return null;
  const n = Number(s);
  if (!Number.isInteger(n)) return null;
  if (!guard(n)) return null;
  return n;
}
