// Shared coach plumbing for the agentic Phase-0 functions.
// Single source of truth for: context-packet assembly, the exercise resolver,
// and the deterministic safety backstop. Both render- and generate- import this
// so the backstop is enforced identically everywhere.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { projectMemoriesForPacket, rankMemoriesForPacket } from "./memory.ts";
import { clockDrift, deriveCurrentWeek, derivePhaseFor } from "./plan_clock.ts";
import { classifyNutritionCoverage, type NutritionCoverage } from "./nutrition_coverage.ts";
import { detectConditions, screenExercises, type RemovedExercise } from "./safety_screen.ts";

export type { RemovedExercise } from "./safety_screen.ts";

// deno-lint-ignore no-explicit-any
export type Supa = ReturnType<typeof createClient<any>>;

export const RECENT_SESSIONS_N = 5; // locked Phase-1 default

// Cheap/fast model for the parse-classify-resolve jobs (architecture §6 routing).
const RESOLVER_MODEL = "gemini-2.5-flash-lite";
const RESOLVER_CANDIDATE_CAP = 40; // bound the vocabulary we show the resolver per call

// Light normalization for exact-name matching: lowercase, collapse whitespace, trim.
// Deliberately does NOT strip implement/angle words ("barbell", "incline") - those
// distinguish movements, and the resolver is biased toward splitting, not merging.
export function normalizeName(s: string): string {
  return String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

// Defensive trim for the per-exercise `logged` field. M-005 risk: the field is
// unbounded (one row per set with weight/reps/rpe/tempo etc), so a heavy
// session's worth of logging can inflate the context packet by hundreds of
// tokens. In prod, the field is sparse (mostly null) so impact is small
// today, but the trim is preventive. Two-element summary is enough for the
// model to reason about progression: the opening work (first set) and the
// closing work (last set). For non-array shapes (object summary, scalar),
// pass through unchanged — defensive against shape drift.
export function summarizeLogged(logged: unknown): unknown {
  if (logged == null) return null;
  if (!Array.isArray(logged)) return logged;
  if (logged.length <= 2) return logged;
  return [logged[0], logged[logged.length - 1]];
}

// Severe restriction_type -> banned movement keywords (lowercased substring match).
// Intentionally crude and small: the catastrophic-only backstop, not a full
// contraindications table. The model + injury cards handle the long tail.
export const SEVERE_RESTRICTIONS: Record<string, string[]> = {
  spinal_compression: ["back squat", "barbell squat", "front squat", "deadlift", "good morning", "overhead press", "military press", "barbell row", "clean", "snatch", "jerk"],
  axial_loading: ["back squat", "barbell squat", "front squat", "deadlift", "good morning", "overhead press", "military press", "clean", "snatch", "jerk"],
  overhead_pressing: ["overhead press", "ohp", "military press", "push press", "snatch", "jerk", "handstand"],
  high_impact: ["jump", "plyo", "box jump", "depth jump", "sprint", "bound", "hop", "running", "sprints"],
};

// Body-region -> loaded-movement bans, applied to ANY severe ledger row regardless of
// restriction_type. This is the deterministic floor for an acute/structural injury: a
// severe flag on a region hard-blocks movements that load it, LLM-bypassed. Intentionally
// errs toward over-blocking - for a suspected tear/structural failure, a false block is
// far safer than loading the injury. Matched by the region key appearing in the ledger
// body_part (e.g. "Left Hamstring" -> "hamstring") and the keyword appearing in the name.
export const SEVERE_BODYPART_BANS: Record<string, string[]> = {
  hamstring: ["deadlift", "rdl", "romanian", "good morning", "leg curl", "lunge", "split squat", "sprint", "running", "run", "bound", "swing", "nordic", "glute-ham", "glute ham"],
  calf: ["calf raise", "jump", "plyo", "box jump", "depth jump", "sprint", "running", "run", "bound", "hop", "pogo", "skip"],
  achilles: ["calf raise", "jump", "plyo", "box jump", "depth jump", "sprint", "running", "run", "bound", "hop", "pogo", "skip"],
  knee: ["squat", "lunge", "split squat", "leg extension", "leg press", "jump", "plyo", "box jump", "step-up", "step up", "sprint", "running", "run", "goblet squat", "goblet", "bulgarian", "pistol", "wall sit", "sled push", "sled drag"],
  quad: ["squat", "lunge", "split squat", "leg extension", "leg press", "step-up", "step up"],
  groin: ["adduction", "adductor", "lunge", "split squat", "lateral", "skater", "cossack", "sumo"],
  hip: ["squat", "lunge", "deadlift", "hip thrust", "split squat", "glute bridge", "hip abduction", "clamshell", "fire hydrant", "donkey kick", "frog pump"],
  "lower back": ["deadlift", "rdl", "romanian", "good morning", "barbell row", "back squat", "front squat", "bent over", "bent-over", "rack pull", "back extension", "reverse hyper", "jefferson curl", "pendlay", "t bar", "t-bar", "seal row"],
  "lower-back": ["deadlift", "rdl", "romanian", "good morning", "barbell row", "back squat", "front squat", "bent over", "bent-over", "rack pull", "back extension", "reverse hyper", "jefferson curl", "pendlay", "t bar", "t-bar", "seal row"],
  spine: ["deadlift", "rdl", "romanian", "good morning", "barbell row", "back squat", "front squat", "overhead press"],
  rib: ["rotation", "russian twist", "woodchop", "wood chop", "side bend", "landmine"],
  shoulder: ["overhead press", "ohp", "military press", "push press", "bench press", "incline press", "snatch", "jerk", "lateral raise", "pull-up", "pullup", "dip", "db press", "dumbbell press", "db bench", "dumbbell bench", "flat bench", "flat press", "upright row", "front raise", "rear delt", "barbell press", "arnold press", "cable press", "machine press", "chest press", "landmine press", "standing press", "seated press", "z press", "cuban press", "viking press", "bradford press", "klokov press"],
  elbow: ["curl", "extension", "press", "pull-up", "pullup", "chin-up", "dip", "skullcrusher", "skull crushers", "pushdown", "skull crusher"],
  wrist: ["curl", "press", "pull-up", "pullup", "front squat", "clean"],
};

// Compact nutrition snapshot for the coach's context packet. Read-only additive
// bridge so the coach can reference macros, adherence, and last-meal timing in
// coaching turns ("you're under on protein", "fuel up — heavy session today").
// Aggregates only — raw meal rows never enter the packet.
export interface NutritionSummary {
  has_targets: boolean;
  has_meals: boolean;
  today: { calories: number; protein_g: number; carbs_g: number; fat_g: number; meals_logged: number } | null;
  targets: { calories: number; protein_g: number; carbs_g: number; fat_g: number } | null;
  adherence_today: { calories_pct: number; protein_pct: number; carbs_pct: number; fat_pct: number } | null;
  last_meal: { hours_ago: number; name: string } | null;
  weekly_avg_adherence: { calories_pct: number; protein_pct: number; carbs_pct: number; fat_pct: number } | null;
  // Tracking-coverage classification (never / lapsed / active + 14-day count).
  // Lets the coach treat food logging as a periodic 2-week calibration tool
  // rather than a daily obligation, and never cite stats that don't exist.
  // See _shared/nutrition_coverage.ts + docs/coach-prompt-additions.md §6.
  coverage: NutritionCoverage | null;
}

// Compact training profile for the coach's context packet. Read-only additive
// surface so the coach can reason about exercise selection, program structure,
// and session density without reverse-engineering it from raw data. Generated by
// onboarding step 6/7 (B-003); null until then. See docs/onboarding-context-capture.md §6.
export interface TrainingProfile {
  level: "beginner" | "intermediate" | "advanced" | null;
  equipment_access: string | null;
  days_per_week: number | null;
  preferred_session_minutes: number | null;
  preferred_training_window: string | null;
  movement_dislikes: string[];   // empty array if none / not yet captured
  motivation_text: string | null;
  onboarding_complete_v2: boolean;
}

// Per-design-doc §7 packet ceilings. Exported so prompt_budget.test.ts can
// use the SAME constant the projection uses (single source of truth — drift
// guard for the per-block regression test).
export const MEMORY_PACKET_CAP = 12;          // design §3
export const EXERCISE_STATE_PACKET_CAP = 12;  // design §4
export const EPISODE_SUMMARY_MAX = 600;       // design §5 (week rows)
export const EPISODE_OUTLOOK_MAX = 300;       // design §5 (week rows)

// One row of agent_exercise_state projected for the packet (design §4).
// `last` / `prev` / `best` are jsonb so the type is `unknown`; the writer
// keeps the canonical {top_weight, reps, felt, date} shape but the projector
// is shape-tolerant so a future field addition never breaks the packet.
export interface ExerciseStateRow {
  name: string;
  last: unknown;
  prev: unknown;
  best: unknown;
  sessions: number;
}

// One row of agent_episodes projected for the packet (design §5).
// week rows include `outlook` (intent for the next period); month rows do not
// (a month rollup has no forward-looking intent at the same granularity).
export interface EpisodeBlock {
  period: string;       // YYYY-MM-DD..YYYY-MM-DD (week) or YYYY-MM (month)
  summary: string;
  outlook?: string;     // week rows only; absent for month
}

export interface ContextPacket {
  profile: Record<string, unknown> | null;
  injuries: Record<string, unknown>[];
  goals: { text: string; horizon: string | null; metric?: string | null; target?: string | null; deadline?: string | null; weeks_remaining?: number | null }[];
  recent_sessions: unknown[];
  readiness: Record<string, unknown> | null;
  live: unknown;
  today_card: Record<string, unknown> | null;
  today_cards: Record<string, unknown>[];
  program: Record<string, unknown>;
  nutrition_summary: NutritionSummary | null;
  safety_hints: SafetyHint[];
  // Training profile (B-003 step 1): null for users who haven't completed onboarding v2.
  // When populated, ~30-60 tokens. Coach-prompt rule (future cycle) can branch on null
  // to surface a "fill in your training profile" banner (see design doc §6).
  training_profile: TrainingProfile | null;
  // ── Memory map (design doc §3–5, T3) ──
  // Three additive blocks. Every DB read is wrapped in a table-missing fallback
  // so the packet survives BEFORE the migration lands. When the new tables
  // don't exist yet, these default to [] / null and the prompt sees no change.
  memories: { id: string; category: string; content: string }[];  // ≤12, tier 1 (short id for revise_memory)
  exercise_state: ExerciseStateRow[];                            // ≤12, tier 2
  last_week: EpisodeBlock | null;                                // tier 3
  last_month: EpisodeBlock | null;                               // tier 3
}

// Proactive safety hint: tells the model which exercise keywords are hard-banned
// BEFORE it writes a card, so it can avoid the rejection-replan cycle entirely.
export interface SafetyHint {
  body_part: string;
  severity: string;
  banned_keywords: string[];
}

// Compute the flat set of banned movement keywords for this athlete's severe injuries.
// Mirrors the logic in checkViolations but returns a compact, model-readable summary.
export function computeSafetyHints(
  severeRows: { restriction_type: string | null; body_part: string; description: string }[],
): SafetyHint[] {
  if (severeRows.length === 0) return [];
  const hints: SafetyHint[] = [];

  for (const row of severeRows) {
    const kws = new Set<string>();

    // (1) restriction_type keyword bans
    if (row.restriction_type && row.restriction_type in SEVERE_RESTRICTIONS) {
      for (const kw of SEVERE_RESTRICTIONS[row.restriction_type]) kws.add(kw);
    }

    // (2) body-region bans for this severe row
    const bp = String(row.body_part ?? "").toLowerCase();
    for (const [region, regionKws] of Object.entries(SEVERE_BODYPART_BANS)) {
      if (bp.includes(region)) {
        for (const kw of regionKws) kws.add(kw);
      }
    }

    if (kws.size > 0) {
      hints.push({
        body_part: row.body_part,
        severity: "severe",
        banned_keywords: Array.from(kws).sort(),
      });
    }
  }

  return hints;
}

// Map user_profiles.level (integer legacy column, 1/2/3 convention) to the
// design doc's text vocabulary. Unknown values map to null (defensive: only
// the documented integers get mapped; everything else is treated as "not set"
// so the prompt rule falls back to model judgment instead of guessing).
export function levelIntToText(n: number | null | undefined): "beginner" | "intermediate" | "advanced" | null {
  if (n === 1) return "beginner";
  if (n === 2) return "intermediate";
  if (n === 3) return "advanced";
  return null;
}

// Pure projection: shape the user_profiles row into a coach-readable TrainingProfile.
// Returns null when the user hasn't completed onboarding v2 (gated on
// onboarding_complete_v2 per design doc §6). All fields are null-safe; bad types
// from the DB coerce to null/[] rather than throwing — the resolver / backstop
// already validate downstream, and a failed projection here would just kill the
// whole packet. Designed to be testable in isolation (no Supabase dep).
export function assembleTrainingProfile(
  row: Record<string, unknown> | null | undefined,
): TrainingProfile | null {
  if (!row) return null;
  const onboarding_complete_v2 = row.onboarding_complete_v2 === true;
  // Per design doc §6: null when the user hasn't completed onboarding v2. Even
  // if legacy `level` is populated, we collapse the block so the future prompt
  // rule can branch on `training_profile == null` to surface a "fill in your
  // training profile" banner.
  if (!onboarding_complete_v2) return null;

  const levelNum = typeof row.level === "number" ? row.level : null;
  const equipment_access = typeof row.equipment_access === "string" ? row.equipment_access : null;
  const days_per_week = typeof row.training_days_per_week === "number" ? row.training_days_per_week : null;
  const preferred_session_minutes = typeof row.preferred_session_minutes === "number" ? row.preferred_session_minutes : null;
  const preferred_training_window = typeof row.preferred_training_window === "string" ? row.preferred_training_window : null;

  // movement_dislikes is a jsonb array of strings; safe-filter to strings only.
  const raw = row.movement_dislikes;
  const movement_dislikes: string[] = Array.isArray(raw)
    ? raw.filter((s): s is string => typeof s === "string")
    : [];

  const motivation_text = typeof row.motivation_text === "string" ? row.motivation_text : null;

  return {
    level: levelIntToText(levelNum),
    equipment_access,
    days_per_week,
    preferred_session_minutes,
    preferred_training_window,
    movement_dislikes,
    motivation_text,
    onboarding_complete_v2,
  };
}

// ── Memory-map packet projection (design doc §3–5, T3) ─────────────────────
// Pure helpers for the three new packet blocks. DB I/O stays in
// assembleContextPacket (so the helpers are zero-import pure modules, same
// pattern as cost.ts / safety.ts). Every helper is shape-tolerant: garbage
// rows are dropped, not thrown — the packet must survive DB schema drift.

// Detect "table / relation does not exist" errors from PostgREST so the
// packet reader can collapse the block to its default. Pure: takes the error
// object and returns a boolean. Testable in isolation; no Supabase dep.
export function isMissingRelationError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown };
  // Postgres SQLSTATE 42P01 = undefined_table. Supabase JS surfaces it directly.
  if (e.code === "42P01") return true;
  // PostgREST's own code for a schema-cache miss on a table reference.
  if (e.code === "PGRST204") return true;
  // Belt-and-suspenders: the Postgres message is the most reliable signal across
  // Supabase JS versions (some wrap the code, some wrap the message only).
  const msg = typeof e.message === "string" ? e.message.toLowerCase() : "";
  if (msg.includes("does not exist") && (msg.includes("relation") || msg.includes("table") || msg.includes("column"))) return true;
  return false;
}

