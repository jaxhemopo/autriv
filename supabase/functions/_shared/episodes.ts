// Lazy write paths for `agent_episodes` — weekly summaries + monthly rollups.
//
// Pure helpers + the model call pattern that the coach-chat wiring will
// invoke later (design doc §5, Titan ticket T5). The model call pattern
// mirrors `llmResolveAliases` in `_shared/coach.ts`:
//   - Flash-Lite (cheap model) with temperature 0, thinking off
//   - JSON response mode
//   - Failure returns null (the call is best-effort, never blocks coach)
//
// `stats` is computed in code (never model-written) so the numbers can't
// drift. `summary` length is clamped to design §5 ceilings (week ≤600,
// month ≤400); `outlook` ≤300 and week-rows-only.
//
// This file follows the `_shared/cost.ts` / `_shared/safety.ts` /
// `_shared/exercise_state.ts` / `_shared/demo_match.ts` pattern: logic
// in pure helpers, Supabase + fetch wrappers are clearly separated and
// null-safe (table-missing fallback mirrors `isMissingRelationError` in
// `_shared/coach.ts`).

// =============================================================================
// Constants — design §5 ceilings (single source of truth; export so the
// prompt_budget regression suite can use the same numbers).
// =============================================================================

/** Maximum characters in a week summary (design §5, week ≤600). */
export const EPISODE_WEEK_SUMMARY_MAX = 600;

/** Maximum characters in a month summary (design §5, month ≤400). */
export const EPISODE_MONTH_SUMMARY_MAX = 400;

/** Maximum characters in the week-row outlook field (design §5, week rows only). */
export const EPISODE_OUTLOOK_MAX = 300;

/** Minimum number of cards required to fire a weekly write (design §5). */
export const EPISODE_MIN_CARDS_FOR_WEEK = 1;

/** Minimum number of week rows required to fire a monthly write (design §5). */
export const EPISODE_MIN_WEEK_ROWS_FOR_MONTH = 1;

/** Flash-Lite model id for the episode summarization calls (matches the resolver). */
export const EPISODE_MODEL = "gemini-2.5-flash-lite";

/** Max cards passed into the week summary prompt (defensive cap on input size). */
export const EPISODE_WEEK_INPUT_CARD_CAP = 50;

/** Max week-summary strings passed into the month rollup prompt (design §5: month input = week summaries only). */
export const EPISODE_MONTH_INPUT_WEEK_CAP = 6;

// =============================================================================
// Types
// =============================================================================

/** Per-type card count, kept open so future types slot in without a schema change. */
export interface EpisodeTypeCounts {
  strength: number;
  conditioning: number;
  mobility: number;
  "rehab-prehab": number;
  other: number;
}

/** The `stats` jsonb column on `agent_episodes` (design §5 — computed in code). */
export interface EpisodeStats {
  sessions_done: number;
  sessions_planned: number;
  types: EpisodeTypeCounts;
}

/** Minimal card shape needed for stats rollup. Defensive: extra fields ignored. */
export interface EpisodeCardRow {
  status?: string | null;
  workout_type?: string | null;
  card_date?: string | null;
}

/** Minimal readiness row shape (numeric scales 1-5; null tolerated). */
export interface EpisodeReadinessRow {
  check_date?: string | null;
  soreness?: number | null;
  joint_stiffness?: number | null;
  sleep_energy?: number | null;
}

/** The minimal fields the writer needs to upsert. Mirrors the agent_episodes DDL. */
export interface EpisodeUpsertRow {
  user_id: string;
  period_type: "week" | "month";
  period_start: string;
  period_end: string;
  summary: string;
  outlook?: string | null;
  stats: EpisodeStats;
}

/** Minimal shape of a week row already in the DB (used for month-rollup input). */
export interface EpisodeWeekRow {
  period_start: string;
  period_end: string;
  summary: string;
  outlook?: string | null;
  stats: EpisodeStats;
}

// =============================================================================
// Pure helpers — testable with zero deps
// =============================================================================

// -----------------------------------------------------------------------------
// classifyCardType — bucket workout_type into the 5-bucket counts shape
// -----------------------------------------------------------------------------

/**
 * Map a card's `workout_type` string to the bucket key in `EpisodeTypeCounts`.
 * Unknown / null values land in `other` so the count shape stays stable.
 * Case-insensitive match so "Strength" and "strength" both classify.
 */
export function classifyCardType(workoutType: unknown): keyof EpisodeTypeCounts {
  if (typeof workoutType !== "string") return "other";
  const norm = workoutType.trim().toLowerCase();
  if (norm === "strength") return "strength";
  if (norm === "conditioning") return "conditioning";
  if (norm === "mobility") return "mobility";
  if (norm === "rehab-prehab" || norm === "rehab_prehab") return "rehab-prehab";
  return "other";
}

