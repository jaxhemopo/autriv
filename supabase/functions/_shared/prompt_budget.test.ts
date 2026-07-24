// Unit tests for the token budget of the coach-chat system prompt.
//
// Why this file exists (B-020):
// The coach-chat system prompt is ~59k chars (~12-15k tokens depending on
// estimator). Future consolidation passes (B-008 / token-efficiency work) will
// target savings of 500-1000 tokens/turn. This test provides the measurement
// infrastructure and regression guard: every future prompt edit that
// inadvertently bloats the prompt is caught before it ships.
//
// How token estimation works here:
//   - GPT-BPE tokenizers average ~4 chars/token for English prose.
//   - Word-based (words × 1.3) is slightly more accurate for structured text.
//   - We use CHARS/4 as the PRIMARY estimator because:
//       (a) it is deterministic — no word-splitting edge cases
//       (b) it is conservative — slightly over-counts, so the budget is safe
//       (c) it matches the published GPT-4o rule-of-thumb used in cost estimates
//   - We also surface word-based as a secondary reference metric.
//
// Budget rationale:
//   - chars/4 baseline: 14,933 tokens (combined buildSystemPrompt + COACHING_RULES)
//   - chars/4 budget:   16,500 tokens (10% headroom — allows legitimate growth
//                       but catches 2k+ char additions before they ship)
//   - The actual context window (64k for DeepSeek V3) is never at risk.
//   - The budget exists to: (1) prevent silent bloat, (2) give future
//     consolidation a measurable target, (3) make cost impact visible.
//
// Pure offline test. No Supabase, no network.
// Run: deno test --no-config --allow-read=supabase/functions supabase/functions/_shared/prompt_budget.test.ts

import { assert, assertEquals, assertLess } from "https://deno.land/std@0.224.0/assert/mod.ts";

// -----------------------------------------------------------------------------
// Token estimation
// -----------------------------------------------------------------------------

/**
 * Approximate token count using the chars/4 heuristic (GPT-BPE rule-of-thumb).
 * Deterministic: same string → same estimate every time.
 * Conservative: slightly over-counts multi-byte chars and structured markup,
 * so a budget based on this estimator has headroom built in.
 */
function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Secondary token estimator: words × 1.3 (empirically accurate for structured
 * English prose, slightly lower than chars/4 on markup-heavy text).
 * Used for reference/comparison only — NOT the budget gate.
 */
function approxTokensWordBased(text: string): number {
  return Math.ceil(text.split(/\s+/).length * 1.3);
}

// -----------------------------------------------------------------------------
// Prompt extraction — mirrors prompt_integrity.test.ts approach
// -----------------------------------------------------------------------------

/**
 * Extract the template-literal body of buildSystemPrompt from coach-chat/index.ts.
 * The closing fence is the `${JSON.stringify(packet, null, 2)}` expression at
 * the end of the template literal, followed by the literal-closing backtick.
 */
function extractBuildSystemPrompt(source: string): string {
  const headerIdx = source.indexOf("function buildSystemPrompt(");
  if (headerIdx === -1) {
    throw new Error("extractBuildSystemPrompt: could not find buildSystemPrompt in source");
  }
  const returnIdx = source.indexOf("return `", headerIdx);
  if (returnIdx === -1) {
    throw new Error("extractBuildSystemPrompt: could not find `return `` in source after buildSystemPrompt");
  }
  const bodyStart = returnIdx + "return `".length;
  // Closing: ${JSON.stringify(packet, null, 2)}`;  — the template substitution
  // expression ends, then the literal closes with backtick, then semicolon.
  const closingExpr = "${JSON.stringify(packet, null, 2)}";
  const exprIdx = source.indexOf(closingExpr, bodyStart);
  if (exprIdx === -1) {
    throw new Error("extractBuildSystemPrompt: could not find the JSON.stringify closing expression in template literal");
  }
  // The prompt body ends just before the ${...} substitution opens.
  return source.slice(bodyStart, exprIdx);
}

/**
 * Extract COACHING_RULES template-literal body from coach-chat/index.ts.
 * Closing fence: backtick + `;` — `` `; ``
 */
