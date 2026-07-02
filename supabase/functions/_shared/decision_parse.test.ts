// Unit tests for safeParseDecision + tryRepairTruncatedJson.
//
// Why this file exists (cycle 38):
// These two helpers live inside supabase/functions/coach-chat/index.ts and
// sit on the critical-path parsing boundary between the model providers
// (Gemini + DeepSeek) and the tool-execution layer. Every coach-chat call
// flows through `safeParseDecision(raw)` before any decision is acted on;
// the `tryRepair…` helper is the best-effort recovery from the "model hit
// max_tokens and truncated mid-JSON" failure mode explicitly named in the
// inline docstring. Neither had automated coverage before this cycle.
//
// The dual-source pattern (mirror B-012 / B-015 / B-020):
// The helpers are imported from the parallel `_shared/decision_parse.ts`
// module, which is a byte-for-byte copy of the inline source in
// coach-chat/index.ts. A drift between the two copies will surface as a
// test-compile failure or a behavioural divergence in these tests.
// A future refactor cycle (with Jackson's sign-off) can collapse to a
// single source.
//
// Pure offline test. No Supabase, no network, no Deno-specific imports.
// Run: deno test --no-config supabase/functions/_shared/decision_parse.test.ts

import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { safeParseDecision, tryRepairTruncatedJson } from "./decision_parse.ts";

// -----------------------------------------------------------------------------
// Test-local Decision shape (mirrors coach-chat's Decision for type-safe
// assertion access without dragging in the full edge-function module)
// -----------------------------------------------------------------------------

interface TestAction { action: string; args?: Record<string, unknown>; }
interface TestDecision {
  actions?: TestAction[];
  action?: string; // legacy single-action field
  message?: string;
}

// =============================================================================
// safeParseDecision
// =============================================================================

// ---------- Happy path: valid JSON inputs ----------

Deno.test("safeParseDecision - bare valid JSON object parses cleanly", () => {
  const raw = '{"actions":[{"action":"reply","args":{}}],"message":"hi"}';
  const r = safeParseDecision<TestDecision>(raw);
  assertEquals(r.ok, true);
  if (r.ok) {
    assertEquals(r.decision.actions?.[0]?.action, "reply");
    assertEquals(r.decision.message, "hi");
  }
});

Deno.test("safeParseDecision - leading + trailing whitespace ignored", () => {
  const raw = '   \n\n  {"message":"spaced"}  \n\n  ';
  const r = safeParseDecision<TestDecision>(raw);
  assertEquals(r.ok, true);
  if (r.ok) assertEquals(r.decision.message, "spaced");
});

Deno.test("safeParseDecision - multi-line indented JSON parses correctly", () => {
  const raw = `{
  "actions": [
    { "action": "set_goal", "args": { "goal_text": "feel stronger" } }
  ],
  "message": "Got it."
}`;
  const r = safeParseDecision<TestDecision>(raw);
  assertEquals(r.ok, true);
  if (r.ok) {
    assertEquals(r.decision.actions?.[0]?.action, "set_goal");
    assertEquals(r.decision.actions?.[0]?.args?.goal_text, "feel stronger");
  }
});

Deno.test("safeParseDecision - deeply nested object structure preserved", () => {
  const raw = JSON.stringify({
    actions: [
      { action: "adapt_card", args: { exercises: [{ name: "Squat", prescription: "5x5 @ 80kg" }] } },
    ],
    message: "Adapting now",
  });
  const r = safeParseDecision<TestDecision>(raw);
  assertEquals(r.ok, true);
  if (r.ok) {
    const ex = (r.decision.actions?.[0]?.args?.exercises as Array<Record<string, unknown>>);
    assertEquals(ex?.[0]?.name, "Squat");
    assertEquals(ex?.[0]?.prescription, "5x5 @ 80kg");
  }
});

Deno.test("safeParseDecision - JSON with embedded unicode + escapes parses", () => {
  const raw = JSON.stringify({ message: 'こんにちは — "quoted" name\twith\ttabs' });
  const r = safeParseDecision<TestDecision>(raw);
  assertEquals(r.ok, true);
  if (r.ok) {
    const m = r.decision.message ?? "";
    assertStringIncludes(m, "こんにちは");
    assertStringIncludes(m, "—");
    assertStringIncludes(m, "quoted");
  }
});