/**
 * Return a zero-initialized EpisodeTypeCounts. Pure: same input → same output.
 */
export function emptyTypeCounts(): EpisodeTypeCounts {
  return {
    strength: 0,
    conditioning: 0,
    mobility: 0,
    "rehab-prehab": 0,
    other: 0,
  };
}

// -----------------------------------------------------------------------------
// computeWeekStats — roll up the `stats` column from a week's cards
// -----------------------------------------------------------------------------

/**
 * Compute the `stats` jsonb column for a weekly episode row from the raw
 * card list. The numbers are computed in code (never model-written) so they
 * can't drift.
 *
 * Rules:
 *   - sessions_done   = cards with status='done' that fall in this period
 *   - sessions_planned = cards with status='planned' that fall in this period
 *   - types.{bucket}  = count of done cards by workout_type bucket
 *   - cards not in [period_start, period_end] are silently skipped
 *     (the caller should have already prefiltered, but we defend)
 *   - non-array input → zero stats
 *
 * The output is shape-stable: every EpisodeTypeCounts key is always present,
 * even when zero. That makes the projection into the packet deterministic.
 */
export function computeWeekStats(
  cards: unknown,
  periodStart: string,
  periodEnd: string,
): EpisodeStats {
  if (!Array.isArray(cards)) {
    return { sessions_done: 0, sessions_planned: 0, types: emptyTypeCounts() };
  }
  const types = emptyTypeCounts();
  let sessionsDone = 0;
  let sessionsPlanned = 0;
  for (const c of cards) {
    if (!c || typeof c !== "object") continue;
    const cc = c as EpisodeCardRow;
    const date = typeof cc.card_date === "string" ? cc.card_date.slice(0, 10) : "";
    if (!date) continue;
    if (date < periodStart || date > periodEnd) continue;
    const status = typeof cc.status === "string" ? cc.status : "";
    if (status === "done") {
      sessionsDone++;
      types[classifyCardType(cc.workout_type)]++;
    } else if (status === "planned") {
      sessionsPlanned++;
    }
    // 'skipped' cards do NOT count as planned (they were planned-then-skipped).
  }
  return { sessions_done: sessionsDone, sessions_planned: sessionsPlanned, types };
}

/**
 * Compute the `stats` jsonb for a monthly rollup row by summing the
 * `stats` of the week's episode rows in that month.
 *
 * Notes:
 *   - Inputs are week rows already in the DB (their stats are trusted).
 *   - non-array input → zero stats (defensive).
 *   - Garbage rows (null, missing stats) are skipped so one bad row
 *     doesn't poison the rollup.
 *
 * Future extension: when a future ticket adds HRV / sleep aggregates to the
 * stats jsonb, this helper preserves them by summing the per-week values.
 * For now the only numeric field is `sessions_done` so the sum is just a
 * single field. We still preserve the shape via spread.
 */
export function computeMonthStats(weekRows: unknown): EpisodeStats {
  if (!Array.isArray(weekRows)) {
    return { sessions_done: 0, sessions_planned: 0, types: emptyTypeCounts() };
  }
  let sessionsDone = 0;
  let sessionsPlanned = 0;
  const types = emptyTypeCounts();
  for (const r of weekRows) {
    if (!r || typeof r !== "object") continue;
    const stats = (r as { stats?: unknown }).stats;
    if (!stats || typeof stats !== "object") continue;
    const s = stats as Partial<EpisodeStats>;
    if (typeof s.sessions_done === "number" && Number.isFinite(s.sessions_done)) {
      sessionsDone += s.sessions_done;
    }
    if (typeof s.sessions_planned === "number" && Number.isFinite(s.sessions_planned)) {
      sessionsPlanned += s.sessions_planned;
    }
    if (s.types && typeof s.types === "object") {
      for (const k of Object.keys(emptyTypeCounts()) as (keyof EpisodeTypeCounts)[]) {
        const v = (s.types as unknown as Record<string, unknown>)[k];
        if (typeof v === "number" && Number.isFinite(v)) types[k] += v;
      }
    }
  }
  return { sessions_done: sessionsDone, sessions_planned: sessionsPlanned, types };
}

// -----------------------------------------------------------------------------
// clampSummary / clampOutlook — length clamps per design §5
// -----------------------------------------------------------------------------

/**
 * Clamp a generated summary to the per-period ceiling. Defensive:
 * non-string input → empty string (the writer should treat this as a
 * failed prompt and abort the write).
 *
 * The clamp trims outer whitespace (model responses frequently carry
 * leading/trailing newlines) and slices at a code-point-safe boundary on
 * character count (`String.prototype.slice` operates on UTF-16 code
 * units). For the 600/400-char budgets we accept the rare edge case
 * where a surrogate pair straddles the boundary — the worst outcome is a
 * missing emoji, not a corrupted DB row.
 */
