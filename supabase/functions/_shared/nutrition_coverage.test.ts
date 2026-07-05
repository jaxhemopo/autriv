// Tests for _shared/nutrition_coverage.ts.
// Run: deno test --no-config supabase/functions/_shared/nutrition_coverage.test.ts

import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  ACTIVE_MAX_GAP_DAYS,
  classifyNutritionCoverage,
  COVERAGE_WINDOW_DAYS,
} from "./nutrition_coverage.ts";

const TODAY = "2026-07-05";

Deno.test("never - empty / garbage-only / invalid inputs", () => {
  const never = {
    state: "never",
    days_logged_last_14: 0,
    last_logged_date: null,
    days_since_last_log: null,
  };
  assertEquals(classifyNutritionCoverage([], TODAY), never);
  assertEquals(classifyNutritionCoverage([null, undefined, 42, "", "garbage"], TODAY), never);
  assertEquals(classifyNutritionCoverage(["2026-07-05"], "not-a-date").state, "never");
  // deno-lint-ignore no-explicit-any
  assertEquals(classifyNutritionCoverage(null as any, TODAY).state, "never");
});

Deno.test("active - logged today", () => {
  const c = classifyNutritionCoverage(["2026-07-05"], TODAY);
  assertEquals(c.state, "active");
  assertEquals(c.days_since_last_log, 0);
  assertEquals(c.last_logged_date, "2026-07-05");
  assertEquals(c.days_logged_last_14, 1);
});

Deno.test("active - boundary: exactly ACTIVE_MAX_GAP_DAYS ago", () => {
  const c = classifyNutritionCoverage(["2026-07-02"], TODAY); // 3 days
  assertEquals(ACTIVE_MAX_GAP_DAYS, 3);
  assertEquals(c.state, "active");
  assertEquals(c.days_since_last_log, 3);
});

Deno.test("lapsed - boundary: gap of ACTIVE_MAX_GAP_DAYS+1", () => {
  const c = classifyNutritionCoverage(["2026-07-01"], TODAY); // 4 days
  assertEquals(c.state, "lapsed");
  assertEquals(c.days_since_last_log, 4);
  assertEquals(c.last_logged_date, "2026-07-01");
});

Deno.test("lapsed - old history far outside the window", () => {
  const c = classifyNutritionCoverage(["2026-05-01", "2026-05-02"], TODAY);
  assertEquals(c.state, "lapsed");
  assertEquals(c.days_logged_last_14, 0);
  assertEquals(c.days_since_last_log, 64); // May 2 → Jul 5: 29 (May) + 30 (Jun) + 5
});

Deno.test("window count - distinct days only, duplicates collapse", () => {
  const c = classifyNutritionCoverage(
    ["2026-07-05", "2026-07-05T09:30:00Z", "2026-07-04", "2026-07-04T22:00:00Z", "2026-07-03"],
    TODAY,
  );
  assertEquals(c.days_logged_last_14, 3);
});

Deno.test("window count - 14-day window is inclusive of today, excludes day 15", () => {
  assertEquals(COVERAGE_WINDOW_DAYS, 14);
  // window start = 2026-06-22 (today - 13)
  const inside = classifyNutritionCoverage(["2026-06-22", "2026-07-05"], TODAY);
  assertEquals(inside.days_logged_last_14, 2);
  const outside = classifyNutritionCoverage(["2026-06-21", "2026-07-05"], TODAY);
  assertEquals(outside.days_logged_last_14, 1);
});

Deno.test("complete calibration block - 14 straight days", () => {
  const dates: string[] = [];
  for (let i = 0; i < 14; i++) {
    dates.push(new Date(Date.parse("2026-06-22T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10));
  }
  const c = classifyNutritionCoverage(dates, TODAY);
  assertEquals(c.state, "active");
  assertEquals(c.days_logged_last_14, 14);
});

Deno.test("ISO timestamps parse same as date-only", () => {
  const c = classifyNutritionCoverage(["2026-07-04T18:22:31.000Z"], TODAY);
  assertEquals(c.state, "active");
  assertEquals(c.last_logged_date, "2026-07-04");
});

Deno.test("future dates clamp to today (clock skew)", () => {
  const c = classifyNutritionCoverage(["2026-07-08"], TODAY);
  assertEquals(c.state, "active");
  assertEquals(c.days_since_last_log, 0);
  assertEquals(c.last_logged_date, TODAY);
});

Deno.test("mixed garbage + valid entries - valid wins", () => {
  const c = classifyNutritionCoverage([null, "junk", "2026-07-05", 3.14], TODAY);
  assertEquals(c.state, "active");
  assertEquals(c.days_logged_last_14, 1);
});

Deno.test("month/year boundaries", () => {
  const c = classifyNutritionCoverage(["2025-12-31"], "2026-01-02");
  assertEquals(c.state, "active");
  assertEquals(c.days_since_last_log, 2);
});
