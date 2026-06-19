// Shared coach plumbing for the agentic Phase-0 functions.
// Single source of truth for: context-packet assembly, the exercise resolver,
// and the deterministic safety backstop. Both render- and generate- import this
// so the backstop is enforced identically everywhere.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// deno-lint-ignore no-explicit-any
export type Supa = ReturnType<typeof createClient<any>>;

export const RECENT_SESSIONS_N = 5; // locked Phase-1 default

// Severe restriction_type -> banned movement keywords (lowercased substring match).
// Intentionally crude and small: the catastrophic-only backstop, not a full
// contraindications table. The model + injury cards handle the long tail.
export const SEVERE_RESTRICTIONS: Record<string, string[]> = {
  spinal_compression: ["back squat", "barbell squat", "front squat", "deadlift", "good morning", "overhead press", "military press", "barbell row", "clean", "snatch", "jerk"],
  axial_loading: ["back squat", "barbell squat", "front squat", "deadlift", "good morning", "overhead press", "military press", "clean", "snatch", "jerk"],
  overhead_pressing: ["overhead press", "ohp", "military press", "push press", "snatch", "jerk", "handstand"],
  high_impact: ["jump", "plyo", "box jump", "depth jump", "sprint", "bound", "hop", "running", "sprints"],
};

export interface ContextPacket {
  profile: Record<string, unknown> | null;
  injuries: Record<string, unknown>[];
  goals: { text: string; horizon: string | null }[];
  recent_sessions: unknown[];
  readiness: Record<string, unknown> | null;
  live: unknown;
  today_card: Record<string, unknown> | null;
}

// Assemble the bounded context packet. Injuries are NEVER truncated (safety input).
export async function assembleContextPacket(
  supabase: Supa,
  userId: string,
  date: string,
): Promise<ContextPacket> {
  const { data: profile } = await supabase
    .from("user_profiles")
    .select("goal, weight, height, age, level, activity_level_choice, target_timeline, gender")
    .eq("user_id", userId)
    .maybeSingle();

  const { data: injuries } = await supabase
    .from("biomechanics_ledger")
    .select("body_part, description, restriction_type, tactical_adjustment, severity")
    .eq("user_id", userId)
    .eq("status", "active");

  const goals = profile?.goal
    ? [{ text: profile.goal as string, horizon: (profile.target_timeline as string) ?? null }]
    : [];

  const { data: recentRaw } = await supabase
    .from("agent_workout_cards")
    .select("card_date, title, workout_type, exercises, status")
    .eq("user_id", userId)
    .order("card_date", { ascending: false })
    .limit(RECENT_SESSIONS_N);

  const recent_sessions = (recentRaw ?? []).map((s: Record<string, unknown>) => ({
    date: s.card_date,
    title: s.title,
    type: s.workout_type,
    status: s.status ?? null,
    exercises: Array.isArray(s.exercises)
      ? (s.exercises as Record<string, unknown>[]).map((e) => ({
          name: e?.name ?? null,
          canonical_id: e?.canonical_id ?? null,
          logged: e?.logged ?? null,
        }))
      : [],
  }));

  const { data: readiness } = await supabase
    .from("readiness_check")
    .select("soreness, joint_stiffness, sleep_energy, note, source")
    .eq("user_id", userId)
    .eq("check_date", date)
    .maybeSingle();

  const { data: today_card } = await supabase
    .from("agent_workout_cards")
    .select("*")
    .eq("user_id", userId)
    .eq("card_date", date)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    profile: profile ?? null,
    injuries: injuries ?? [],
    goals,
    recent_sessions,
    readiness: readiness ?? null,
    live: null, // Health sync (sleep/RHR) wired in a later ticket; native-only.
    today_card: today_card ?? null,
  };
}

// Build a {lowercased name -> canonical_id} map from the user's card history.
export async function buildCanonicalMap(
  supabase: Supa,
  userId: string,
): Promise<Record<string, string>> {
  const { data } = await supabase
    .from("agent_workout_cards")
    .select("exercises")
    .eq("user_id", userId)
    .order("card_date", { ascending: false })
    .limit(50);

  const map: Record<string, string> = {};
  for (const s of data ?? []) {
    if (!Array.isArray(s.exercises)) continue;
    for (const e of s.exercises as Record<string, unknown>[]) {
      const name = String(e?.name ?? "").trim().toLowerCase();
      if (name && e?.canonical_id && !map[name]) map[name] = e.canonical_id as string;
    }
  }
  return map;
}