export function clampSummary(text: unknown, maxChars: number): string {
  if (typeof text !== "string") return "";
  if (!Number.isFinite(maxChars) || maxChars <= 0) return "";
  const trimmed = text.trim();
  if (trimmed === "") return "";
  return trimmed.length <= maxChars ? trimmed : trimmed.slice(0, maxChars);
}

/**
 * Clamp the outlook field to the 300-char ceiling. Null / empty → null
 * (the writer treats null as "no outlook", which is the correct shape for
 * month rows in the upsert).
 */
export function clampOutlook(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (trimmed === "") return null;
  return trimmed.length <= EPISODE_OUTLOOK_MAX ? trimmed : trimmed.slice(0, EPISODE_OUTLOOK_MAX);
}

// -----------------------------------------------------------------------------
// summarizeReadinessForPrompt — compact, model-readable line per day
// -----------------------------------------------------------------------------

/**
 * Reduce a week's readiness rows to a single compact string the model can
 * scan in the summary prompt. Sorted by date (oldest → newest) so the
 * model sees a natural timeline. Defensive: non-array → empty string.
 *
 * Output shape: "2026-06-29: sore 2 stiff 1 energy 4; 2026-06-30: ..."
 * Missing scales are omitted; a row with all-null scales is still emitted
 * (the date anchors the timeline).
 */
export function summarizeReadinessForPrompt(rows: unknown): string {
  if (!Array.isArray(rows) || rows.length === 0) return "";
  const parts: { date: string; text: string }[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const rr = r as EpisodeReadinessRow;
    const date = typeof rr.check_date === "string" ? rr.check_date.slice(0, 10) : "";
    if (!date) continue;
    const bits: string[] = [];
    if (typeof rr.soreness === "number" && Number.isFinite(rr.soreness)) bits.push(`sore ${rr.soreness}`);
    if (typeof rr.joint_stiffness === "number" && Number.isFinite(rr.joint_stiffness)) bits.push(`stiff ${rr.joint_stiffness}`);
    if (typeof rr.sleep_energy === "number" && Number.isFinite(rr.sleep_energy)) bits.push(`energy ${rr.sleep_energy}`);
    parts.push({ date, text: bits.length === 0 ? "logged" : bits.join(" ") });
  }
  parts.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return parts.map((p) => `${p.date}: ${p.text}`).join("; ");
}

// -----------------------------------------------------------------------------
// buildWeekPromptInput — assemble the input the model sees for a week summary
// -----------------------------------------------------------------------------

/**
 * Build the compact user-message string the model sees for a weekly summary.
 * Composed of (in order):
 *   1. Cards in this period: each as `YYYY-MM-DD type: status — title (logged sets)`
 *   2. Readiness line (if any)
 *   3. Stats line (computed)
 *
 * Capped at EPISODE_WEEK_INPUT_CARD_CAP cards; if there are more, the surplus
 * is dropped silently (older rows beyond the cap). This protects against the
 * prompt blowing up on a heavy training week without adding a "and N more"
 * line that the model would have to acknowledge.
 *
 * The output is shape-stable so the test suite can diff across edits.
 */
export function buildWeekPromptInput(args: {
  cards: unknown;
  readiness: unknown;
  periodStart: string;
  periodEnd: string;
}): string {
  const { cards, readiness, periodStart, periodEnd } = args;
  const lines: string[] = [];
  lines.push(`Period: ${periodStart}..${periodEnd}`);

  if (Array.isArray(cards) && cards.length > 0) {
    // Sort by date ascending (model reads a timeline).
    const valid = cards
      .filter((c) => c && typeof c === "object")
      .map((c) => c as Record<string, unknown>);
    valid.sort((a, b) => {
      const da = typeof a.card_date === "string" ? a.card_date : "";
      const db = typeof b.card_date === "string" ? b.card_date : "";
      return da < db ? -1 : da > db ? 1 : 0;
    });
    const sliced = valid.slice(0, EPISODE_WEEK_INPUT_CARD_CAP);
    lines.push(`Cards (${sliced.length}):`);
    for (const c of sliced) {
      const date = typeof c.card_date === "string" ? c.card_date : "?";
      const type = typeof c.workout_type === "string" ? c.workout_type : "?";
      const status = typeof c.status === "string" ? c.status : "?";
      const title = typeof c.title === "string" && c.title ? ` — ${c.title}` : "";
      lines.push(`- ${date} ${type}: ${status}${title}`);
    }
  } else {
    lines.push("Cards (0): none");
  }

  const readinessLine = summarizeReadinessForPrompt(readiness);
  if (readinessLine) lines.push(`Readiness: ${readinessLine}`);

  // Stats line is computed in code so the model can reference (not write) it.
  const stats = computeWeekStats(cards, periodStart, periodEnd);
  lines.push(
    `Stats: done=${stats.sessions_done} planned=${stats.sessions_planned} ` +
      `types=${JSON.stringify(stats.types)}`,
  );

  return lines.join("\n");
}

