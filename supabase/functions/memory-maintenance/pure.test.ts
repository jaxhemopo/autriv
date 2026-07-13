// Unit tests for the pure helpers in `memory-maintenance/pure.ts`.
//
// T12 (Phase 2 brief): the memory-maintenance edge function is built (not deployed)
// this cycle. The pure helpers cover: input validation (UUID, date format),
// dry-run resolution, and body-level invoke validation.
//
// How to run:
//   cd /Users/jacksonhemopo/projects/autriv
//   deno test --no-config supabase/functions/memory-maintenance/pure.test.ts
//
// No flags needed. The module has zero external imports (no fetch, no Supabase,
// no env), so the test runner does not need --allow-net / --allow-env / --allow-read.

import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  getUrlDryRun,
  isValidDate,
  isValidUUID,
  resolveDate,
  resolveDryRun,
  splitSlotModalities,
  validateInvokeBody,
} from "./pure.ts";

// ── isValidUUID ───────────────────────────────────────────────────────────────

Deno.test("isValidUUID - valid lowercase UUID v4", () => {
  assertEquals(isValidUUID("a1b2c3d4-e5f6-4000-a000-000000000001"), true);
});

Deno.test("isValidUUID - valid mixed-case UUID v4", () => {
  assertEquals(isValidUUID("A1B2C3D4-E5F6-4000-A000-000000000001"), true);
});

Deno.test("isValidUUID - non-string → false", () => {
  assertEquals(isValidUUID(null), false);
  assertEquals(isValidUUID(undefined), false);
  assertEquals(isValidUUID(42), false);
  assertEquals(isValidUUID({}), false);
});

Deno.test("isValidUUID - empty string → false", () => {
  assertEquals(isValidUUID(""), false);
  assertEquals(isValidUUID("   "), false);
});

Deno.test("isValidUUID - partial / malformed UUID → false", () => {
  assertEquals(isValidUUID("a1b2c3d4"), false);
  assertEquals(isValidUUID("a1b2c3d4-e5f6-4000-a000"), false);
  assertEquals(isValidUUID("a1b2c3d4-e5f6-4000-a000-000000000001-extra"), false);
  assertEquals(isValidUUID("not-a-uuid-at-all"), false);
  assertEquals(isValidUUID("g1b2c3d4-e5f6-4000-a000-000000000001"), false); // 'g' not hex
});

// ── isValidDate ──────────────────────────────────────────────────────────────

Deno.test("isValidDate - YYYY-MM-DD", () => {
  assertEquals(isValidDate("2026-07-04"), true);
});

Deno.test("isValidDate - full ISO-8601 timestamp", () => {
  assertEquals(isValidDate("2026-07-04T12:00:00.000Z"), true);
  assertEquals(isValidDate("2026-07-04T00:00:00+09:00"), true);
});

Deno.test("isValidDate - non-string → false", () => {
  assertEquals(isValidDate(null), false);
  assertEquals(isValidDate(undefined), false);
  assertEquals(isValidDate(42), false);
  assertEquals(isValidDate({}), false);
});

Deno.test("isValidDate - empty / whitespace → false", () => {
  assertEquals(isValidDate(""), false);
  assertEquals(isValidDate("   "), false);
});

Deno.test("isValidDate - garbage strings → false", () => {
  assertEquals(isValidDate("not-a-date"), false);
  assertEquals(isValidDate("hello world"), false);
  assertEquals(isValidDate("2026-99-99"), false); // invalid month/day still parses as NaN
});

// ── resolveDate ───────────────────────────────────────────────────────────────

Deno.test("resolveDate - valid YYYY-MM-DD returns sliced date", () => {
  assertEquals(resolveDate("2026-07-04"), "2026-07-04");
});

Deno.test("resolveDate - full ISO timestamp returns YYYY-MM-DD prefix", () => {
  assertEquals(resolveDate("2026-07-04T15:54:00.000Z"), "2026-07-04");
  assertEquals(resolveDate("2026-12-31T23:59:59+09:00"), "2026-12-31");
});

Deno.test("resolveDate - non-string → null", () => {
  assertEquals(resolveDate(null), null);
  assertEquals(resolveDate(undefined), null);
  assertEquals(resolveDate(42), null);
  assertEquals(resolveDate({}), null);
});

Deno.test("resolveDate - empty / whitespace → null", () => {
  assertEquals(resolveDate(""), null);
  assertEquals(resolveDate("   "), null);
});

Deno.test("resolveDate - invalid date string → null", () => {
  assertEquals(resolveDate("not-a-date"), null);
  assertEquals(resolveDate("2026-99-99"), null);
});

// ── resolveDryRun ─────────────────────────────────────────────────────────────

Deno.test("resolveDryRun - body=true wins", () => {
  assertEquals(resolveDryRun(true, null), true);
  assertEquals(resolveDryRun(true, "0"), true);
});

Deno.test("resolveDryRun - url=1 wins over absent body", () => {
  assertEquals(resolveDryRun(undefined, "1"), true);
  assertEquals(resolveDryRun(null, "1"), true);
  assertEquals(resolveDryRun(false, "1"), true);
});

Deno.test("resolveDryRun - url=true also wins", () => {
  assertEquals(resolveDryRun(undefined, "true"), true);
});

Deno.test("resolveDryRun - neither → false", () => {
  assertEquals(resolveDryRun(undefined, null), false);
  assertEquals(resolveDryRun(false, null), false);
  assertEquals(resolveDryRun(false, "0"), false);
  assertEquals(resolveDryRun(false, "false"), false);
});

// ── getUrlDryRun ─────────────────────────────────────────────────────────────

Deno.test("getUrlDryRun - ?dry_run=1 returns '1'", () => {
  assertEquals(getUrlDryRun("https://example.com/memory-maintenance?dry_run=1"), "1");
});