// Resolver v1 stub: reuse an existing canonical_id for an exact-name match, else mint one.
// Full resolver (cheap-LLM, bias-to-split) = Ticket 0.4.
export function resolveExercises(
  exercises: Record<string, unknown>[],
  nameToCanonical: Record<string, string>,
): Record<string, unknown>[] {
  return exercises.map((e) => {
    const name = String(e?.name ?? "").trim();
    const canonical_id = (e?.canonical_id as string)
      || nameToCanonical[name.toLowerCase()]
      || crypto.randomUUID();
    return { ...e, name, canonical_id };
  });
}

export interface Violation { exercise: string; restriction: string; }

export async function loadSevereRestrictions(supabase: Supa, userId: string) {
  const { data } = await supabase
    .from("biomechanics_ledger")
    .select("restriction_type, body_part, description")
    .eq("user_id", userId)
    .eq("status", "active")
    .eq("severity", "severe");
  return (data ?? []) as { restriction_type: string | null; body_part: string; description: string }[];
}

// Deterministic catastrophic-only check.
export function checkViolations(
  exercises: Record<string, unknown>[],
  severeRows: { restriction_type: string | null }[],
): Violation[] {
  const active = severeRows
    .map((r) => r.restriction_type)
    .filter((t): t is string => !!t && t in SEVERE_RESTRICTIONS);
  if (active.length === 0) return [];

  const violations: Violation[] = [];
  for (const e of exercises) {
    const name = String(e?.name ?? "").toLowerCase();
    if (!name) continue;
    for (const restriction of active) {
      if (SEVERE_RESTRICTIONS[restriction].some((kw) => name.includes(kw))) {
        violations.push({ exercise: String(e?.name ?? ""), restriction });
      }
    }
  }
  return violations;
}

export type SaveResult =
  | { status: "ok"; card_id: string; exercises: Record<string, unknown>[] }
  | { status: "rejected"; violations: Violation[] };

// Resolve -> backstop -> persist. The ONE write path; both render & generate use it.
// deno-lint-ignore no-explicit-any
export async function saveCardWithSafety(
  supabase: Supa,
  userId: string,
  card: any,
): Promise<SaveResult> {
  const when: string = card.when || card.card_date || new Date().toISOString().slice(0, 10);
  const exercises: Record<string, unknown>[] = Array.isArray(card.exercises) ? card.exercises : [];

  const nameToCanonical = await buildCanonicalMap(supabase, userId);
  const resolved = resolveExercises(exercises, nameToCanonical);

  const severeRows = await loadSevereRestrictions(supabase, userId);
  const violations = checkViolations(resolved, severeRows);
  if (violations.length > 0) return { status: "rejected", violations };

  const row = {
    user_id: userId,
    card_date: when,
    workout_type: card.type ?? card.workout_type ?? null,
    title: card.title ?? null,
    coach_note: card.coach_note ?? null,
    status: card.status ?? "planned",
    adapted_from: card.adapted_from ?? null,
    exercises: resolved,
  };

  const { data: existing } = await supabase
    .from("agent_workout_cards")
    .select("id")
    .eq("user_id", userId)
    .eq("card_date", when)
    .eq("status", "planned")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let card_id: string;
  if (existing?.id) {
    const { data, error } = await supabase
      .from("agent_workout_cards")
      .update({ ...row, updated_at: new Date().toISOString() })
      .eq("id", existing.id)
      .eq("user_id", userId)
      .select("id")
      .single();
    if (error) throw error;
    card_id = data.id;
  } else {
    const { data, error } = await supabase
      .from("agent_workout_cards")
      .insert(row)
      .select("id")
      .single();
    if (error) throw error;
    card_id = data.id;
  }

  return { status: "ok", card_id, exercises: resolved };
}