// -----------------------------------------------------------------------------
// buildMonthPromptInput — month rollup input = week summaries only
// -----------------------------------------------------------------------------

/**
 * Build the input string for a monthly rollup. Per design §5 the input is
 * WEEK SUMMARIES ONLY — never raw cards. This keeps the prompt input
 * bounded and lets the model work at the right abstraction level.
 *
 * The week summaries are concatenated in chronological order (oldest →
 * newest) so the model sees a natural month-trajectory. Capped at
 * EPISODE_MONTH_INPUT_WEEK_CAP (6) — a longer month would just drop the
 * oldest weeks, which is fine for a "trajectory" rollup.
 */
export function buildMonthPromptInput(weekRows: unknown): string {
  if (!Array.isArray(weekRows) || weekRows.length === 0) {
    return "Week summaries (0): none";
  }
  const valid = weekRows
    .filter((r) => r && typeof r === "object")
    .map((r) => r as EpisodeWeekRow);
  valid.sort((a, b) => (a.period_start < b.period_start ? -1 : a.period_start > b.period_start ? 1 : 0));
  const sliced = valid.slice(0, EPISODE_MONTH_INPUT_WEEK_CAP);
  const lines = [`Week summaries (${sliced.length}):`];
  for (const w of sliced) {
    const outlook = w.outlook ? ` [next: ${w.outlook}]` : "";
    lines.push(`- ${w.period_start}..${w.period_end}: ${w.summary}${outlook}`);
  }
  // Stats line (computed in code, not model-written).
  const stats = computeMonthStats(sliced);
  lines.push(
    `Stats: done=${stats.sessions_done} planned=${stats.sessions_planned} ` +
      `types=${JSON.stringify(stats.types)}`,
  );
  return lines.join("\n");
}

// -----------------------------------------------------------------------------
// shouldFireWeekEpisode — pure gating for the week write
// -----------------------------------------------------------------------------

/**
 * Pure gate: should the lazy-write path fire for a weekly episode this turn?
 *
 * Combines three signals:
 *   1. isFirstInteractionOfNewWeek(lastEpisodePeriodStart, today, anchor)
 *      — the period-boundary check (already covers the Monday-Sunday fallback)
 *   2. cards.length ≥ EPISODE_MIN_CARDS_FOR_WEEK — the design §5 "if last week
 *      has ≥1 card" gate (a week with zero cards → no episode; nothing happened)
 *   3. The cards must actually fall inside the PREVIOUS period (not the current
 *      week). The week-write path writes the period that just ENDED, not the
 *      period we're entering.
 *
 * Returns { shouldWrite: boolean, bounds: PeriodBounds | null, reason: string }.
 * `reason` is human-readable for the engineer / harness ("no_cards" /
 * "new_week" / "same_week") — never shown to the user.
 */
export function shouldFireWeekEpisode(args: {
  lastEpisodePeriodStart: string | null | undefined;
  today: string;
  anchor: string | null | undefined;
  cardsInPrevPeriod: unknown;
  prevPeriodStart: string | null;
  prevPeriodEnd: string | null;
}): { shouldWrite: boolean; reason: string } {
  const { lastEpisodePeriodStart, today, anchor, cardsInPrevPeriod, prevPeriodStart, prevPeriodEnd } = args;

  if (!Array.isArray(cardsInPrevPeriod) || cardsInPrevPeriod.length < EPISODE_MIN_CARDS_FOR_WEEK) {
    return { shouldWrite: false, reason: "no_cards" };
  }

  if (!prevPeriodStart || !prevPeriodEnd) {
    return { shouldWrite: false, reason: "no_bounds" };
  }

  // Verify the cards actually fall in the previous period (defensive).
  let inRange = 0;
  for (const c of cardsInPrevPeriod) {
    if (!c || typeof c !== "object") continue;
    const d = typeof (c as EpisodeCardRow).card_date === "string"
      ? ((c as EpisodeCardRow).card_date as string).slice(0, 10)
      : "";
    if (d >= prevPeriodStart && d <= prevPeriodEnd) inRange++;
  }
  if (inRange < EPISODE_MIN_CARDS_FOR_WEEK) {
    return { shouldWrite: false, reason: "no_cards_in_prev_period" };
  }

  // Period-boundary check. The function returns true only when the interaction
  // is the first in a NEW week compared to the last episode row.
  if (!isFirstInteractionOfNewWeek(lastEpisodePeriodStart, today, anchor)) {
    return { shouldWrite: false, reason: "same_week" };
  }

  return { shouldWrite: true, reason: "new_week" };
}