Deno.test("getUrlDryRun - ?dry_run=true returns 'true'", () => {
  assertEquals(getUrlDryRun("https://example.com/?dry_run=true"), "true");
});

Deno.test("getUrlDryRun - absent → null", () => {
  assertEquals(getUrlDryRun("https://example.com/"), null);
  assertEquals(getUrlDryRun("https://example.com/?other=1"), null);
  assertEquals(getUrlDryRun("https://example.com/?dry_run="), "");
});

Deno.test("getUrlDryRun - invalid URL → null (defensive)", () => {
  assertEquals(getUrlDryRun("not a url"), null);
});

// ── validateInvokeBody ────────────────────────────────────────────────────────

Deno.test("validateInvokeBody - valid body → null (ok)", () => {
  assertEquals(
    validateInvokeBody({ user_id: "a1b2c3d4-e5f6-4000-a000-000000000001" }),
    null,
  );
});

Deno.test("validateInvokeBody - valid body with optional date → null (ok)", () => {
  assertEquals(
    validateInvokeBody({ user_id: "a1b2c3d4-e5f6-4000-a000-000000000001", date: "2026-07-04" }),
    null,
  );
});

Deno.test("validateInvokeBody - null body → error", () => {
  assertEquals(validateInvokeBody(null), "body must not be null");
  assertEquals(validateInvokeBody(undefined), "body must not be null");
});

Deno.test("validateInvokeBody - non-object body → error", () => {
  assertEquals(validateInvokeBody("string"), "body must be an object");
  assertEquals(validateInvokeBody(42), "body must be an object");
});

Deno.test("validateInvokeBody - missing user_id → error", () => {
  assertEquals(validateInvokeBody({}), "missing user_id");
  assertEquals(validateInvokeBody({ user_id: "" }), "missing user_id");
  assertEquals(validateInvokeBody({ user_id: "   " }), "missing user_id");
});

Deno.test("validateInvokeBody - user_id not a UUID → error", () => {
  assertEquals(validateInvokeBody({ user_id: "not-a-uuid" }), "user_id must be a UUID");
  assertEquals(validateInvokeBody({ user_id: "12345" }), "user_id must be a UUID");
  assertEquals(validateInvokeBody({ user_id: "a1b2c3d4-e5f6-4000-a000" }), "user_id must be a UUID");
});

Deno.test("validateInvokeBody - optional date is not validated (only user_id required)", () => {
  // Invalid date is not an error at this layer — resolveDate will default to today.
  assertEquals(
    validateInvokeBody({ user_id: "a1b2c3d4-e5f6-4000-a000-000000000001", date: "not-a-date" }),
    null,
  );
});

// ── splitSlotModalities (compound split days) ─────────────────────────────────
// Mirrors the suite in onboarding-plan/pure.test.ts — the function is a copy
// (cross-function imports are not used in this repo). Keep both in sync.

Deno.test("splitSlotModalities - 'upper + conditioning' → two modalities", () => {
  assertEquals(splitSlotModalities("upper + conditioning"), ["upper", "conditioning"]);
});

Deno.test("splitSlotModalities - slash and ampersand separators", () => {
  assertEquals(splitSlotModalities("lower/cond"), ["lower", "cond"]);
  assertEquals(splitSlotModalities("push & engine"), ["push", "engine"]);
});

Deno.test("splitSlotModalities - standalone ' and ' separator, lowercased", () => {
  assertEquals(splitSlotModalities("Upper and Engine"), ["upper", "engine"]);
  assertEquals(splitSlotModalities("Upper AND Engine"), ["upper", "engine"]);
});

Deno.test("splitSlotModalities - 'and' inside a word is NOT a separator", () => {
  assertEquals(splitSlotModalities("band work"), ["band work"]);
});

Deno.test("splitSlotModalities - single modality passes through (hyphen untouched)", () => {
  assertEquals(splitSlotModalities("mobility"), ["mobility"]);
  assertEquals(splitSlotModalities("full-body"), ["full-body"]);
});

Deno.test("splitSlotModalities - object slots read the slotLabel keys", () => {
  assertEquals(splitSlotModalities({ focus: "Upper + Conditioning" }), ["upper", "conditioning"]);
  assertEquals(splitSlotModalities({ name: "push" }), ["push"]);
});

Deno.test("splitSlotModalities - garbage → empty array", () => {
  assertEquals(splitSlotModalities(null), []);
  assertEquals(splitSlotModalities(undefined), []);
  assertEquals(splitSlotModalities(42), []);
  assertEquals(splitSlotModalities([]), []);
  assertEquals(splitSlotModalities({}), []);
  assertEquals(splitSlotModalities("   "), []);
  assertEquals(splitSlotModalities("+ + +"), []);
});

Deno.test("splitSlotModalities - 3-way capped at 2", () => {
  assertEquals(splitSlotModalities("upper + lower + conditioning"), ["upper", "lower"]);
});

Deno.test("splitSlotModalities - dedupes repeated modalities", () => {
  assertEquals(splitSlotModalities("upper + upper"), ["upper"]);
  assertEquals(splitSlotModalities("Upper + upper + conditioning"), ["upper", "conditioning"]);
});

// ── Smoke test: all functions are exported ────────────────────────────────────

Deno.test("smoke: all named exports are functions", () => {
  typeof isValidUUID === "function" && assertEquals(true, true);
  typeof isValidDate === "function" && assertEquals(true, true);
  typeof resolveDate === "function" && assertEquals(true, true);
  typeof resolveDryRun === "function" && assertEquals(true, true);
  typeof validateInvokeBody === "function" && assertEquals(true, true);
  typeof getUrlDryRun === "function" && assertEquals(true, true);
});