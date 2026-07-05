import { supabase } from "./supabase";
import type { ContextPacket, Injury, Readiness, WorkoutCard } from "./types";
import { today } from "./types";

// ---- Edge function calls (the permanent API contract) -------------------------

export async function getContextPacket(date = today()): Promise<ContextPacket> {
  const { data, error } = await supabase.functions.invoke("get-context-packet", {
    body: { date },
  });
  if (error) throw error;
  return data as ContextPacket;
}

export interface GenerateResult {
  status: "ok" | "rejected";
  card_id?: string;
  card?: WorkoutCard;
  violations?: { exercise: string; restriction: string }[];
  note?: string;
}

export async function generateWorkoutCard(
  date = today(),
  focus?: string,
  constraints?: string,
): Promise<GenerateResult> {
  const { data, error } = await supabase.functions.invoke("generate-workout-card", {
    body: { date, focus, constraints },
  });
  if (error) throw error;
  return data as GenerateResult;
}

export async function renderWorkoutCard(card: WorkoutCard) {
  const { data, error } = await supabase.functions.invoke("render-workout-card", {
    body: { ...card, when: card.card_date ?? today() },
  });
  if (error) throw error;
  return data;
}

// The conversational agentic coach. Send the running chat history; the model
// decides which tool to run (write/adapt card, edit one exercise, log a niggle,
// log readiness) and returns a reply plus the freshest card.
// The model's per-turn decision trace: which tools it chose, with what args, and
// how each ran. The "thinking structure" behind the prose, for dev/eval review.
export interface TraceStep { action: string; args: Record<string, unknown>; status: string; }
export interface TraceTurn { pass: number; steps: TraceStep[]; }

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  trace?: TraceTurn[]; // assistant turns only; local display/export, NOT sent upstream
}

export interface TokenUsage {
  prompt: number;
  output: number;
  total: number;
}

export interface CoachChatResult {
  reply: string;
  cards: WorkoutCard[];
  usage: TokenUsage;
  trace: TraceTurn[];
  // T15: true when the tier-budget gate answered instead of the model
  // (daily cap hit). Cards stay valid and interactive; only the chat lane
  // is capped until the UTC day rolls.
  capped: boolean;
}

export async function coachChat(messages: ChatTurn[], date = today()): Promise<CoachChatResult> {
  // Send only role/content upstream — never echo prior traces back into the history.
  const clean = messages.map(({ role, content }) => ({ role, content }));
  const { data, error } = await supabase.functions.invoke("coach-chat", {
    body: { messages: clean, date },
  });
  if (error) throw error;
  const d = data as { reply: string; cards?: WorkoutCard[]; card?: WorkoutCard | null; usage?: TokenUsage; trace?: TraceTurn[]; capped?: boolean };
  return {
    reply: d.reply,
    cards: d.cards ?? (d.card ? [d.card] : []),
    usage: d.usage ?? { prompt: 0, output: 0, total: 0 },
    trace: d.trace ?? [],
    capped: d.capped === true,
  };
}

// ---- T15: demo-video flagging + tier lookup ------------------------------------