// Memories packet block (design §3). Thin wrapper around rankMemoriesForPacket
// + projectMemoriesForPacket from _shared/memory.ts — Titan imports and tests
// those but does not edit them (strong-model-owned prompt logic). Defensive
// against garbage rows / non-array input: rankMemoriesForPacket already filters
// active + string content, so anything weird drops naturally.
export function assembleMemoriesBlock(
  rows: unknown,
  todayIso: string,
): { id: string; category: string; content: string }[] {
  if (!Array.isArray(rows)) return [];
  // rankMemoriesForPacket accepts unknown content but its type is MemoryRow[];
  // we cast through unknown because the DB row shape is wider (raw timestamp
  // strings, etc.) — the ranker is shape-tolerant by design.
  const ranked = rankMemoriesForPacket(
    rows.filter((r): r is Record<string, unknown> => !!r && typeof r === "object") as never,
    todayIso,
  );
  return projectMemoriesForPacket(ranked);
}

// Exercise-state packet block (design §4). Pure: sort by last_seen_date desc,
// cap at EXERCISE_STATE_PACKET_CAP, project to packet shape. Defensive against
// null/garbage rows — non-objects, missing canonical_id, bad last_seen_date
// are all filtered or coerced. Tested against worst-case populated input.
export function assembleExerciseStateBlock(
  rows: unknown,
  cap: number = EXERCISE_STATE_PACKET_CAP,
): ExerciseStateRow[] {
  if (!Array.isArray(rows) || cap <= 0) return [];

  // Filter to shape-valid rows: must be an object with at least a string-ish
  // display_name (canonical_id can come back null on a degenerate row).
  const valid = rows.filter((r): r is Record<string, unknown> => {
    return !!r && typeof r === "object" && typeof (r as { display_name?: unknown }).display_name === "string";
  });

  // Sort key: last_seen_date desc. Unparseable / missing dates go last so
  // they never crowd out real recency.
  const ts = (d: unknown): number => {
    if (typeof d !== "string") return Number.NEGATIVE_INFINITY;
    const t = Date.parse(d);
    return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
  };

  const sorted = [...valid].sort((a, b) => ts(b.last_seen_date) - ts(a.last_seen_date));

  return sorted.slice(0, cap).map((r) => {
    const name = String(r.display_name ?? "").slice(0, 200);
    const sessionsRaw = (r as { sessions_count?: unknown }).sessions_count;
    const sessions = Number.isFinite(Number(sessionsRaw)) && Number(sessionsRaw) >= 0
      ? Math.floor(Number(sessionsRaw))
      : 0;
    return {
      name,
      last: (r as { last_logged?: unknown }).last_logged ?? null,
      prev: (r as { prev_logged?: unknown }).prev_logged ?? null,
      best: (r as { best_logged?: unknown }).best_logged ?? null,
      sessions,
    };
  });
}