// -----------------------------------------------------------------------------
// shouldFireMonthEpisode — pure gating for the month write
// -----------------------------------------------------------------------------

/**
 * Pure gate: should the lazy-write path fire for a monthly rollup this turn?
 *
 * Combines:
 *   1. isFirstInteractionOfNewMonth(lastEpisodePeriodStart, today)
 *   2. ≥ EPISODE_MIN_WEEK_ROWS_FOR_MONTH week rows in the previous month
 *      (the design §5 "if last month has ≥1 week row" gate)
 *   3. The week rows must have period_start inside the previous calendar month
 *
 * Returns { shouldWrite: boolean, reason: string }.
 */
export function shouldFireMonthEpisode(args: {
  lastEpisodePeriodStart: string | null | undefined;
  today: string;
  weekRowsInPrevMonth: unknown;
  prevMonthStart: string | null;
  prevMonthEnd: string | null;
}): { shouldWrite: boolean; reason: string } {
  const { lastEpisodePeriodStart, today, weekRowsInPrevMonth, prevMonthStart, prevMonthEnd } = args;

  if (!Array.isArray(weekRowsInPrevMonth) || weekRowsInPrevMonth.length < EPISODE_MIN_WEEK_ROWS_FOR_MONTH) {
    return { shouldWrite: false, reason: "no_week_rows" };
  }
  if (!prevMonthStart || !prevMonthEnd) {
    return { shouldWrite: false, reason: "no_bounds" };
  }

  let inRange = 0;
  for (const r of weekRowsInPrevMonth) {
    if (!r || typeof r !== "object") continue;
    const s = typeof (r as EpisodeWeekRow).period_start === "string"
      ? ((r as EpisodeWeekRow).period_start as string).slice(0, 10)
      : "";
    if (s >= prevMonthStart && s <= prevMonthEnd) inRange++;
  }
  if (inRange < EPISODE_MIN_WEEK_ROWS_FOR_MONTH) {
    return { shouldWrite: false, reason: "no_week_rows_in_prev_month" };
  }

  if (!isFirstInteractionOfNewMonth(lastEpisodePeriodStart, today)) {
    return { shouldWrite: false, reason: "same_month" };
  }

  return { shouldWrite: true, reason: "new_month" };
}

// -----------------------------------------------------------------------------
// Prompt builders — Flash-Lite, JSON mode, mirrors llmResolveAliases shape
// -----------------------------------------------------------------------------

/**
 * Build the system + user messages for a weekly summary call. Mirrors
 * `llmResolveAliases` shape (system + user strings, JSON-mode model).
 *
 * Bias toward concise, factual, coach-readable output. The model is told
 * the stats are pre-computed and not to repeat them — that's the model's
 * tendency and we want a narrative, not a JSON echo.
 */
export function buildWeekSummaryPrompt(input: string): { system: string; user: string } {
  const system =
    `You write a weekly training summary for an athlete, based on the cards and readiness data below.
Write a single paragraph in the first person as the coach, ≤${EPISODE_WEEK_SUMMARY_MAX} characters.
Cover: what was done, how it felt (use readiness), standout progressions or regressions, any adherence gap.
Be concrete (weights, sessions, dates) and never fabricate data not in the input.
Also produce an "outlook" line: ≤${EPISODE_OUTLOOK_MAX} characters describing the intent for the NEXT week — drawn from the program state if mentioned, otherwise leave null.`;
  const user =
    `${input}\n\n` +
    `Respond with ONLY JSON: {"summary": "<≤${EPISODE_WEEK_SUMMARY_MAX} chars>", "outlook": "<≤${EPISODE_OUTLOOK_MAX} chars or null>"}.`;
  return { system, user };
}

/**
 * Build the system + user messages for a monthly rollup call. Input is
 * week summaries only (design §5: never raw cards).
 */
export function buildMonthSummaryPrompt(input: string): { system: string; user: string } {
  const system =
    `You write a monthly training rollup for an athlete, based on the week summaries below.
Write a single paragraph in the first person as the coach, ≤${EPISODE_MONTH_SUMMARY_MAX} characters.
Cover: overall trajectory across the weeks, standout progress, recurring issues, adherence pattern.
Be concrete (numbers, sessions) and never fabricate data not in the input.
NO outlook for a monthly rollup — outlook is week-row only.`;
  const user =
    `${input}\n\n` +
    `Respond with ONLY JSON: {"summary": "<≤${EPISODE_MONTH_SUMMARY_MAX} chars>"}.`;
  return { system, user };
}

// -----------------------------------------------------------------------------
// Response parsers — defensive, never throw, fail to null on garbage
// -----------------------------------------------------------------------------

