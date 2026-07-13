// Plan clock — pure derivation of the athlete's position in the macro plan.
//
// Design decision D1 (docs/plan-alive-system.md §1): the clock is DERIVED,
// never trusted. `current_week = f(week_anchor_date, today)` and
// `phase = f(current_week, phases[])`, computed at packet-assembly time.
// The stored agent_program_state columns remain for legacy readers, but the
// packet always shows derived truth and coach-chat lazily writes the derived
// values back when they differ (`clockDrift`). Phase transitions are therefore
// automatic by derivation — the coach observes week 5, it never decides it.
//
// ZERO imports. Safe to run with
// `deno test --no-config supabase/functions/_shared/plan_clock.test.ts`.

const DAY_MS = 86400000;

// ── Types ─────────────────────────────────────────────────────────────────────

export interface DerivedPhase {
  phase_index: number; // 1-based, re-indexed by position (stored indices are ignored)
  phase_name: string;
  block_intent: string | null;
}

interface NormalizedPhase {
  phase_name: string;
  block_intent: string | null;
  week_start: number | null;
  week_end: number | null;
  weeks: number | null;
}

// ── Date parsing ──────────────────────────────────────────────────────────────

/**
 * Millis for the calendar day of an ISO string ("YYYY-MM-DD" or a full
 * timestamp — the date part is what matters for week math). Anything that
 * isn't a parseable date ⇒ null, never NaN into the arithmetic.
 */
function parseDayMs(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const s = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(s);
  if (Number.isNaN(t)) return null;
  // Round-trip check: V8's legacy parser silently rolls impossible days over
  // ("2026-02-30" → Mar 2). A rolled date is garbage in, so reject it.
  const d = new Date(t);
  const [y, m, day] = s.split("-").map(Number);
  if (d.getUTCFullYear() !== y || d.getUTCMonth() + 1 !== m || d.getUTCDate() !== day) return null;
  return t;
}

/** Positive integer or null (tolerant reader for jsonb-sourced numbers). */
function posInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const i = Math.round(value);
  return i >= 1 ? i : null;
}

// ── deriveCurrentWeek ─────────────────────────────────────────────────────────

/**
 * The week the athlete is actually in: floor(daysSinceAnchor / 7) + 1,
 * clamped to 1..program_length_weeks (no upper clamp when the length is
 * unknown/garbage — the caller decides what an over-run plan means).
 *   - anchor in the future ⇒ week 1 (never 0 or negative)
 *   - invalid anchor/today ⇒ null (derivation impossible, show stored/nothing)
 */
export function deriveCurrentWeek(
  weekAnchorDate: string | null,
  today: string,
  programLengthWeeks: number | null,
): number | null {
  const anchor = parseDayMs(weekAnchorDate);
  const now = parseDayMs(today);
  if (anchor === null || now === null) return null;

  const days = Math.floor((now - anchor) / DAY_MS);
  let week = Math.floor(days / 7) + 1;
  if (week < 1) week = 1;

  const length = typeof programLengthWeeks === "number" && Number.isFinite(programLengthWeeks)
    ? Math.trunc(programLengthWeeks)
    : null;
  if (length !== null && length >= 1 && week > length) week = length; // hold at the final week

  return week;
}

// ── derivePhaseFor ────────────────────────────────────────────────────────────

/** Tolerant normalizer for the phases jsonb. Invalid entries are skipped. */
function normalizePhases(phases: unknown): NormalizedPhase[] {
  if (!Array.isArray(phases)) return [];
  const out: NormalizedPhase[] = [];
  for (const p of phases) {
    if (!p || typeof p !== "object" || Array.isArray(p)) continue;
    const pp = p as Record<string, unknown>;
    const name = typeof pp.phase_name === "string" ? pp.phase_name.trim() : "";
    if (!name) continue;
    const intent = typeof pp.block_intent === "string" && pp.block_intent.trim() !== ""
      ? pp.block_intent.trim()
      : null;
    out.push({
      phase_name: name,
      block_intent: intent,
      week_start: posInt(pp.week_start),
      week_end: posInt(pp.week_end),
      weeks: posInt(pp.weeks),
    });
  }
  return out;
}

function toDerived(phases: NormalizedPhase[], i: number): DerivedPhase {
  const p = phases[i];
  return { phase_index: i + 1, phase_name: p.phase_name, block_intent: p.block_intent };
}

/**
 * Which phase `currentWeek` falls in. Resolution order (most explicit wins):
 *   1. Range mode — every valid phase has week_start/week_end: pick the last
 *      phase whose week_start ≤ currentWeek (tolerates gaps + over-run);
 *      before the first range ⇒ first phase.
 *   2. Duration mode — every valid phase has `weeks`: cumulative boundaries;
 *      beyond the total ⇒ last phase.
 *   3. Equal division — divide programLengthWeeks evenly across the phases by
 *      order (this is why the optional 3rd arg exists); beyond ⇒ last phase.
 * No valid week, no valid phases, or (mode 3) no valid length ⇒ null — the
 * caller keeps whatever phase it already has rather than pretending.
 */
export function derivePhaseFor(
  currentWeek: number | null,
  phases: unknown,
  programLengthWeeks: number | null = null,
): DerivedPhase | null {
  if (typeof currentWeek !== "number" || !Number.isFinite(currentWeek)) return null;
  const week = Math.trunc(currentWeek);
  if (week < 1) return null;

  const list = normalizePhases(phases);
  if (list.length === 0) return null;

  // 1. Range mode
  if (list.every((p) => p.week_start !== null && p.week_end !== null)) {
    let idx = 0;
    for (let i = 0; i < list.length; i++) {
      if ((list[i].week_start as number) <= week) idx = i;
    }
    return toDerived(list, idx);
  }

  // 2. Duration mode
  if (list.every((p) => p.weeks !== null)) {
    let cumEnd = 0;
    for (let i = 0; i < list.length; i++) {
      cumEnd += list[i].weeks as number;
      if (week <= cumEnd) return toDerived(list, i);
    }
    return toDerived(list, list.length - 1); // past the end ⇒ last phase
  }

  // 3. Equal division
  const length = typeof programLengthWeeks === "number" && Number.isFinite(programLengthWeeks)
    ? Math.trunc(programLengthWeeks)
    : null;
  if (length === null || length < 1) return null;
  const per = length / list.length;
  const idx = Math.min(list.length - 1, Math.floor((week - 1) / per));
  return toDerived(list, idx);
}

// ── clockDrift ────────────────────────────────────────────────────────────────

/**
 * True when the stored snapshot disagrees with derived truth and a lazy
 * write-back is needed. Null derived values never trigger a write (there is
 * nothing truer to write); a mistyped stored value (e.g. "1") counts as drift
 * so the write-back normalizes it.
 */
export function clockDrift(
  storedWeek: unknown,
  storedPhaseIndex: unknown,
  derivedWeek: number | null,
  derivedPhaseIndex: number | null,
): boolean {
  const weekDrift = derivedWeek !== null && storedWeek !== derivedWeek;
  const phaseDrift = derivedPhaseIndex !== null && storedPhaseIndex !== derivedPhaseIndex;
  return weekDrift || phaseDrift;
}