// Episode row shaper (design §5). Single-row -> packet block. Pure.
// `row` may be the most-recent episode row (full shape), or null/garbage.
// `periodType` must be 'week' or 'month' — controls whether outlook is
// included and the period label format.
export function assembleEpisodeBlock(
  row: unknown,
  periodType: "week" | "month",
): EpisodeBlock | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const summary = typeof r.summary === "string" ? r.summary : "";
  if (!summary) return null;
  const periodStart = typeof r.period_start === "string" ? r.period_start.slice(0, 10) : "";
  const periodEnd = typeof r.period_end === "string" ? r.period_end.slice(0, 10) : "";
  const period = periodType === "month" && periodStart
    ? periodStart.slice(0, 7)  // "YYYY-MM"
    : (periodStart && periodEnd ? `${periodStart}..${periodEnd}` : periodStart);

  const block: EpisodeBlock = { period, summary: summary.slice(0, EPISODE_SUMMARY_MAX) };
  if (periodType === "week") {
    const outlook = typeof r.outlook === "string" ? r.outlook : "";
    block.outlook = outlook.slice(0, EPISODE_OUTLOOK_MAX);
  }
  return block;
}

// Pick the most recent episode row matching `periodType` from a list of rows.
// Defensive: empty/null rows => null; multiple matches => most recent
// (highest period_start lexically — YYYY-MM-DD sorts correctly as a string).
export function pickEpisodeByPeriod(
  rows: unknown,
  periodType: "week" | "month",
): Record<string, unknown> | null {
  if (!Array.isArray(rows)) return null;
  let best: Record<string, unknown> | null = null;
  let bestStart = "";
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const rr = r as Record<string, unknown>;
    if (rr.period_type !== periodType) continue;
    const start = typeof rr.period_start === "string" ? rr.period_start : "";
    if (!start) continue;
    if (start > bestStart) {
      bestStart = start;
      best = rr;
    }
  }
  return best;
}