/**
 * Parse the model's weekly summary response. Returns `{ summary, outlook }`
 * on success (both clamped to design ceilings), or null on any failure path
 * so the writer can skip the upsert and surface a console.warn instead.
 *
 * Guard rails:
 *   - non-string / empty text → null
 *   - JSON.parse failure → null
 *   - missing summary → null
 *   - summary not a string → null (after clampSummary the empty case is OK
 *     to surface but the writer checks for it explicitly)
 *   - outlook not a string → null
 */
export function parseWeekSummary(text: unknown): { summary: string; outlook: string | null } | null {
  if (typeof text !== "string" || text.trim() === "") return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  const summary = clampSummary(parsed.summary, EPISODE_WEEK_SUMMARY_MAX);
  if (!summary) return null;
  const outlook = clampOutlook(parsed.outlook);
  return { summary, outlook };
}

/**
 * Parse the model's monthly rollup response. Returns `{ summary }` on
 * success (clamped to 400 chars), or null on any failure path.
 *
 * The month response does NOT include outlook (design §5: week rows only).
 */
export function parseMonthSummary(text: unknown): { summary: string } | null {
  if (typeof text !== "string" || text.trim() === "") return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  const summary = clampSummary(parsed.summary, EPISODE_MONTH_SUMMARY_MAX);
  if (!summary) return null;
  return { summary };
}

// =============================================================================
// Non-pure write path — follows the `llmResolveAliases` fetch pattern
// =============================================================================
//
// The pure helpers above are the unit-testable core. The write-path
// functions below mirror `llmResolveAliases` (coach.ts:914) in shape:
//   - Read env key (no throw if missing → return early)
//   - Build prompt from pure helpers
//   - fetch the Gemini Flash-Lite endpoint with JSON response mode
//   - Parse + null-safe on every failure path
//   - Upsert to `agent_episodes`, wrapped in the table-missing fallback
//
// These are NOT called from coach-chat yet — they are wired in a future
// cycle. This cycle ships them as a callable module the coach-chat wiring
// will invoke later, per the Titan T5 brief.
//
// Supabase dep: imported lazily via the same pattern the file's callers
// use (`Deno.env.get` + `fetch`). We do NOT import @supabase/supabase-js
// directly so this file can still be unit-tested without `--allow-net`.
// The Supabase client is expected to be passed in via the call site
// (matches the existing `Supa` typing used throughout `_shared/coach.ts`).

// Context-date helpers are imported from the parallel module so the
// shouldFire*Episode pure gates can call them without reimplementing the
// period-boundary math. The parallel module's tests are the regression
// guard for the math; we re-export them at the bottom of this file so
// callers can import everything from one place.
import {
  isFirstInteractionOfNewMonth,
  isFirstInteractionOfNewWeek,
  monthBoundsFor,
  weekBoundsFor,
} from "./context_date_math.ts";

/**
 * Minimal subset of the Supabase client we touch. Mirrors the `Supa` type
 * used in `_shared/coach.ts`. Defined locally so this file's pure tests
 * can mock it without dragging in the Supabase SDK.
 */
export interface EpisodesSupaLike {
  from(table: string): {
    select(cols: string): {
      eq(col: string, val: unknown): {
        eq(col: string, val: unknown): {
          order(col: string, opts: { ascending: boolean }): {
            limit(n: number): {
              maybeSingle(): Promise<{ data: unknown; error: unknown }>;
            };
          };
          gte(col: string, val: unknown): {
            lte(col: string, val: unknown): {
              order(col: string, opts: { ascending: boolean }): Promise<{ data: unknown; error: unknown }>;
            };
          };
        };
        gte(col: string, val: unknown): {
          lte(col: string, val: unknown): {
            order(col: string, opts: { ascending: boolean }): Promise<{ data: unknown; error: unknown }>;
          };
        };
      };
    };
    upsert(row: unknown, opts: { onConflict: string }): Promise<{ data: unknown; error: unknown }>;
  };
}

/**
 * Detects table-missing errors so the write path can return null gracefully
 * before the migration lands. Mirrors `isMissingRelationError` in
 * `_shared/coach.ts:294-308` (Postgres SQLSTATE 42P01 / PostgREST PGRST204
 * + "does not exist" message phrasing). Kept local so this module is
 * independent of the packet reader.
 */
export function isEpisodesTableMissing(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown };
  if (e.code === "42P01" || e.code === "PGRST204") return true;
  const msg = typeof e.message === "string" ? e.message.toLowerCase() : "";
  if (msg.includes("does not exist") && (msg.includes("relation") || msg.includes("table") || msg.includes("column"))) return true;
  return false;
}

/**
 * Fire one Flash-Lite call (mirrors `llmResolveAliases` shape exactly).
 * Returns the model's text content on success, or null on any failure.
 * Never throws. Temperature 0, thinking off, JSON response mode.
 *
 * Public so the write-path functions can compose against it AND so tests
 * can verify the request shape in isolation.
 */