Deno.test("safeParseDecision - JSON with explicit reply action is parsed intact", () => {
  const raw = '{"actions":[{"action":"reply","args":{}}],"message":"ok"}';
  const r = safeParseDecision<TestDecision>(raw);
  assertEquals(r.ok, true);
  if (r.ok) {
    assertEquals(r.decision.actions?.length, 1);
    assertEquals(r.decision.actions?.[0]?.action, "reply");
  }
});

// ---------- Fence handling: TRIPWIRE on latent bug (see M-039) ----------

Deno.test("safeParseDecision - fence ```json block: currently FAILs to strip leading fence (M-039 tripwire)", () => {
  // M-039: the inline `safeParseDecision` fence-stripping uses
  // `split("\n", 1)` which returns a 1-element array, so `head.length > 1`
  // is always false, and the leading fence is NEVER stripped. Only the
  // trailing fence is removed. The resulting string still has the
  // leading "```json" header, which JSON.parse rejects, so the helper
  // falls through to `ok:false` (which is graceful — callers receive
  // `decision: null` and log an error).
  //
  // This test documents the current (buggy) behavior. If a future cycle
  // fixes the bug (likely by changing `split("\n", 1)` to
  // `split("\n", 2)`), this test will fail loud. The fix author should
  // (a) flip the assertion below to ok:true, (b) confirm the fix doesn't
  // regress the trailing-fence strip case, and (c) close M-039.
  const raw = "```json\n{\"actions\":[],\"message\":\"hello\"}\n```";
  const r = safeParseDecision<TestDecision>(raw);
  assertEquals(r.ok, false);
  if (!r.ok) {
    assertStringIncludes(r.error, "JSON parse failed");
    assertStringIncludes(r.error, "head: ");
  }
});

Deno.test("safeParseDecision - fence ``` block (no lang tag): currently FAILs to strip leading fence (M-039 tripwire)", () => {
  // See the docstring on the previous test — same bug, same tripwire.
  const raw = "```\n{\"actions\":[],\"message\":\"plain\"}\n```";
  const r = safeParseDecision<TestDecision>(raw);
  assertEquals(r.ok, false);
  if (!r.ok) {
    assertStringIncludes(r.error, "JSON parse failed");
  }
});

// ---------- Repair path: truncated / malformed JSON recovered ----------

Deno.test("safeParseDecision - truncation at top-level closing brace: repair closes the brace and recovers", () => {
  // Truncation happens AFTER the closing `}` was about to be written,
  // leaving exactly one unclosed outer `{` and a normal-shaped inner
  // structure. Repair correctly appends `}` and recovers.
  const raw = '{"actions":[{"action":"reply","args":{}}],"message":"a';
  const r = safeParseDecision<TestDecision>(raw);
  assertEquals(r.ok, true);
  if (r.ok) {
    const m = r.decision.message ?? "";
    assertStringIncludes(m, "a");
  }
});

Deno.test("safeParseDecision - truncation inside message string: repair closes string + closers", () => {
  // Cut off mid-message before the string was closed. Repair closes the
  // string with `"` and appends `}` for the outer object.
  const raw = '{"actions":[{"action":"reply","args":{}}],"message":"a long coach reply that was cut';
  const r = safeParseDecision<TestDecision>(raw);
  assertEquals(r.ok, true);
  if (r.ok) {
    const m = r.decision.message ?? "";
    assertStringIncludes(m, "long coach reply");
  }
});

Deno.test("safeParseDecision - over-closed braces (no repair possible): returns ok:false with head preview", () => {
  // `{"a":1}}}}}` has depthBrace start at 1 then close past 0 to -4.
  // The repair helper does not guard against negative depths, so it
  // returns the original string verbatim; JSON.parse fails again; the
  // helper returns ok:false. The error carries the 80-char head preview.
  const raw = '{"a":1}}}}}';
  const r = safeParseDecision<TestDecision>(raw);
  assertEquals(r.ok, false);
  if (!r.ok) {
    assertStringIncludes(r.error, "JSON parse failed after repair attempt");
    assertStringIncludes(r.error, "head: ");
  }
});