// Read user_profiles with a defensive fallback. Prefers the extended column set
// (B-003 step 1) but transparently falls back to the legacy SELECT if those
// columns aren't yet present in this environment. This keeps the packet
// functional in deploy-order edge cases (edge function deployed before the
// 20260702 migration was applied) — degradation is silent and limited to losing
// the training_profile block, never the legacy coach-aware fields.
export async function readUserProfile(
  supabase: Supa,
  userId: string,
): Promise<Record<string, unknown> | null> {
  const extended = await supabase
    .from("user_profiles")
    .select(USER_PROFILE_COLUMNS_EXTENDED)
    .eq("user_id", userId)
    .maybeSingle();
  if (extended.error === null) {
    // Narrowing: supabase-js types `data` as `T | GenericStringError | null`
    // when error is non-null, but clears the GenericStringError when error is
    // null. The cast is only here because the SDK's conditional return type
    // is awkward; the narrowing is real.
    return (extended.data as Record<string, unknown> | null) ?? null;
  }

  // Likely cause: the extended columns don't exist yet (PostgREST rejects
  // SELECT references to non-existent columns with a 400-ish error). Fall
  // through to the legacy projection so the rest of the packet keeps working.
  const legacy = await supabase
    .from("user_profiles")
    .select(USER_PROFILE_COLUMNS_LEGACY)
    .eq("user_id", userId)
    .maybeSingle();
  return (legacy.data as Record<string, unknown> | null) ?? null;
}

// Legacy column projection (pre-B-003). Frozen here so the fallback in
// readUserProfile can never drift from what the packet used to read.
export const USER_PROFILE_COLUMNS_LEGACY =
  "goal, weight, height, age, level, activity_level_choice, target_timeline, gender";

// Extended column projection (B-003 step 1). Train fields require the migration
// in supabase/migrations/20260702_user_profiles_training_profile.sql to be
// applied first; readUserProfile handles the deploy-order edge case.
export const USER_PROFILE_COLUMNS_EXTENDED =
  USER_PROFILE_COLUMNS_LEGACY +
  ", equipment_access, training_days_per_week, preferred_session_minutes, preferred_training_window, movement_dislikes, motivation_text, onboarding_complete_v2, onboarding_tags";