// Mirror of normalizeName in supabase/functions/_shared/coach.ts:21 — the
// exercise_catalog key. Keep byte-identical semantics: lowercase, collapse
// whitespace, trim.
export function normalizeExerciseName(s: string): string {
  return String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

export type FlagDemoResult = "flagged" | "not_found" | "error";

// Long-press "Wrong video?" → bounded write via the SECURITY DEFINER RPC.
// The catalog id is looked up by normalized name; if the row isn't there
// (cache row deleted, name drifted), we skip silently — the flag UI is
// polish, never critical path.
export async function flagExerciseDemo(exerciseName: string): Promise<FlagDemoResult> {
  try {
    const { data, error } = await supabase
      .from("exercise_catalog")
      .select("id")
      .eq("normalized_name", normalizeExerciseName(exerciseName))
      .maybeSingle();
    if (error || !data?.id) return "not_found";

    const { error: rpcError } = await supabase.rpc("flag_exercise_demo", {
      catalog_id: data.id,
    });
    return rpcError ? "error" : "flagged";
  } catch {
    return "error";
  }
}

// Tier lookup for the capped-state upgrade affordance (free tier only).
// null = unknown (row/column missing) — treat as free-tier-unknown, no upsell.
export async function getIsPremium(): Promise<boolean | null> {
  try {
    const { data, error } = await supabase
      .from("user_profiles")
      .select("is_premium")
      .maybeSingle();
    if (error || !data) return null;
    return data.is_premium === true;
  } catch {
    return null;
  }
}

// All of today's cards (one per session type), newest-relevant first, skipping skipped.
export async function getTodayCards(date = today()): Promise<WorkoutCard[]> {
  const { data, error } = await supabase
    .from("agent_workout_cards")
    .select("*")
    .eq("card_date", date)
    .neq("status", "skipped")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as WorkoutCard[];
}

// Log the athlete's actual top weight + reps onto one exercise of a card.
export async function logExercise(
  card: WorkoutCard,
  index: number,
  logged: { weight?: string; reps?: string },
) {
  const exercises = (card.exercises ?? []).map((e, i) => (i === index ? { ...e, logged } : e));
  const { error } = await supabase
    .from("agent_workout_cards")
    .update({ exercises, updated_at: new Date().toISOString() })
    .eq("id", card.id);
  if (error) throw error;
  return exercises;
}

// ---- Direct table access (RLS-scoped to the signed-in user) -------------------

export async function listInjuries(): Promise<Injury[]> {
  const { data, error } = await supabase
    .from("biomechanics_ledger")
    .select("*")
    .eq("status", "active")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as Injury[];
}

export async function addInjury(userId: string, injury: Partial<Injury>) {
  const { error } = await supabase.from("biomechanics_ledger").insert({
    user_id: userId,
    body_part: injury.body_part,
    description: injury.description,
    restriction_type: injury.restriction_type ?? null,
    tactical_adjustment: injury.tactical_adjustment ?? null,
    severity: injury.severity ?? "active",
    status: "active",
  });
  if (error) throw error;
}

export async function resolveInjury(id: string) {
  const { error } = await supabase
    .from("biomechanics_ledger")
    .update({ status: "resolved" })
    .eq("id", id);
  if (error) throw error;
}

export async function getReadiness(date = today()): Promise<Readiness | null> {
  const { data, error } = await supabase
    .from("readiness_check")
    .select("*")
    .eq("check_date", date)
    .maybeSingle();
  if (error) throw error;
  return data as Readiness | null;
}

export async function upsertReadiness(userId: string, r: Readiness) {
  const { error } = await supabase.from("readiness_check").upsert(
    {
      user_id: userId,
      check_date: r.check_date,
      soreness: r.soreness,
      joint_stiffness: r.joint_stiffness,
      sleep_energy: r.sleep_energy,
      note: r.note,
      source: "manual",
    },
    { onConflict: "user_id,check_date" },
  );
  if (error) throw error;
}

export async function getTodayCard(date = today()): Promise<WorkoutCard | null> {
  const { data, error } = await supabase
    .from("agent_workout_cards")
    .select("*")
    .eq("card_date", date)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as WorkoutCard | null;
}

export async function setCardStatus(id: string, status: "planned" | "done" | "skipped") {
  const { error } = await supabase
    .from("agent_workout_cards")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

// Close out a card from the chat UI: done or skipped. Same write path as
// setCardStatus (RLS scopes the update to the signed-in user), narrowed to the
// two terminal states the card footer offers.
export async function finishCard(cardId: string, status: "done" | "skipped") {
  const { error } = await supabase
    .from("agent_workout_cards")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", cardId);
  if (error) throw error;
}

// Fire-and-forget after a card is finished: kicks the exercise-state fold +
// episode checks immediately instead of waiting for the next chat turn.
// Never on the critical path — any failure is a console.warn, nothing more.
export function runMaintenance(userId: string) {
  const d = new Date();
  const localDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  supabase.functions
    .invoke("memory-maintenance", { body: { user_id: userId, date: localDate } })
    .then(({ error }) => {
      if (error) console.warn("memory-maintenance failed:", error);
    })
    .catch((e) => console.warn("memory-maintenance failed:", e));
}