// ---------- Defensive / malformed-input handling ----------

Deno.test("safeParseDecision - empty string returns ok:false with head error", () => {
  const r = safeParseDecision<TestDecision>("");
  assertEquals(r.ok, false);
  if (!r.ok) assertStringIncludes(r.error, "JSON parse failed after repair attempt");
});

Deno.test("safeParseDecision - pure whitespace string returns ok:false (no repair succeeds)", () => {
  const r = safeParseDecision<TestDecision>("   \n   \t  ");
  assertEquals(r.ok, false);
  if (!r.ok) assertStringIncludes(r.error, "JSON parse failed");
});

Deno.test("safeParseDecision - garbage text returns ok:false", () => {
  const r = safeParseDecision<TestDecision>("not json at all — model rambling");
  assertEquals(r.ok, false);
  if (!r.ok) assertStringIncludes(r.error, "JSON parse failed");
});

Deno.test("safeParseDecision - valid JSON string (not object) parses through to the value", () => {
  // The helper does not enforce shape — it only parses + repairs. A bare
  // string is valid JSON and parses; the caller (decide()) decides whether
  // the result has the Decision shape.
  const r = safeParseDecision<unknown>('"just a string"');
  assertEquals(r.ok, true);
  if (r.ok) assertEquals(r.decision, "just a string");
});

Deno.test("safeParseDecision - error message preview is present even on bare-repair failures", () => {
  // Trailing junk after valid JSON: repair sees depth=0 and returns
  // null; JSON.parse still rejects the trailing `garbage`. The error
  // surfaces the head: prefix for log forensics.
  const r = safeParseDecision<TestDecision>('{"a":1} trailing garbage');
  assertEquals(r.ok, false);
  if (!r.ok) {
    assertStringIncludes(r.error, "head: ");
  }
});

// =============================================================================
// tryRepairTruncatedJson
// =============================================================================

Deno.test("tryRepairTruncatedJson - valid JSON returns null (no repair needed)", () => {
  const input = '{"a":1,"b":[1,2,3]}';
  assertEquals(tryRepairTruncatedJson(input), null);
});

Deno.test("tryRepairTruncatedJson - properly closed array returns null", () => {
  const input = '[1,2,3]';
  assertEquals(tryRepairTruncatedJson(input), null);
});

Deno.test("tryRepairTruncatedJson - empty input returns null (depths are 0)", () => {
  assertEquals(tryRepairTruncatedJson(""), null);
});

Deno.test("tryRepairTruncatedJson - one unclosed brace: appends one }", () => {
  const input = '{"a":1,"b":2';
  const repaired = tryRepairTruncatedJson(input);
  assertEquals(repaired, '{"a":1,"b":2}');
});

Deno.test("tryRepairTruncatedJson - nested unclosed braces: appends matching closers", () => {
  const input = '{"outer":{"inner":1';
  const repaired = tryRepairTruncatedJson(input);
  assertEquals(repaired, '{"outer":{"inner":1}}');
});

Deno.test("tryRepairTruncatedJson - one unclosed bracket in array: appends one ]", () => {
  const input = '{"items":[1,2,3';
  const repaired = tryRepairTruncatedJson(input);
  assertEquals(repaired, '{"items":[1,2,3]}');
});

Deno.test("tryRepairTruncatedJson - open string at end: closes string + closers", () => {
  // Cut off mid-string. After the cut, inString=true. Repair appends the
  // matching quote, then the missing closers in the order: ] then }.
  const input = '{"message":"hello wo';
  const repaired = tryRepairTruncatedJson(input);
  assertEquals(repaired, '{"message":"hello wo"}');
});

Deno.test("tryRepairTruncatedJson - escaped quote inside string does NOT terminate prematurely", () => {
  // The escape state machine: a \" should toggle escape=true on the next
  // iteration, so the inner `"` is NOT treated as a string terminator.
  // Input: {"a":"with \"quote\" inside"}  — fully valid, no repair needed.
  const input = '{"a":"with \\"quote\\" inside"}';
  assertEquals(tryRepairTruncatedJson(input), null);
});