function extractCoachingRules(source: string): string {
  const idx = source.indexOf("const COACHING_RULES");
  if (idx === -1) {
    throw new Error("extractCoachingRules: could not find COACHING_RULES in source");
  }
  const tickOpen = source.indexOf("`", idx);
  if (tickOpen === -1) {
    throw new Error("extractCoachingRules: could not find opening backtick after COACHING_RULES");
  }
  const tickClose = source.indexOf("`;", tickOpen + 1);
  if (tickClose === -1) {
    throw new Error("extractCoachingRules: could not find closing `` `; `` fence");
  }
  return source.slice(tickOpen + 1, tickClose);
}

// -----------------------------------------------------------------------------
// Test data
// -----------------------------------------------------------------------------

const COACH_CHAT_PATH = new URL("./../coach-chat/index.ts", import.meta.url).pathname;
const coachChatSource = Deno.readTextFileSync(COACH_CHAT_PATH);

const PROMPT      = extractBuildSystemPrompt(coachChatSource);
const RULES       = extractCoachingRules(coachChatSource);
const COMBINED    = PROMPT + "\n" + RULES;

const TOKENS_PROMPT    = approxTokens(PROMPT);
const TOKENS_RULES     = approxTokens(RULES);
const TOKENS_COMBINED  = approxTokens(COMBINED);
const TOKENS_WORD_PROMPT   = approxTokensWordBased(PROMPT);
const TOKENS_WORD_COMBINED = approxTokensWordBased(COMBINED);

// Budget: raised 19,500 → 20,000 on 2026-07-23 for the COACH DOCTRINE expansion
// (voice rewrite + staple movements + core beliefs — intentional, Jax-specified
// content). The chars/4 combined baseline is now 18,562 tokens (headroom 1,438).
// The actual context window (64k for DeepSeek V3) is never at risk; this gate is
// an anti-bloat guard. NOTE: a consolidation pass is now OVERDUE — trim redundancy
// before the next feature section rather than raising this ceiling again.
const MAX_PROMPT_TOKENS = 20_000;

// Historical baselines — documented for future reference. Re-baselined
// 2026-07-23 for the COACH DOCTRINE expansion (voice rewrite to the "performance
// auditor" style + staple movements + core beliefs inlined in buildSystemPrompt;
// the detailed numeric plan-shape defaults live in _shared/coaching_doctrine.ts
// and feed onboarding-plan, which is NOT budget-gated). MEASURED via the deno
// extraction of buildSystemPrompt + COACHING_RULES — never guessed (a previous
// session wrote guessed values and they were wrong).
// Previous baselines: 73,556 / 18,389 / 14,697 (2026-07-23, doctrine v1 @ 19,500);
// 72,874 / 18,219 / 14,551 (2026-07-14, NO PROMISES rule); 72,765 / 18,192 /
// 14,523 (2026-07-13, compound split-day rule); 62,980 / 15,745 / 12,634
// (2026-07-03 second); 59,729 / 14,933 / 12,005 (B-020, cycle 37).
const BASELINE_COMBINED_CHARS  = 74_245;   // COACH DOCTRINE expansion (2026-07-23)
const BASELINE_COMBINED_TOKENS = 18_562;   // chars/4 (headroom 1,438 @ 20,000)
const BASELINE_WORD_TOKENS     = 14_824;   // words*1.3

// -----------------------------------------------------------------------------
// Tests
// -----------------------------------------------------------------------------

Deno.test("prompt budget: extraction produces non-empty prompts for buildSystemPrompt + COACHING_RULES", () => {
  assert(PROMPT.length > 1000, "buildSystemPrompt should be >1k chars");
  assert(RULES.length > 100,    "COACHING_RULES should be >100 chars");
  assert(PROMPT.includes("INDEPENDENT BIOMECH LOGGING"), "PROMPT should contain known section content");
  assert(RULES.includes("GOAL LOGGING"), "RULES should contain GOAL LOGGING");
});