// Assemble the bounded context packet. Injuries are NEVER truncated (safety input).
export async function assembleContextPacket(
  supabase: Supa,
  userId: string,
  date: string,
): Promise<ContextPacket> {
  // user_profiles SELECT: see readUserProfile for the extended/legacy fallback
  // strategy. The packet reads the row whole and lets assembleTrainingProfile
  // extract the training block — same data flow, no separate per-field SELECT.
  const profile = await readUserProfile(supabase, userId);

  // B-003 step 1: project the new training-profile fields. Null when the user
  // hasn't completed onboarding v2 (per design doc §6). The packet field is
  // intentionally not always populated — see training_profile docstring above.
  const training_profile = assembleTrainingProfile(profile);

  const { data: injuriesRaw } = await supabase
    .from("biomechanics_ledger")
    .select("body_part, description, restriction_type, tactical_adjustment, severity")
    .eq("user_id", userId)
    .eq("status", "active");
  // Packet-side collapse (2026-07-05, prod-bug fix): historical duplicate
  // ACTIVE rows (the model used to re-log the same flag every turn) ballooned
  // packets into the 100K-token range because injuries are never truncated.
  // Collapsing EXACT duplicates loses zero clinical information — distinct
  // descriptions/severities/restrictions all survive. The write path now
  // prevents new duplicates; this guards against the existing backlog and any
  // future writer that bypasses runTool.
  const injSeen = new Set<string>();
  const injuries = (injuriesRaw ?? []).filter((r: Record<string, unknown>) => {
    const key = [r.body_part, r.description, r.restriction_type ?? "", r.severity]
      .map((v) => String(v ?? "").toLowerCase().trim()).join("|");
    if (injSeen.has(key)) return false;
    injSeen.add(key);
    return true;
  });

  // Durable goals + hard deadlines the coach must plan toward. Merges the profile's
  // single goal field with structured agent_goals rows (e.g. "sub-5 Bronco by Aug 17").
  const { data: goalRows } = await supabase
    .from("agent_goals")
    .select("goal_text, metric, target_value, deadline")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("created_at", { ascending: true });

  // Backend-computed runway so the coach reasons about urgency without doing date math.
  const weeksTo = (deadline: string | null): number | null => {
    if (!deadline) return null;
    const ms = Date.parse(deadline) - Date.parse(date);
    return Number.isNaN(ms) ? null : Math.round((ms / 604800000) * 10) / 10; // weeks, 1 dp
  };

  const goalsAll = [
    ...(profile?.goal
      ? [{ text: profile.goal as string, horizon: (profile.target_timeline as string) ?? null }]
      : []),
    ...(goalRows ?? []).map((g: Record<string, unknown>) => ({
      text: g.goal_text as string,
      horizon: (g.deadline as string) ?? null,
      metric: (g.metric as string) ?? null,
      target: (g.target_value as string) ?? null,
      deadline: (g.deadline as string) ?? null,
      weeks_remaining: weeksTo((g.deadline as string) ?? null),
    })),
  ];
  // Same collapse for goals (2026-07-05): identical goal text = one entry.
  const goalSeen = new Set<string>();
  const goals = goalsAll.filter((g) => {
    const key = String(g.text ?? "").toLowerCase().trim();
    if (goalSeen.has(key)) return false;
    goalSeen.add(key);
    return true;
  });

  // Strictly PRIOR sessions (card_date < date). Today's cards are surfaced separately via
  // today_cards; bounding here keeps future-dated cards from leaking into "recent" when the
  // packet is assembled for a simulated/past date (regression harness) — and matches reality
  // in prod, where "recent" means already-done, never tomorrow.
  const { data: recentRaw } = await supabase
    .from("agent_workout_cards")
    .select("card_date, title, workout_type, exercises, status")
    .eq("user_id", userId)
    .lt("card_date", date)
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
          // M-005 mitigation: bound the unbounded `logged` field. See summarizeLogged.
          logged: summarizeLogged(e?.logged),
        }))
      : [],
  }));

  const { data: readiness } = await supabase
    .from("readiness_check")
    .select("soreness, joint_stiffness, sleep_energy, note, source")
    .eq("user_id", userId)
    .eq("check_date", date)
    .maybeSingle();

  // All of today's live cards (one per session type). Skipped cards are ignored.
  // Column projection: the model only needs id/workout_type/title/coach_note/status/exercises
  // to reason about today's sessions. user_id/card_date/created_at/updated_at/adapted_from are
  // runtime/audit metadata that wastes tokens. Token trim (Phase 1, see BACKLOG B-001).
  // Keep `id` and `workout_type` because coach-chat's runTool uses them for routing
  // edit_exercise/adapt_card to the right slot and threading adapted_from lineage.
  const { data: todayRaw } = await supabase
    .from("agent_workout_cards")
    .select("id, workout_type, title, coach_note, status, exercises")
    .eq("user_id", userId)
    .eq("card_date", date)
    .neq("status", "skipped")
    .order("created_at", { ascending: true });
  const today_cards: Record<string, unknown>[] = (todayRaw ?? []).map((c: Record<string, unknown>) => ({
    ...c,
    exercises: Array.isArray(c.exercises)
      ? (c.exercises as Record<string, unknown>[]).map((e) => ({
          name: e?.name ?? null,
          canonical_id: e?.canonical_id ?? null,
          prescription: e?.prescription ?? null,
          // M-005 mitigation: bound the unbounded `logged` field. See summarizeLogged.
          // video_link is UI-only — stripped to save tokens.
          logged: summarizeLogged(e?.logged),
        }))
      : [],
  }));
  const today_card = today_cards.find((c) => c.status === "planned") ?? today_cards[0] ?? null;

  // Active macro plan position (null-safe). today_focus derives from the positional split
  // skeleton: index 0 = the weekday of week_anchor_date, stepping one slot per calendar day.
  // Robust to current_week mutation (day-of-week position is stable mod the 7-slot skeleton).
  const { data: programRow } = await supabase
    .from("agent_program_state")
    .select(
      "id, plan_exists, program_length_weeks, current_week, week_anchor_date, phase_index, phase_name, block_intent, target_date, split, phases, coach_rationale",
    )
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  let today_focus: unknown = null;
  const split = Array.isArray(programRow?.split) ? (programRow!.split as unknown[]) : [];
  if (programRow?.week_anchor_date && split.length > 0) {
    const days = Math.floor(
      (Date.parse(date) - Date.parse(programRow.week_anchor_date as string)) / 86400000,
    );
    if (!Number.isNaN(days)) {
      today_focus = split[((days % split.length) + split.length) % split.length] ?? null;
    }
  }

  // Cap coach_rationale: free-form audit text, easy to bloat. 400 chars ≈ 100 tokens,
  // enough for "why this block exists" context without spilling.
  const COACH_RATIONALE_MAX = 400;
  const rationale = typeof programRow?.coach_rationale === "string"
    ? (programRow.coach_rationale as string).slice(0, COACH_RATIONALE_MAX)
    : null;
  // Build program payload omitting null fields. Cuts tokens when the athlete has no
  // formal plan yet (plan_exists=false today → only that flag ships). Token trim.
  // THE CLOCK IS DERIVED, NEVER TRUSTED (plan-alive D1, 2026-07-11): stored
  // current_week/phase rot (a live account sat at week 1 for 18 days). Derive
  // both from week_anchor_date + phases at read time; the packet always shows
  // derived truth. Lazy self-heal: when stored values drift, write them back
  // (once per drift — cheap, keeps legacy readers of the columns honest).
  const lenWeeks = typeof programRow?.program_length_weeks === "number"
    ? programRow.program_length_weeks : null;
  const derivedWeek = deriveCurrentWeek(
    (programRow?.week_anchor_date as string) ?? null, date, lenWeeks);
  const derivedPhase = derivePhaseFor(derivedWeek, programRow?.phases ?? null, lenWeeks);

  const program: Record<string, unknown> = { plan_exists: programRow?.plan_exists ?? false };
  if (programRow) {
    if (programRow.program_length_weeks != null) program.program_length_weeks = programRow.program_length_weeks;
    const weekOut = derivedWeek ?? (programRow.current_week as number | null);
    if (weekOut != null) program.current_week = weekOut;
    const phaseIdxOut = derivedPhase?.phase_index ?? (programRow.phase_index as number | null);
    if (phaseIdxOut != null) program.phase_index = phaseIdxOut;
    const phaseNameOut = derivedPhase?.phase_name ?? programRow.phase_name;
    if (phaseNameOut) program.phase_name = phaseNameOut;
    const intentOut = derivedPhase?.block_intent ?? programRow.block_intent;
    if (intentOut) program.block_intent = intentOut;
    if (programRow.target_date) program.target_date = programRow.target_date;
    if (split.length > 0) program.split = split;
    if (today_focus) program.today_focus = today_focus;
    if (rationale) program.coach_rationale = rationale;
    // Compact arc so the coach can SEE the whole plan (~40 tok max).
    if (Array.isArray(programRow.phases) && programRow.phases.length > 0) {
      program.phase_arc = (programRow.phases as Record<string, unknown>[])
        .slice(0, 6)
        .map((p) => `${p.phase_index ?? "?"}:${String(p.phase_name ?? "").slice(0, 24)}`)
        .join(" → ");
    }
    // Self-heal drift (await: single cheap update, fires ~once/week/user).
    if (programRow.id && clockDrift(
      programRow.current_week as number | null,
      programRow.phase_index as number | null,
      derivedWeek,
      derivedPhase?.phase_index ?? null,
    )) {
      const heal: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (derivedWeek != null) heal.current_week = derivedWeek;
      if (derivedPhase) {
        heal.phase_index = derivedPhase.phase_index;
        heal.phase_name = derivedPhase.phase_name;
        if (derivedPhase.block_intent) heal.block_intent = derivedPhase.block_intent;
      }
      const { error: healErr } = await supabase
        .from("agent_program_state").update(heal).eq("id", programRow.id);
      if (healErr) console.warn("[packet] clock self-heal failed:", healErr.message);
    }
  }

  // Proactive safety: compute banned-movement keywords from severe injuries so the
  // model can avoid them on the FIRST attempt, not just after a rejection.
  const severeForHints = (injuries ?? [])
    .filter((r) => r?.severity === "severe")
    .map((r) => ({
      restriction_type: (r.restriction_type as string) ?? null,
      body_part: (r.body_part as string) ?? "",
      description: (r.description as string) ?? "",
    }));
  const safety_hints = computeSafetyHints(severeForHints);

  // Nutrition summary (B-002): read-only additive bridge from meal_history +
  // nutrition_targets so the coach can reference macros, adherence, and last-meal
  // timing in coaching turns. Compact projection + compute locally; raw rows never
  // enter the packet (token-safe).
  //
  // Note on `date`: matches the rest of the packet — YYYY-MM-DD treated as UTC day
  // bounds. Matches production_schema `meal_history.created_at` timestamptz semantics.
  // 7-day window uses rolling calendar days, not "last 168h", for stable day-aligned
  // averages that line up with athlete expectation ("my week of eating").
  const dayStartIso = `${date}T00:00:00.000Z`;
  const dayEndIso = `${date}T23:59:59.999Z`;
  const sevenDayStartIso = new Date(Date.parse(dayStartIso) - 6 * 86400000).toISOString();

  // Latest active nutrition targets (matches UserContext.js pattern).
  const { data: targetsRow } = await supabase
    .from("nutrition_targets")
    .select("calorie_target, protein_target, carbs_target, fat_target")
    .eq("user_id", userId)
    .order("active_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  const targets = targetsRow
    ? {
        calories: Number(targetsRow.calorie_target ?? 0),
        protein_g: Number(targetsRow.protein_target ?? 0),
        carbs_g: Number(targetsRow.carbs_target ?? 0),
        fat_g: Number(targetsRow.fat_target ?? 0),
      }
    : null;

  // Pull 7 days of meals in one query: compact projection (no ingredients/meal_name
  // for old rows) so even heavy users (5+ meals/day) stay well under a kilobyte of
  // payload. We DO need meal_name for the LAST meal only — read separately below.
  const { data: mealsRows } = await supabase
    .from("meal_history")
    .select("id, total_calories, total_protein, total_carbs, total_fat, created_at")
    .eq("user_id", userId)
    .gte("created_at", sevenDayStartIso)
    .lte("created_at", dayEndIso);

  // Most recent meal overall (need meal_name for human-readable last_meal).
  // Tiny query — single row, projected down to 3 fields.
  const { data: lastMealRow } = await supabase
    .from("meal_history")
    .select("meal_name, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  // Coverage classification (never / lapsed / active + 14-day calibration count).
  // One extra date-only read over the 14-day window; the never/lapsed split
  // rides on lastMealRow (most recent log ever), so no unbounded history scan.
  // Null-safe: any read error collapses the block to null and the packet survives.
  const fourteenDayStartIso = new Date(Date.parse(dayStartIso) - 13 * 86400000).toISOString();
  let nutritionCoverage: NutritionCoverage | null = null;
  try {
    const coverageRead = await supabase
      .from("meal_history")
      .select("created_at")
      .eq("user_id", userId)
      .gte("created_at", fourteenDayStartIso)
      .lte("created_at", dayEndIso)
      .limit(300);
    if (coverageRead.error) {
      console.warn("[packet] nutrition coverage read failed:", coverageRead.error?.message ?? coverageRead.error);
    } else {
      const dates: unknown[] = (coverageRead.data ?? []).map((r: Record<string, unknown>) => r.created_at);
      if (lastMealRow?.created_at) dates.push(lastMealRow.created_at);
      nutritionCoverage = classifyNutritionCoverage(dates, date);
    }
  } catch (err) {
    console.warn("[packet] nutrition coverage threw:", err instanceof Error ? err.message : String(err));
  }

  // Local helpers — null-safe numeric coercion (DB columns are numeric).
  const n = (v: unknown): number => {
    const x = Number(v);
    return Number.isFinite(x) ? x : 0;
  };
  const round = (v: number): number => Math.round(v);
  const pct = (have: number, want: number): number | null => {
    if (!want || want <= 0) return null;
    return Math.max(0, Math.min(999, round((have / want) * 100)));
  };

  // Compute today's totals + count from the 7-day window (date-scoped, not created_at
  // day-bucket — date is the packet's reference day, kept consistent with the rest
  // of the packet which treats `date` as the canonical "today").
  const todayMeals = (mealsRows ?? []).filter((r: Record<string, unknown>) => {
    const ts = String(r.created_at ?? "");
    return ts >= dayStartIso && ts <= dayEndIso;
  });
  const todayTotals = todayMeals.reduce(
    (acc: { cal: number; p: number; c: number; f: number }, r: Record<string, unknown>) => ({
      cal: acc.cal + n(r.total_calories),
      p: acc.p + n(r.total_protein),
      c: acc.c + n(r.total_carbs),
      f: acc.f + n(r.total_fat),
    }),
    { cal: 0, p: 0, c: 0, f: 0 },
  );

  // Weekly averages: 7-day rolling sum ÷ 7 = per-day average. Alignment with calendar
  // days means a partial first day is still counted in the sum (matches UserContext.js
  // weekly-average pattern in context/UserContext.js).
  const weeklySum = (mealsRows ?? []).reduce(
    (acc: { cal: number; p: number; c: number; f: number }, r: Record<string, unknown>) => ({
      cal: acc.cal + n(r.total_calories),
      p: acc.p + n(r.total_protein),
      c: acc.c + n(r.total_carbs),
      f: acc.f + n(r.total_fat),
    }),
    { cal: 0, p: 0, c: 0, f: 0 },
  );
  const weeklyAvg = {
    calories: weeklySum.cal / 7,
    protein_g: weeklySum.p / 7,
    carbs_g: weeklySum.c / 7,
    fat_g: weeklySum.f / 7,
  };

  const hasMeals = (mealsRows?.length ?? 0) > 0;
  const todayPayload = hasMeals
    ? {
        calories: round(todayTotals.cal),
        protein_g: round(todayTotals.p),
        carbs_g: round(todayTotals.c),
        fat_g: round(todayTotals.f),
        meals_logged: todayMeals.length,
      }
    : null;

  const adherenceToday = todayPayload && targets
    ? {
        calories_pct: pct(todayPayload.calories, targets.calories) ?? 0,
        protein_pct: pct(todayPayload.protein_g, targets.protein_g) ?? 0,
        carbs_pct: pct(todayPayload.carbs_g, targets.carbs_g) ?? 0,
        fat_pct: pct(todayPayload.fat_g, targets.fat_g) ?? 0,
      }
    : null;

  const weeklyAdherence = targets
    ? {
        calories_pct: pct(weeklyAvg.calories, targets.calories) ?? 0,
        protein_pct: pct(weeklyAvg.protein_g, targets.protein_g) ?? 0,
        carbs_pct: pct(weeklyAvg.carbs_g, targets.carbs_g) ?? 0,
        fat_pct: pct(weeklyAvg.fat_g, targets.fat_g) ?? 0,
      }
    : null;

  // last_meal.hours_ago is rounded to 1 decimal so the model gets a sense of "recent"
  // vs "ages ago" without spurious precision.
  let lastMealPayload: NutritionSummary["last_meal"] = null;
  if (lastMealRow?.created_at) {
    const hoursRaw = (Date.parse(dayEndIso) - Date.parse(String(lastMealRow.created_at))) / 3600000;
    if (Number.isFinite(hoursRaw) && hoursRaw >= 0) {
      lastMealPayload = {
        hours_ago: Math.round(hoursRaw * 10) / 10,
        name: String(lastMealRow.meal_name ?? "meal"),
      };
    }
  }

  const nutrition_summary: NutritionSummary = {
    has_targets: targets !== null,
    has_meals: hasMeals,
    today: todayPayload,
    targets,
    adherence_today: adherenceToday,
    last_meal: lastMealPayload,
    weekly_avg_adherence: weeklyAdherence,
    coverage: nutritionCoverage,
  };

  // ── Memory map blocks (design doc §3–5, T3) ──
  // Every read is wrapped in a table-missing fallback so the packet survives
  // BEFORE the migration lands (deploy-order edge case: edge function deployed
  // before supabase/migrations/ ships the new tables). On ANY error the block
  // collapses to its default ([] / null). Real errors still surface via the
  // console.warn below so the regression harness and prod telemetry can spot
  // repeated failures — the packet just doesn't lose the rest of its rows.

  // Tier 1: memories (≤12 by salience + last_affirmed_at desc, with read-time decay).
  // Over-fetch 2x to allow the ranker to re-sort after effectiveSalience applies
  // the 120-day decay (a high-salience but stale row may rank below a fresher
  // medium-salience row once decay is applied — design §3).
  const memoriesRead = await supabase
    .from("agent_coach_memories")
    .select("id, category, content, salience, status, last_affirmed_at")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("salience", { ascending: false })
    .order("last_affirmed_at", { ascending: false })
    .limit(MEMORY_PACKET_CAP * 2);
  const memories: { id: string; category: string; content: string }[] =
    memoriesRead.error
      ? (isMissingRelationError(memoriesRead.error)
          ? []
          : (console.warn("[packet] memories read failed:", memoriesRead.error?.message ?? memoriesRead.error), []))
      : assembleMemoriesBlock(memoriesRead.data ?? [], date);

  // Tier 2: exercise state (≤12 by last_seen_date desc). Order+limit at the DB
  // so the projector never has to sort a large set; the projector still
  // defends against garbage dates because last_seen_date is nullable in the
  // schema (draft_02_agent_exercise_state.sql).
  const exerciseStateRead = await supabase
    .from("agent_exercise_state")
    .select("display_name, last_logged, prev_logged, best_logged, sessions_count, last_seen_date")
    .eq("user_id", userId)
    .order("last_seen_date", { ascending: false })
    .limit(EXERCISE_STATE_PACKET_CAP);
  const exercise_state: ExerciseStateRow[] =
    exerciseStateRead.error
      ? (isMissingRelationError(exerciseStateRead.error)
          ? []
          : (console.warn("[packet] exercise_state read failed:", exerciseStateRead.error?.message ?? exerciseStateRead.error), []))
      : assembleExerciseStateBlock(exerciseStateRead.data ?? []);

  // Tier 3: episodes — two independent single-row queries (latest week + latest
  // month). One combined query would be more efficient but introduces ambiguity
  // around how many of each period_type to fetch when a user's history skews
  // heavily week-only or month-only. Two limit-1 queries are simpler, smaller,
  // and have a fully-deterministic "most recent" semantics.
  const lastWeekRead = await supabase
    .from("agent_episodes")
    .select("period_type, period_start, period_end, summary, outlook")
    .eq("user_id", userId)
    .eq("period_type", "week")
    .order("period_start", { ascending: false })
    .limit(1)
    .maybeSingle();
  const last_week: EpisodeBlock | null =
    lastWeekRead.error
      ? (isMissingRelationError(lastWeekRead.error)
          ? null
          : (console.warn("[packet] last_week read failed:", lastWeekRead.error?.message ?? lastWeekRead.error), null))
      : assembleEpisodeBlock(lastWeekRead.data, "week");

  const lastMonthRead = await supabase
    .from("agent_episodes")
    .select("period_type, period_start, period_end, summary")
    .eq("user_id", userId)
    .eq("period_type", "month")
    .order("period_start", { ascending: false })
    .limit(1)
    .maybeSingle();
  const last_month: EpisodeBlock | null =
    lastMonthRead.error
      ? (isMissingRelationError(lastMonthRead.error)
          ? null
          : (console.warn("[packet] last_month read failed:", lastMonthRead.error?.message ?? lastMonthRead.error), null))
      : assembleEpisodeBlock(lastMonthRead.data, "month");

  return {
    profile: profile ?? null,
    injuries: injuries ?? [],
    goals,
    recent_sessions,
    readiness: readiness ?? null,
    live: null, // Health sync (sleep/RHR) wired in a later ticket; native-only.
    today_card,
    today_cards,
    program,
    nutrition_summary,
    safety_hints,
    training_profile,
    memories,
    exercise_state,
    last_week,
    last_month,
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
      const name = normalizeName(String(e?.name ?? ""));
      if (name && e?.canonical_id && !map[name]) map[name] = e.canonical_id as string;
    }
  }
  return map;
}

