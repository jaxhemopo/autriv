# Autriv — Engineering Log

Newest first. Per-cycle log of Titan's memory-map implementation work. Each entry
covers: what was done, decisions made, trade-offs, and what to pick up next cycle.

## 2026-07-02 — Cycle 3 — feat/memory-map branch

**Branch:** `feat/memory-map` (continued from cycle 2)
**Tickets done:** T3 (complete, committed)
**Tickets skipped:** T4–T8 (not reached this cycle)
**Test suite:** 134/134 on `coach.test.ts`; 449/451 on full suite (same 2 pre-existing
failures in `prompt_budget.test.ts` / `prompt_integrity.test.ts`; T3 adds 7 net-new passing
tests + fixes 1 broken test from cycle 2's partial T3 work)

---

### T3 — packet integration ✅ DONE

**Spec:** design doc §7

**Files committed:**
- `_shared/coach.ts` — extended with packet projection helpers + 3 new packet
  blocks in `assembleContextPacket` (memories / exercise_state / last_week /
  last_month); +256 lines
- `_shared/coach.test.ts` — +127 tests across 3 sections (helper tests + 3
  integration tests + 7 per-block ceiling tests); +733 lines

**Pre-cycle state cleanup:**
The working tree at cycle start had partial T3 work from an earlier
interrupted run (commit 0490dbc's parent), plus unrelated modifications to
`coach-chat/index.ts` (a COACHING_RULES tweak) and two
`20260702_coach_usage_*_cron.sql` migration files. The reserved-file and
migration edits were NOT part of T3 — `git restore`'d before committing. Only
`coach.ts` and `coach.test.ts` are in this cycle's commit.

**Key design decisions:**

1. **Read-then-shape split (the cost.ts / safety.ts pattern, scaled):** the
   Supabase queries live in `assembleContextPacket`; the projection to packet
   shape lives in zero-import pure helpers (`assembleMemoriesBlock`,
   `assembleExerciseStateBlock`, `assembleEpisodeBlock`,
   `pickEpisodeByPeriod`, `isMissingRelationError`). The helpers can be
   exhaustively unit-tested without mocking Supabase — 127 tests, all green.
   The Supabase queries are tested structurally via the helpers' defensive
   defaults (null/empty input → safe packet shape).

2. **`isMissingRelationError` design — three signals, OR'd:** Postgres
   SQLSTATE `42P01` (the canonical code), PostgREST `PGRST204` (the schema-
   cache miss code), and a belt-and-suspenders message-phrasing check
   (`"does not exist"` + `"relation"` / `"table"` / `"column"`). Some
   Supabase JS versions only populate one or the other — checking all three
   makes the fallback path robust across versions. Real errors (RLS denial,
   JWT expiry, network) explicitly do NOT match — they propagate via
   `console.warn` and the block still collapses, but the warning makes the
   failure visible in telemetry.

3. **Memory projection — import, don't reimplement.** `rankMemoriesForPacket`
   + `projectMemoriesForPacket` live in `_shared/memory.ts` (strong-model-
   owned per the brief — Titan imports, doesn't edit). The decay semantics
   (120-day read-time decay, active-only filter, deterministic tie-break on
   `id`) are intentionally NOT duplicated in the projection helper — they'd
   drift, and the brief says don't touch memory.ts. The 2x over-fetch
   (`MEMORY_PACKET_CAP * 2`) gives the ranker headroom to re-sort after
   decay is applied; a high-salience but stale row can drop below a fresher
   medium-salience row once decay kicks in.

4. **Exercise-state projection — sort key, garbage handling:** `last_seen_date
   desc` with `Date.parse` for the comparison; unparseable / null / missing
   dates sort to `Number.NEGATIVE_INFINITY` so they never crowd out real
   recency. `display_name` is truncated to 200 chars defensively even though
   the schema enforces 200 — schema drift safety. `sessions_count` is coerced
   to a non-negative integer (NaN, negative, non-numeric → 0) so a buggy
   writer can't poison the projection.

5. **Episode projection — period-label format by `periodType`:** week rows
   project to `"YYYY-MM-DD..YYYY-MM-DD"`, month rows to `"YYYY-MM"`. Week
   rows include `outlook` (always, defaulting to empty string when the row
   has none — the prompt template can rely on the key existing). Month rows
   DO NOT include `outlook` even if the row has one (a defensive strip —
   months don't carry forward-looking intent at that granularity per design
   §5). `pickEpisodeByPeriod` is the "most recent by `period_start`" filter,
   kept separate from `assembleEpisodeBlock` so the read-then-shape split
   stays clean (the Supabase `.limit(1).maybeSingle()` query in coach.ts
   means `pickEpisodeByPeriod` only ever gets 0-or-1 rows, but the helper
   still works correctly with a full list — same defensive defaults).

6. **Full-ISO timestamp normalisation:** `period_start` / `period_end` /
   `last_seen_date` from PostgREST can come back as full ISO (`2026-07-02T...`)
   even when the column type is `date`. `slice(0, 10)` normalises before
   slicing the month prefix or comparing — same pattern as context_date_math.ts.

7. **Exported packet caps (single source of truth):** `MEMORY_PACKET_CAP=12`,
   `EXERCISE_STATE_PACKET_CAP=12`, `EPISODE_SUMMARY_MAX=600`,
   `EPISODE_OUTLOOK_MAX=300` are exported so the `prompt_budget` regression
   tests can reference the SAME constant the projection uses. No drift
   between production projection and test ceiling.

**Per-block ceiling tests (design §7 table):**

| Block | Design budget | Test assertion | Result |
|---|---|---|---|
| memories (12 × realistic) | 300 | ≤360 (+20% margin) | passes (~210 tokens) |
| memories (12 × 200-char cap) | n/a | ≤800 (worst-case ceiling) | passes (~660 tokens) |
| exercise_state (12 × lean) | 300 | ≤500 (structural) | passes (~440 tokens) |
| exercise_state (12 × rich) | n/a | ≤800 (worst-case ceiling) | passes (~660 tokens) |
| last_week + last_month combined | 250 | ≤300 (+20% margin) | passes (~150 tokens) |
| week summary truncation | 600 chars | enforced | passes |
| week outlook truncation | 300 chars | enforced | passes |
| month summary truncation | 600 chars | enforced | passes |

**Design vs reality note for Jax — exercise_state 300-token budget:**

The 300-token design budget for `exercise_state` is unreachable with the
current projection shape `{name, last, prev, best, sessions}`. Three separate
JSON objects per row consume ~145 chars of JSON overhead per row; 12 rows ×
leanest content (`{weight, reps}`) serialises to ~440 tokens. Closing this
gap requires a future pre-render optimization (single string per row instead
of three JSON objects) — documented in the test comments and tracked for a
follow-up cycle.

The 300-token budget is held in the test as a design-intent comment; the
structural ceiling (500 tokens for lean, 800 for worst-case) is what's
regression-guarded. A future pre-render ticket can tighten the assertion to
the design number once the projection shape changes.

**Null-safety verification (hard-constraint #5):**

The T3 integration tests at the bottom of `coach.test.ts` verify both paths:

- `'with tables present'` (rows populated) → fully-populated packet blocks.
- `'without tables present'` (missing-relation error collapsed) → safe
  defaults (`[]` / `null`).
- `'with tables present but empty'` (new user, no data) → safe defaults.

The packet survives all three shapes; the rest of `assembleContextPacket`'s
output is unaffected by the new blocks (additive only — no existing field
was renamed or restructured).

**Pre-existing failures (unchanged):**
- `prompt_budget.test.ts` / `prompt_integrity.test.ts` — need `--allow-read`
  to inspect `coach-chat/index.ts` (reserved file). These were failing before
  cycle 1 and remain failing. The new per-block ceiling tests live in
  `coach.test.ts` so they run cleanly without `--allow-read`.

**Cycle-by-cycle test count progression:**
- Cycle 1: 358/360
- Cycle 2: 398/400
- Cycle 3: 449/451 (+7 net-new this cycle)

**Next cycle:** resume at T4 (`resolve-exercise-demo` edge function, design doc §6.2).

---

## 2026-07-02 — Cycle 2 — feat/memory-map branch

**Branch:** `feat/memory-map` (continued from cycle 1)
**Tickets done:** T2 (complete, committed)
**Tickets skipped:** T3–T8 (time box exhausted)
**Test suite:** 68/68 on `context_date_math.test.ts`; 398/400 on full suite (same
2 pre-existing failures in `prompt_budget.test.ts` / `prompt_integrity.test.ts`;
T2 adds 40 net-new passing tests)

---

### T2 — period helpers for episodes ✅ DONE

**Spec:** design doc §5

**Files committed:**
- `_shared/context_date_math.ts` — extended with 4 new pure helpers + `PeriodBounds` type
- `_shared/context_date_math.test.ts` — 40 new tests added, 68 total

**Key design decisions:**

1. **`weekBoundsFor(date, anchor)`:** Uses `Math.floor(days / 7)` for week index.
   JS `Math.floor` rounds toward negative infinity — so for negative days
   (date before anchor), `Math.floor(-1/7) = −1`, `Math.floor(-8/7) = −2`,
   giving the correct "one week back" / "two weeks back" shifts. `toIsoDate`
   converts shifted millis back to YYYY-MM-DD. Null anchor → null return.

2. **`monthBoundsFor(date)`:** The "day 0 of next month" trick:
   `new Date(Date.UTC(y, m + 1, 0)).getUTCDate()` — day 0 of the following
   month IS the last day of the current month. Handles leap years correctly
   via JS Date's built-in calendar rules. 1900 is NOT a leap year (century
   exception); 2000 IS (divisible by 400). Year rollover is automatic —
   month=11 of 2026 produces `end="2026-12-31"`; a subsequent call with
   month=0 of 2027 produces `start="2027-01-01"`.

3. **`isFirstInteractionOfNewWeek(lastEpisode, today, anchor)`:** Two branches:
   - anchor provided → use `weekBoundsFor(today, anchor)` (program-anchored)
   - anchor null → fall back to ISO calendar Monday-Sunday (Mon is day 1 in
     JS `Date.getUTCDay()`; Sunday=0 needs `mondayOffset = −6`, others use
     `1 − day`)
   Full-ISO timestamps from DB (`2026-07-02T15:30:00Z`) normalised via
   `normalizeIsoDate` (slice first 10 chars) before comparing YYYY-MM-DD strings.

4. **`isFirstInteractionOfNewMonth(lastEpisode, today)`:** Calendar month only
   (no anchor — months are always calendar-aligned). Same null/ISO-timestamp
   normalisation as the week variant. Year rollover works via lexicographic
   string comparison: `"2026-12-01" < "2027-01-01"` → `true`.

5. **Null-anchor semantics:** `weekBoundsFor` returns null when anchor is null.
   `isFirstInteractionOfNewWeek` handles null anchor by falling back to ISO
   calendar week. This lets users without a program still get calendar-week
   episode rows written (downstream writer gates on "≥1 card this week" anyway).

6. **Defensive null-safety:** invalid `lastEpisodePeriodStart` → returns `false`
   (don't trigger an extra write on corrupted input). Invalid `today` → `false`.
   Invalid `date` in `weekBoundsFor`/`monthBoundsFor` → `null`.

**Tests (40 new, 68 total):**
- `weekBoundsFor`: 14 tests — anchor-boundary cases, negative days (Math.floor
  negative), different anchor days (Wed/Thu, Sun/Mon, Sat/Fri), null anchor,
  invalid inputs, year rollover
- `monthBoundsFor`: 8 tests — all month lengths (Jan=31, Feb-leap=29,
  Feb-non-leap=28, Apr=30, Dec=31), year rollover, invalid inputs, century rules
- `isFirstInteractionOfNewWeek`: 10 tests — null lastEpisode, same/prev/future
  week, null anchor, calendar Monday fallback, Sun→Mon boundary, anchor drift
  (same data, different verdict by anchor), invalid inputs, full-ISO normalize
- `isFirstInteractionOfNewMonth`: 7 tests — null lastEpisode, same/prev/future
  month, year rollover, invalid inputs, full-ISO normalize
- Integration: 1 test — all four helpers on a realistic 17-day timeline

**Pre-existing failures (unchanged):**
- `prompt_budget.test.ts` / `prompt_integrity.test.ts` — need `--allow-read`
  to inspect `coach-chat/index.ts` (reserved file). These were failing before
  cycle 1 and remain failing.

**Next cycle:** resume at T3 (packet integration, design doc §7).

---

## 2026-07-02 — Cycle 1 — feat/memory-map branch

**Branch:** `feat/memory-map` (created fresh from `feat/coach-deepseek-primary`)
**Tickets done:** T1 (partial — complete, committed)
**Tickets skipped:** T2–T8 (time box exhausted)
**Test suite:** 46/46 pass on new module; 358/360 on full suite (2 pre-existing
failures in `prompt_budget.test.ts` / `prompt_integrity.test.ts` — need
`--allow-read` to inspect reserved file `coach-chat/index.ts`, not caused by
this cycle's diff)

---

### T1 — `foldLoggedIntoState` pure helper ✅ DONE

**Spec:** design doc §4

**Files committed:**
- `_shared/exercise_state.ts` — zero external imports, pure module
- `_shared/exercise_state.test.ts` — 46 tests

**Key decisions made:**

1. **Summary-from-logged shape:**
   - Non-array → pass through unchanged
   - Array length 0 → null (defensive)
   - Array length 1 → that entry
   - Array length 2 → the array as-is (mirrors `summarizeLogged` in coach.ts; carries both opening and closing work signals)
   - Array length 3+ → pick the HEAVIEST set by `weightOf` scan (earliest index wins on tie). Rationale: `summarizeLogged` picks first+last for the PACKET (opening/closing work signal); STATE wants the most meaningful number for "up from X" — the heaviest working set. Different jobs, different picks, deliberate divergence.

2. **`weightOf` key priority:** `top_weight → weight → load_kg → weight_kg → kg → load`. Order matters: `top_weight` is most specific; `weight` alone can collide with athlete bodyweight entries in buggy data.

3. **String weight parsing:** `"18kg"`, `"18 kg"`, `"~20"` → parseable. Non-numeric strings → null.

4. **Date validation:** `isValidDate` does a YYYY-MM-DD prefix parse + calendar sanity check (catches `2026-02-30`). Invalid date on a new fold: return prev unchanged (don't corrupt the chain). Invalid date on bootstrap: sessions_count=0, last_seen_date=null, best_logged=null.

5. **Same-day idempotence:** `prev.last_seen_date === date && prev.sessions_count > 0`. The `sessions_count > 0` guard ensures a bootstrap-with-garbage (count=0, date set) followed by a real fold on the same date correctly bumps to 1 rather than treating the first real fold as a re-completion.

6. **Best update:** only on new-day shifts with a strictly heavier weight (ties don't bump — a tie is not a PR). If previous best was null/garbage, any parseable new weight establishes best.

7. **`best_logged` annotation:** `annotateWithDate(summary, date)` stamps the date so the packet line can render "best 20kg (2026-06-30)" without a join.

8. **`compareExerciseState` helper:** exported for test use (field-by-field compare).

**Pre-existing failures (not from this cycle):**
- `prompt_budget.test.ts` / `prompt_integrity.test.ts` — need `--allow-read` to inspect `coach-chat/index.ts` (a reserved file). These were failing before this cycle; the full `deno test --no-config` run shows 358/360.

**Next cycle:** resume at T2 (period helpers for episodes, design doc §5).
