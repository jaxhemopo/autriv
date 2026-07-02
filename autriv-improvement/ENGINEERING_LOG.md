# Autriv — Engineering Log

Newest first. Per-cycle log of Titan's memory-map implementation work. Each entry
covers: what was done, decisions made, trade-offs, and what to pick up next cycle.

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