// Exercise identity resolver (Ticket 0.4, architecture §7). Emergent, not authored:
// the canonical vocabulary IS the user's card history (buildCanonicalMap), so a resolved
// id persists onto the saved card and is reused for free next time - no alias table.
//
// Two passes, biased toward SPLITTING: a duplicate canonical is harmless, a wrong merge
// corrupts weight history. (1) keep explicit ids + reuse exact-name matches for free.
// (2) ONE cheap-model call for whatever's left; merge only on a confident, real match.
export async function resolveExercises(
  exercises: Record<string, unknown>[],
  nameToCanonical: Record<string, string>,
): Promise<Record<string, unknown>[]> {
  const rows = exercises.map((e) => {
    const name = String(e?.name ?? "").trim();
    const norm = normalizeName(name);
    const canonical_id = (e?.canonical_id as string) || nameToCanonical[norm] || null;
    return { e, name, norm, canonical_id };
  });

  const unresolved = rows.filter((r) => !r.canonical_id && r.name);
  if (unresolved.length > 0) {
    const candidates = Object.keys(nameToCanonical).slice(0, RESOLVER_CANDIDATE_CAP);
    const aliases: Record<string, string | null> = candidates.length > 0
      ? await llmResolveAliases(unresolved.map((r) => r.name), candidates)
      : {};
    for (const r of unresolved) {
      const matchNorm = aliases[r.norm] ?? null;
      // Only accept a match that resolves to a real canonical id; else mint a fresh one (split).
      r.canonical_id = (matchNorm && nameToCanonical[matchNorm]) || crypto.randomUUID();
    }
  }

  return rows.map((r) => ({ ...r.e, name: r.name, canonical_id: r.canonical_id }));
}

