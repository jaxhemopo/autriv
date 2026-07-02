# Autriv — Engineering Log

Newest first. Per-cycle log of Titan's memory-map implementation work. Each entry
covers: what was done, decisions made, trade-offs, and what to pick up next cycle.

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