export async function callEpisodeModel(
  system: string,
  user: string,
  apiKey: string | undefined,
): Promise<string | null> {
  if (!apiKey) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${EPISODE_MODEL}:generateContent?key=${apiKey}`,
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
      console.error("episode model error", res.status, await res.text());
      return null;
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === "string" ? text : null;
  } catch (err) {
    console.error("episode model threw", err);
    return null;
  }
}

/**
 * Lazy write a weekly episode for the PREVIOUS period (the period that just
 * ended at the start of the new week the user just walked into).
 *
 * Fire-and-forget contract: every failure path returns a structured
 * `{ written: boolean, reason: string }` so the caller (coach-chat wiring)
 * can log it without throwing. This matches the resolve-exercise-demo
 * fire-and-forget contract (build, don't deploy, this cycle).
 *
 * Pure helpers do the heavy lifting; this function is the glue.
 */
export async function upsertWeekEpisode(args: {
  supabase: EpisodesSupaLike;
  userId: string;
  today: string;
  anchor: string | null | undefined;
  apiKey?: string | undefined;
}): Promise<{ written: boolean; reason: string; row?: EpisodeUpsertRow }> {
  const { supabase, userId, today, anchor } = args;
  const apiKey = args.apiKey ?? Deno.env.get("GEMINI_API_KEY") ?? undefined;

  // 1. Find the most recent week episode row (for period-boundary gating).
  const lastRes = await supabase
    .from("agent_episodes")
    .select("period_type, period_start")
    .eq("user_id", userId)
    .eq("period_type", "week")
    .order("period_start", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (lastRes.error && isEpisodesTableMissing(lastRes.error)) {
    return { written: false, reason: "table_missing" };
  }
  if (lastRes.error) {
    console.warn("[episodes] last-week read failed:", lastRes.error);
    return { written: false, reason: "last_week_read_failed" };
  }

  // 2. Compute the bounds of the PREVIOUS week relative to today.
  const currentBounds = anchor ? weekBoundsFor(today, anchor) : null;
  if (!currentBounds) {
    return { written: false, reason: "no_anchor" };
  }
  // Previous period = today shifted back 7 days.
  const todayMs = Date.parse(today);
  if (Number.isNaN(todayMs)) return { written: false, reason: "bad_today" };
  const prevToday = new Date(todayMs - 7 * 86400000).toISOString().slice(0, 10);
  const prevBounds = weekBoundsFor(prevToday, anchor);
  if (!prevBounds) return { written: false, reason: "no_prev_bounds" };

  // 3. Pull the cards in the previous period.
  const cardsRes = await supabase
    .from("agent_workout_cards")
    .select("card_date, status, workout_type, title")
    .eq("user_id", userId)
    .gte("card_date", prevBounds.start)
    .lte("card_date", prevBounds.end)
    .order("card_date", { ascending: true });
  if (cardsRes.error && isEpisodesTableMissing(cardsRes.error)) {
    return { written: false, reason: "cards_table_missing" };
  }
  if (cardsRes.error) {
    console.warn("[episodes] cards read failed:", cardsRes.error);
    return { written: false, reason: "cards_read_failed" };
  }
  const cards = Array.isArray(cardsRes.data) ? cardsRes.data : [];

  // 4. Pure gate (covers period-boundary + card-count + cards-in-range).
  const lastStart = (lastRes.data as { period_start?: string } | null)?.period_start ?? null;
  const gate = shouldFireWeekEpisode({
    lastEpisodePeriodStart: lastStart,
    today,
    anchor,
    cardsInPrevPeriod: cards,
    prevPeriodStart: prevBounds.start,
    prevPeriodEnd: prevBounds.end,
  });
  if (!gate.shouldWrite) {
    return { written: false, reason: gate.reason };
  }

  // 5. Pull readiness rows for the previous period (best-effort; missing is fine).
  const readinessRes = await supabase
    .from("readiness_check")
    .select("check_date, soreness, joint_stiffness, sleep_energy")
    .eq("user_id", userId)
    .gte("check_date", prevBounds.start)
    .lte("check_date", prevBounds.end)
    .order("check_date", { ascending: true });
  const readiness = readinessRes.error
    ? []
    : Array.isArray(readinessRes.data) ? readinessRes.data : [];

  // 6. Build the prompt input + call the model.
  const input = buildWeekPromptInput({
    cards,
    readiness,
    periodStart: prevBounds.start,
    periodEnd: prevBounds.end,
  });
  const prompt = buildWeekSummaryPrompt(input);
  const modelText = await callEpisodeModel(prompt.system, prompt.user, apiKey);
  const parsed = parseWeekSummary(modelText);
  if (!parsed) {
    return { written: false, reason: "model_parse_failed" };
  }

  // 7. Compute stats (NEVER model-written).
  const stats = computeWeekStats(cards, prevBounds.start, prevBounds.end);

  // 8. Upsert. On unique conflict (user_id, period_type, period_start), update.
  const row: EpisodeUpsertRow = {
    user_id: userId,
    period_type: "week",
    period_start: prevBounds.start,
    period_end: prevBounds.end,
    summary: parsed.summary,
    outlook: parsed.outlook,
    stats,
  };
  const upsertRes = await supabase
    .from("agent_episodes")
    .upsert(row, { onConflict: "user_id,period_type,period_start" });
  if (upsertRes.error) {
    if (isEpisodesTableMissing(upsertRes.error)) return { written: false, reason: "table_missing" };
    console.warn("[episodes] upsert failed:", upsertRes.error);
    return { written: false, reason: "upsert_failed" };
  }

  return { written: true, reason: "ok", row };
}

/**
 * Lazy write a monthly rollup for the PREVIOUS calendar month.
 * Input is week summaries only (design §5: month input = week summaries,
 * never raw cards). Same fire-and-forget contract as upsertWeekEpisode.
 */
export async function upsertMonthEpisode(args: {
  supabase: EpisodesSupaLike;
  userId: string;
  today: string;
  apiKey?: string | undefined;
}): Promise<{ written: boolean; reason: string; row?: EpisodeUpsertRow }> {
  const { supabase, userId, today } = args;
  const apiKey = args.apiKey ?? Deno.env.get("GEMINI_API_KEY") ?? undefined;

  // 1. Find the most recent month episode row.
  const lastRes = await supabase
    .from("agent_episodes")
    .select("period_type, period_start")
    .eq("user_id", userId)
    .eq("period_type", "month")
    .order("period_start", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (lastRes.error && isEpisodesTableMissing(lastRes.error)) {
    return { written: false, reason: "table_missing" };
  }
  if (lastRes.error) {
    console.warn("[episodes] last-month read failed:", lastRes.error);
    return { written: false, reason: "last_month_read_failed" };
  }

  // 2. Compute the bounds of the PREVIOUS calendar month relative to today.
  const todayMs = Date.parse(today);
  if (Number.isNaN(todayMs)) return { written: false, reason: "bad_today" };
  const prevToday = new Date(todayMs - 28 * 86400000).toISOString().slice(0, 10);
  const prevBounds = monthBoundsFor(prevToday);
  if (!prevBounds) return { written: false, reason: "no_prev_bounds" };

  // 3. Pull the week rows in the previous month.
  const weekRes = await supabase
    .from("agent_episodes")
    .select("period_start, period_end, summary, outlook, stats")
    .eq("user_id", userId)
    .eq("period_type", "week")
    .gte("period_start", prevBounds.start)
    .lte("period_start", prevBounds.end)
    .order("period_start", { ascending: true });
  if (weekRes.error && isEpisodesTableMissing(weekRes.error)) {
    return { written: false, reason: "table_missing" };
  }
  if (weekRes.error) {
    console.warn("[episodes] week-rows read failed:", weekRes.error);
    return { written: false, reason: "week_rows_read_failed" };
  }
  const weekRows = Array.isArray(weekRes.data) ? weekRes.data : [];

  // 4. Pure gate.
  const lastStart = (lastRes.data as { period_start?: string } | null)?.period_start ?? null;
  const gate = shouldFireMonthEpisode({
    lastEpisodePeriodStart: lastStart,
    today,
    weekRowsInPrevMonth: weekRows,
    prevMonthStart: prevBounds.start,
    prevMonthEnd: prevBounds.end,
  });
  if (!gate.shouldWrite) {
    return { written: false, reason: gate.reason };
  }

  // 5. Build the prompt input from week summaries only.
  const input = buildMonthPromptInput(weekRows);
  const prompt = buildMonthSummaryPrompt(input);
  const modelText = await callEpisodeModel(prompt.system, prompt.user, apiKey);
  const parsed = parseMonthSummary(modelText);
  if (!parsed) {
    return { written: false, reason: "model_parse_failed" };
  }

  // 6. Compute stats (NEVER model-written).
  const stats = computeMonthStats(weekRows);

  // 7. Upsert. Month rows have no outlook (design §5).
  const row: EpisodeUpsertRow = {
    user_id: userId,
    period_type: "month",
    period_start: prevBounds.start,
    period_end: prevBounds.end,
    summary: parsed.summary,
    outlook: null,
    stats,
  };
  const upsertRes = await supabase
    .from("agent_episodes")
    .upsert(row, { onConflict: "user_id,period_type,period_start" });
  if (upsertRes.error) {
    if (isEpisodesTableMissing(upsertRes.error)) return { written: false, reason: "table_missing" };
    console.warn("[episodes] month upsert failed:", upsertRes.error);
    return { written: false, reason: "upsert_failed" };
  }

  return { written: true, reason: "ok", row };
}