// One cheap-model call: for each NEW name, which EXISTING movement (if any) is it the SAME as?
// Returns { normalized-new-name -> normalized-existing-name | null }. Any failure or
// hallucinated match -> null (split). Never throws into the write path.
async function llmResolveAliases(
  newNames: string[],
  candidates: string[],
): Promise<Record<string, string | null>> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey || newNames.length === 0 || candidates.length === 0) return {};

  const system =
    `You are an exercise-identity resolver. Decide whether each NEW movement is the SAME movement as one already in the athlete's history.
SAME only if it trains the same primary muscle with the same implement AND the same movement pattern and body position.
DIFFERENT if any of these differ: implement (barbell / dumbbell / machine / cable / bodyweight), angle (flat / incline / decline), stance or foot/heel elevation, unilateral vs bilateral, or a grip change that shifts the emphasis.
When unsure, answer DIFFERENT. A wrong match corrupts the athlete's weight history; a miss is harmless - so BIAS TOWARD DIFFERENT.`;

  const user =
    `EXISTING movements:\n${candidates.map((c) => `- ${c}`).join("\n")}\n\n` +
    `For each NEW movement, return the EXISTING movement name it is the SAME as, or null.\n` +
    `NEW movements:\n${newNames.map((n) => `- ${n}`).join("\n")}\n\n` +
    `Respond with ONLY a JSON object mapping each NEW name to an existing name or null, ` +
    `e.g. {"db bench press":"dumbbell bench press","cyclist squat":null}.`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${RESOLVER_MODEL}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 1024,
            responseMimeType: "application/json",
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      },
    );
    if (!res.ok) {
      console.error("resolver llm error", res.status, await res.text());
      return {};
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return {};
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const candidateSet = new Set(candidates.map((c) => normalizeName(c)));
    const out: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const match = typeof v === "string" ? normalizeName(v) : "";
      // Reject hallucinated matches that aren't in the candidate vocabulary (bias-to-split).
      out[normalizeName(k)] = match && candidateSet.has(match) ? match : null;
    }
    return out;
  } catch (err) {
    console.error("resolver llm threw", err);
    return {};
  }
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

