// Mirrors the shapes the edge functions and tables use. Kept loose on purpose —
// this is a disposable tester, not the source of truth.

export type Severity = "note" | "active" | "severe";
export type RestrictionType =
  | "spinal_compression"
  | "axial_loading"
  | "overhead_pressing"
  | "high_impact"
  | null;

export interface Injury {
  id: string;
  user_id: string;
  body_part: string;
  description: string;
  restriction_type: RestrictionType;
  tactical_adjustment: string | null;
  severity: Severity;
  status: "active" | "resolved";
  noted_date: string;
  created_at: string;
}

export interface Readiness {
  id?: string;
  user_id?: string;
  check_date: string;
  soreness: number | null;
  joint_stiffness: number | null;
  sleep_energy: number | null;
  note: string | null;
  source?: "manual" | "auto";
}

export interface Exercise {
  name: string;
  canonical_id?: string;
  prescription?: string;
  logged?: unknown;
  video_link?: string | null;
}

export interface WorkoutCard {
  id?: string;
  card_date?: string;
  workout_type?: string | null;
  title?: string | null;
  coach_note?: string | null;
  status?: "planned" | "done" | "skipped";
  exercises: Exercise[];
  adapted_from?: string | null;
}

export interface ContextPacket {
  profile: Record<string, unknown> | null;
  injuries: Record<string, unknown>[];
  goals: { text: string; horizon: string | null }[];
  recent_sessions: unknown[];
  readiness: Record<string, unknown> | null;
  live: unknown;
  today_card: Record<string, unknown> | null;
  today_cards?: Record<string, unknown>[];
}

// The severe restriction_type values the deterministic backstop actually enforces.
export const RESTRICTION_OPTIONS: { value: Exclude<RestrictionType, null>; label: string }[] = [
  { value: "spinal_compression", label: "Spinal compression (no axial barbell loading)" },
  { value: "axial_loading", label: "Axial loading" },
  { value: "overhead_pressing", label: "Overhead pressing" },
  { value: "high_impact", label: "High impact / plyo" },
];

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}