Deno.test("prompt budget: PROMPT ends with ATHLETE CONTEXT section (closing structure)", () => {
  assert(
    PROMPT.trim().endsWith("today_cards):"),
    "PROMPT should end with the ATHLETE CONTEXT field list label (last structural content before JSON dump)",
  );
});

Deno.test("prompt budget: combined prompt token estimate is within budget", () => {
  assertLess(
    TOKENS_COMBINED,
    MAX_PROMPT_TOKENS,
    `Combined prompt (${TOKENS_COMBINED} tokens @ chars/4) must be below budget ${MAX_PROMPT_TOKENS}`,
  );
});

Deno.test("prompt budget: combined token count is documented and stable", () => {
  // This test documents the baseline and ensures future changes are intentional.
  // If you are intentionally growing the prompt (e.g. new AWARE section),
  // update MAX_PROMPT_TOKENS and BASELINE_* constants, then update this test
  // and the engineering log.
  assertEquals(TOKENS_COMBINED, BASELINE_COMBINED_TOKENS,
    `Token count changed — if this is an intentional growth, update MAX_PROMPT_TOKENS and BASELINE_* constants`);
});

Deno.test("prompt budget: word-based estimate is plausible (reference, not a gate)", () => {
  // Word-based is typically 10-20% lower than chars/4 on structured text.
  // This just asserts the two estimates are in a reasonable ratio.
  const ratio = TOKENS_COMBINED / TOKENS_WORD_COMBINED;
  assert(
    ratio >= 1.0 && ratio <= 1.5,
    `chars/4 (${TOKENS_COMBINED}) / word-based (${TOKENS_WORD_COMBINED}) ratio = ${ratio.toFixed(2)} — should be 1.0–1.5`,
  );
});

Deno.test("prompt budget: COACHING_RULES is appended at both decide() call sites", () => {
  // Verify COACHING_RULES appears in the source at both decide() call sites:
  // (1) first-pass turn call: decide(buildSystemPrompt(...) + COACHING_RULES, ...)
  // (2) replan call after safety rejection: decide(buildSystemPrompt(...) + "\n\nSYSTEM: " + toolNote + COACHING_RULES, ...)
  const matches = coachChatSource.match(/\+\s*COACHING_RULES/g) ?? [];
  assert(
    matches.length >= 2,
    `COACHING_RULES should be concatenated at ≥2 decide() call sites; found ${matches.length}`,
  );
});

Deno.test("prompt budget: budget headroom is sufficient for typical section additions", () => {
  // A typical new section (e.g. 300-word AWARE block) adds ~390 tokens @ chars/4.
  // Budget headroom = MAX_PROMPT_TOKENS - current = ~1,438 tokens.
  // This is sufficient for several new sections before the budget trips.
  const headroom = MAX_PROMPT_TOKENS - TOKENS_COMBINED;
  assert(
    headroom >= 1_000,
    `Budget headroom (${headroom} tokens) should be ≥1,000 to allow legitimate growth`,
  );
});

Deno.test("prompt budget: empty/inflated inputs behave predictably (synthetic smoke test)", () => {
  assertEquals(approxTokens(""), 0,      "empty string → 0 tokens");
  assertEquals(approxTokens("hi"), 1,     "short string rounds up correctly");
  assertEquals(approxTokens("a".repeat(100)), 25, "100 chars → 25 tokens (100/4)");
  assertLess(approxTokens("x".repeat(100_000)), 26_000, "100k chars → <26k tokens (conservative)");
});

Deno.test("prompt budget: PROMPT section count is reasonable (reference metric)", () => {
  // Count top-level sections by looking for all-caps headings + period.
  // This is approximate — the actual section count doesn't gate anything,
  // it just gives future maintainers a reference point.
  const sectionHits = PROMPT.match(/[A-Z][A-Z][A-Z -]+:\s*\n/g) ?? [];
  assert(
    sectionHits.length >= 10,
    `Expected ≥10 top-level sections; found ${sectionHits.length}. Prompt may have been truncated.`,
  );
  assert(
    sectionHits.length <= 60,
    `Expected ≤60 top-level sections; found ${sectionHits.length}. Something may be wrong with the extractor.`,
  );
});