// ALL active ledger rows (any severity). One read serves BOTH deterministic
// floors in saveCardWithSafety: the condition screen (safety_screen.ts — note
// rows count: condition facts like "diastasis recti" are stored at severity
// 'note') and the severe-injury backstop (checkViolations, filtered in JS).
export async function loadActiveLedgerRows(supabase: Supa, userId: string) {
  const { data } = await supabase
    .from("biomechanics_ledger")
    .select("restriction_type, body_part, description, severity")
    .eq("user_id", userId)
    .eq("status", "active");
  return (data ?? []) as {
    restriction_type: string | null;
    body_part: string;
    description: string;
    severity: string | null;
  }[];
}

// Deterministic catastrophic-only check. Two deterministic floors, both severe-only:
// (1) restriction_type keyword bans; (2) body-region bans for ANY severe row (covers the
// gap where a severe injury has no restriction_type set). Both LLM-bypassed.
export function checkViolations(
  exercises: Record<string, unknown>[],
  severeRows: { restriction_type: string | null; body_part?: string | null }[],
): Violation[] {
  if (severeRows.length === 0) return [];
  const active = severeRows
    .map((r) => r.restriction_type)
    .filter((t): t is string => !!t && t in SEVERE_RESTRICTIONS);

  const seen = new Set<string>();
  const violations: Violation[] = [];
  const flag = (exercise: string, restriction: string) => {
    const key = `${exercise.toLowerCase()}|${restriction}`;
    if (!seen.has(key)) { seen.add(key); violations.push({ exercise, restriction }); }
  };

  for (const e of exercises) {
    const original = String(e?.name ?? "");
    const name = original.toLowerCase();
    if (!name) continue;
    // (1) restriction_type bans
    for (const restriction of active) {
      if (SEVERE_RESTRICTIONS[restriction].some((kw) => name.includes(kw))) flag(original, restriction);
    }
    // (2) body-region bans for every severe row
    for (const row of severeRows) {
      const bp = String(row.body_part ?? "").toLowerCase();
      if (!bp) continue;
      for (const [region, kws] of Object.entries(SEVERE_BODYPART_BANS)) {
        if (bp.includes(region) && kws.some((kw) => name.includes(kw))) flag(original, `severe:${region}`);
      }
    }
  }
  return violations;
}

// `removed` (both arms): exercises stripped by the deterministic condition
// screen (safety_screen.ts). On "ok" the card saved WITHOUT them — callers
// should surface the substitutions. On "rejected" with a `reason`, EVERY
// exercise was screened out (violations mirror the removals so existing
// rejection→replan plumbing works unchanged).
export type SaveResult =
  | { status: "ok"; card_id: string; exercises: Record<string, unknown>[]; removed?: RemovedExercise[] }
  | { status: "rejected"; violations: Violation[]; removed?: RemovedExercise[]; reason?: string };

// Resolve -> condition screen -> backstop -> persist. The ONE write path;
// coach-chat, memory-maintenance, onboarding-plan, render & generate all use it.
// deno-lint-ignore no-explicit-any
export async function saveCardWithSafety(
  supabase: Supa,
  userId: string,
  card: any,
): Promise<SaveResult> {
  const when: string = card.when || card.card_date || new Date().toISOString().slice(0, 10);
  const exercises: Record<string, unknown>[] = Array.isArray(card.exercises) ? card.exercises : [];

  const nameToCanonical = await buildCanonicalMap(supabase, userId);
  const resolved = await resolveExercises(exercises, nameToCanonical);

  // ONE ledger read serves both deterministic floors (was severe-only before
  // the 2026-07-14 live-fire fix; the condition screen needs note rows too).
  const ledgerRows = await loadActiveLedgerRows(supabase, userId);

  // Floor 1 — condition screen (postpartum core / pregnancy / osteoporosis).
  // Runs BEFORE the severe backstop. Strips banned movements; a fully-emptied
  // card is rejected outright. No detected condition ⇒ byte-for-byte no-op.
  const conditions = detectConditions(ledgerRows.map((r) => ({
    body_part: r.body_part,
    description: r.description,
    restriction: r.restriction_type,
    severity: r.severity,
    status: "active", // the query already filtered on status='active'
  })));
  const screen = screenExercises(conditions, resolved);
  if (screen.removed.length > 0 && screen.allowed.length === 0) {
    return {
      status: "rejected",
      violations: screen.removed.map((r) => ({ exercise: r.name, restriction: r.reason })),
      removed: screen.removed,
      reason: `condition safety screen removed every exercise: ${
        screen.removed.map((r) => `${r.name} (${r.reason})`).join("; ")
      }`,
    };
  }
  const survivors = screen.allowed;
  const removedNote = screen.removed.length > 0 ? { removed: screen.removed } : {};

  // Floor 2 — severe-injury backstop (unchanged semantics; severe rows only).
  const severeRows = ledgerRows.filter((r) => r.severity === "severe");
  const violations = checkViolations(survivors, severeRows);
  if (violations.length > 0) return { status: "rejected", violations, ...removedNote };

  const row = {
    user_id: userId,
    card_date: when,
    workout_type: card.type ?? card.workout_type ?? null,
    title: card.title ?? null,
    coach_note: card.coach_note ?? null,
    status: card.status ?? "planned",
    adapted_from: card.adapted_from ?? null,
    exercises: survivors,
  };

  // Each session TYPE is its own slot for the day, so a new type adds a card
  // instead of overwriting another (e.g. mobility never clobbers the weights card).
  let existingQuery = supabase
    .from("agent_workout_cards")
    .select("id")
    .eq("user_id", userId)
    .eq("card_date", when)
    .eq("status", "planned");
  if (row.workout_type) existingQuery = existingQuery.eq("workout_type", row.workout_type);
  const { data: existing } = await existingQuery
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

  return { status: "ok", card_id, exercises: survivors, ...removedNote };
}