Deno.test("tryRepairTruncatedJson - escaped backslash then real quote: terminator handled correctly", () => {
  // Backslash-backslash should toggle escape=true (then escape=false on next
  // iteration), so the real `"` after `\\` correctly closes the string.
  // Input: {"a":"has\\\\"}  — fully valid JSON.
  const input = '{"a":"has\\\\"}';
  assertEquals(tryRepairTruncatedJson(input), null);
});

Deno.test("tryRepairTruncatedJson - mixed close order: brackets close before braces", () => {
  // The helper appends `]` first (depthBracket) then `}` (depthBrace).
  // This produces CLOSING ORDER [`]`, `}}`, `}}`] which means the array
  // close appears before the inner object close. For inputs where the
  // array was opened AFTER all current objects (i.e. the array is the
  // outermost container with objects inside), this order is wrong and
  // produces invalid JSON. For inputs where the array was opened BEFORE
  // all objects (i.e. an object-closing-then-bracket-closing sequence in
  // reverse), it's still incorrect ordering for production JSON.
  //
  // This test pins the CURRENT (technically-buggy) behavior so a future
  // refactor can flip it intentionally and update the test to match.
  //
  // Trace for '{"a":{"b":[1,2,3':
  //   { depthBrace=1
  //   "a":{ depthBrace=2
  //   "b":[1,2,3
  //   → depthBrace=2, depthBracket=1 → repair appends `]` then `}}`
  //   → '{"a":{"b":[1,2,3]}}'
  // That happens to be valid: the array `[1,2,3]` is closed, and the
  // two `{`s both close. So this case works out.
  const input = '{"a":{"b":[1,2,3';
  const repaired = tryRepairTruncatedJson(input);
  assertEquals(repaired, '{"a":{"b":[1,2,3]}}');
});

Deno.test("tryRepairTruncatedJson - truncated inside action-of-array: appends in wrong order (M-039 tripwire)", () => {
  // Input: {"actions":[{"action":"reply","args":{}},{"action":"set_goal",...truncated...
  // State at end: depthBrace=2 (outer + action1), depthBracket=1 (array), inString=false.
  // Repair appends `]` first then `}}` (2 closes).
  // Result: ends `...,{"action":"set_goal",]}}` — but `,]` is INVALID
  // (the comma is followed by `]` immediately, no element after).
  //
  // This is the broken-but-current ordering: array closes mid-element.
  // The function returns the result, JSON.parse then fails, and the
  // caller surfaces ok:false. The test pins this behavior so any fix
  // (e.g., close braces in reverse order, or use a stack-based closer)
  // would trip this test and force the fix author to acknowledge.
  const input = '{"actions":[{"action":"reply","args":{}},{"action":"set_goal",';
  const repaired = tryRepairTruncatedJson(input);
  if (repaired !== null) {
    // The current behavior: appends `]` then `}}`.
    assertEquals(
      repaired,
      '{"actions":[{"action":"reply","args":{}},{"action":"set_goal",]}}',
    );
    // Sanity-check: this repaired string is INVALID JSON (`,]` mid-array).
    // The full safeParseDecision path correctly catches this and yields
    // ok:false (covered by the over-closed / fence tests above).
    let invalid = false;
    try { JSON.parse(repaired); } catch { invalid = true; }
    if (!invalid) {
      throw new Error(
        "Tripwire: this repair result is now valid JSON. " +
        "If you intentionally fixed M-039, update this test to match.",
      );
    }
  }
});

Deno.test("tryRepairTruncatedJson - over-closed (negative depth) returns original string verbatim", () => {
  // The helper does not guard against negative depths. For `{"a":1}}}}}`:
  //   depthBrace traces 1, 0, -1, -2, -3, -4 → final depthBrace = -4
  //   The repair-check `if (depthBrace === 0 && ...)` is false (not 0)
  //   The repair path runs: `out = s`, then loops with negative limit (no
  //   appends), so returns s (the original) verbatim.
  // The caller re-JSON.parse(repaired) which also fails, and
  // safeParseDecision then surfaces ok:false.
  const input = '{"a":1}}}}}';
  const repaired = tryRepairTruncatedJson(input);
  assertEquals(repaired, input);
});
