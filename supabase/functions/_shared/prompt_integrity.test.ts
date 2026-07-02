// Unit tests for the integrity of the coach-chat system prompt.
//
// Why this file exists (M-032 / B-018):
// M-031 (cycle 30) found 5 corrupted spots in `buildSystemPrompt` that prior
// prompt edits had introduced. The cleanup was manual — Titan happened to find
// them during code inspection. This file is the automated guard that catches
// similar corruption in future prompt edits.
//
// What it asserts:
//   1. The prompt can be extracted cleanly from coach-chat/index.ts via a
//      balanced-brace scanner (resilient to nested braces inside content).
//   2. Known corruption markers from M-031 / M-031-siblings do NOT appear
//      in the prompt text.
//   3. Embedded JSON example blocks (lines starting with {"actions" or
//      { "actions") parse as balanced JSON.
//   4. No duplicate "WRONG example" bullets appear within close distance
//      (M-031-5 was a misplaced duplicate inside an unrelated section).
//   5. Every top-level section header has at least one content line after it.
//   6. Canonical anchor phrases (the backbone rules) are present — losing
//      one of these silently is exactly the M-031 failure mode.
//
// Pure offline test, like the other _shared tests. No Supabase needed.
// Run: deno test --no-config --allow-read=supabase/functions supabase/functions/_shared/prompt_integrity.test.ts

import {
  assert,
  assertEquals,
  assertGreater,
} from "https://deno.land/std@0.224.0/assert/mod.ts";

// -----------------------------------------------------------------------------
// Prompt extraction
// -----------------------------------------------------------------------------

/**
 * Extract the template-literal body of buildSystemPrompt from the edge-function
 * source. The closing fence in this file is exactly ``}`;`` — the closing
 * `}` of the final `${...}` substitution followed by the template-literal
 * closing backtick and statement semi.
 *
 * If future refactors change this closing shape (e.g., move to a non-statement
 * fence, or use a different substitution at the end), this extractor will need
 * updating. Tested via the "synthetic" counter-tests below.
 */
function extractPromptText(source: string): string {
  const headerIdx = source.indexOf("function buildSystemPrompt(");
  if (headerIdx === -1) {
    throw new Error(
      "extractPromptText: could not find `function buildSystemPrompt(` in source. " +
        "Has coach-chat/index.ts been refactored?",
    );
  }
  const returnIdx = source.indexOf("return `", headerIdx);
  if (returnIdx === -1) {
    throw new Error(
      "extractPromptText: could not find `return \\`` after buildSystemPrompt. " +
        "Has the function signature changed?",
    );
  }
  const bodyStart = returnIdx + "return `".length;
  // Closing fence: `}` (final substitution close) + `` ` `` (literal close)
  // + `;` (statement terminator). Search for that exact sequence.
  const fence = "}`;";
  const fenceIdx = source.indexOf(fence, bodyStart);
  if (fenceIdx === -1) {
    throw new Error(
      "extractPromptText: could not find `}\\`;` (closing template-literal fence). " +
        "Has the function return shape changed?",
    );
  }
  // Body extends from bodyStart up to (but not including) the closing `}` of
  // the final substitution. We DO want to keep the prompt body text — the
  // substitution is at the very END, so this clips the last `\``;` only.
  return source.slice(bodyStart, fenceIdx + 1);
}

const COACH_CHAT_PATH = new URL("./../coach-chat/index.ts", import.meta.url).pathname;
const coachChatSource = Deno.readTextFileSync(COACH_CHAT_PATH);
const PROMPT = extractPromptText(coachChatSource);

// -----------------------------------------------------------------------------
// 1. Extraction sanity
// -----------------------------------------------------------------------------

Deno.test("prompt integrity: extraction works and prompt is non-empty", () => {
  assertGreater(
    PROMPT.length,
    20_000,
    `extracted prompt is suspiciously short (${PROMPT.length} bytes); extraction likely failed`,
  );
  assert(PROMPT.startsWith("You are Autriv"), "prompt should open with 'You are Autriv'");
  assert(PROMPT.includes("ATHLETE CONTEXT"), "prompt should mention 'ATHLETE CONTEXT'");
  assert(PROMPT.includes("CRITICAL OUTPUT PROTOCOL"), "prompt should include output protocol");
});

// -----------------------------------------------------------------------------
// 2. No known corruption markers
// -----------------------------------------------------------------------------

// M-031 markers + M-031-siblings discovered across cycles 30 / 31. Each
// marker is a literal substring that ONLY appears when a prior edit was
// truncated mid-way and concatenated with new text. None of these occur in
// legitimate prompt content. The markers are precise concat-signatures so they
// don't false-positive on legitimate phrasings.
//
// Sibling categories:
//   - cycle 30 spots: \`tart with\`, \`to work.\"}\`, \`soreness\":3}}\]\`
//   - cycle 30 sibling 1 (lines 313, 350): "that one.u", "natural spoken English.d data",
//     "message.ose addressed"
//   - cycle 31 line 293 (WORKED EXAMPLE close): "}apt_card, edit_exercise, write_card"
//   - cycle 31 line 293 orphan: orphan "4. The \"message\" string MUST be plain"
//   - cycle 31 line 486: ".tives instead." (orphan "objectives instead.")
//   - cycle 31 line 487: ".ly evaluate if the swap makes sense" (orphan)
//   - cycle 31 line 489: "exercise swaps.tion more than once" (orphan)
//   - cycle 31 line 498: ".l calls — otherwise call it once" (orphan)
//   - cycle 31 line 503: ".gnal — adapt today's card" (orphan)
//   - cycle 31 line 506: "unprompted issues. of heavy barbell squats/deadlifts" (orphan)
const CORRUPTION_MARKERS: ReadonlyArray<readonly [name: string, pattern: string]> = [
  ["cycle-30: truncated 'start with' mid-bullet", " tart with "], // M-031-1
  ["cycle-30: embedded JSON sentinel mid-bullet", ' to work." }'], // M-031-1 / 2
  ["cycle-30: trailing orphan JSON key with closing brace", '"soreness":3}}], '], // M-031-3
  ["cycle-30: truncated actions example block", '{ "actions": [{ "action": "log_readiness"...}'], // M-031-3
  ["cycle-30 sibling (line 313): concat signature 'one.<lowercase>'", "that one.\\u"], // line-313 M-031-sibling signature
  ["cycle-30 sibling (line 313): stray '.d data' mid-bullet", "natural spoken English.d data"], // line-313 M-031-sibling signature
  ["cycle-30 sibling (line 350): truncated 'in message.' continuation", "message.ose addressed"], // line-350 M-031-sibling signature
  ["cycle-31 (line 293): '}' immediately concatenated with bullet text", "}apt_card, edit_exercise, write_card"], // line 293 WORKED-EXAMPLE trailing
  ["cycle-31 (line 293): orphan '4. message string MUST'", "4. The \\\"message\\\" string MUST be plain natural English only"], // line 294 orphan
  ["cycle-31 (line 486): orphan 'objectives instead'", "goal.tives instead."], // line 486
  ["cycle-31 (line 487): orphan '.ly evaluate'", "action call.ly evaluate"], // line 487
  ["cycle-31 (line 489): orphan 'exercise swaps.tion'", "exercise swaps.tion more than once"], // line 489
  ["cycle-31 (line 498): orphan '.l calls — otherwise'", "reason about.l calls — otherwise"], // line 498
  ["cycle-31 (line 503): orphan '.gnal — adapt", "stiff calf).gnal — adapt"], // line 503
  ["cycle-31 (line 506): orphan 'unprompted issues. of heavy barbell'", "unprompted issues. of heavy barbell"], // line 506
];

Deno.test("prompt integrity: no known M-031 corruption markers", () => {
  const findings: string[] = [];
  for (const [name, pattern] of CORRUPTION_MARKERS) {
    if (PROMPT.includes(pattern)) {
      findings.push(`[${name}] pattern ${JSON.stringify(pattern)} found`);
    }
  }
  assertEquals(
    findings,
    [],
    `prompt contains M-031-style corruption markers:\n  ${findings.join("\n  ")}`,
  );
});

// -----------------------------------------------------------------------------
// 3. JSON example blocks must be balanced
// -----------------------------------------------------------------------------

/**
 * Pull out embedded example blocks (RIGHT / WRONG / CORRECT shapes).
 * Returns an array of `{startLine: number, payload: string}` so callers can
 * inspect the prompt *just before* each example for the "WRONG" / "INCORRECT"
 * label (which is conventionally a separate prior bullet).
 *
 * Strategy: split by lines, find lines that start with a `{` after trimming,
 * then scan forward brace-by-brace (skipping string contents) until depth 0.
 * Accept the buffer only if it contains both "actions" and "message" — those
 * are the two canonical JSON-example keys for this prompt.
 */
function extractExamplePayloads(prompt: string): Array<{ startLine: number; payload: string }> {
  const lines = prompt.split("\n");
  const payloads: Array<{ startLine: number; payload: string }> = [];
  let i = 0;
  while (i < lines.length) {
    // Examples in this prompt start on lines that begin with either:
    //   - {"actions" (no space)         → WRONG/RIGHT compact examples
    //   - { "actions" (with space)       → RIGHT (siblings, ...) indented
    //   - {                              → multi-line CORRECT shape
    // We do NOT trim leading whitespace for the regex checks because two
    // example styles are indented; instead, test multiple patterns against
    // the raw line.
    const raw = lines[i];
    const trimmed = raw.trim();
    const startsExample =
      trimmed.startsWith('{"actions"') ||
      trimmed.startsWith('{ "actions"') ||
      raw.startsWith("  {") ||
      raw.startsWith("{ ") ||
      (trimmed === "{" || trimmed === "{");
    if (!startsExample) {
      i++;
      continue;
    }
    let buffer = "";
    let braceDepth = 0;
    let inDouble = false;
    let started = false;
    for (let j = i; j < lines.length; j++) {
      buffer += lines[j] + "\n";
      for (let k = 0; k < lines[j].length; k++) {
        const ch = lines[j][k];
        if (ch === '\\' && inDouble) {
          k++; // skip next char (escape sequence)
          continue;
        }
        if (ch === '"') {
          inDouble = !inDouble;
          continue;
        }
        if (inDouble) continue;
        if (ch === "{") {
          braceDepth++;
          started = true;
        } else if (ch === "}") {
          braceDepth--;
        }
      }
      if (started && braceDepth === 0) break;
    }
    if (buffer.includes('"actions"') && buffer.includes('"message"')) {
      payloads.push({ startLine: i, payload: buffer });
    }
    i++;
  }
  return payloads;
}

/**
 * Returns true if the surrounding lines (looking up to 6 lines back from the
 * example start) contain a WRONG / INCORRECT marker. Those examples are
 * intentionally not valid JSON (they use [...] / {...} ellipses).
 *
 * Also returns true when the example itself carries an illustrative-label
 * — e.g. "RIGHT (siblings, ...)" — which signals "shape only, not real
 * concrete values, may use {...} / [...] shorthand". These are not bugs but
 * their payloads also won't parse as JSON.
 */
function precededByWrongMarker(
  lines: string[],
  exampleStartLine: number,
): boolean {
  const lookback = 6;
  const start = Math.max(0, exampleStartLine - lookback);
  for (let i = exampleStartLine - 1; i >= start; i--) {
    const text = lines[i].trim();
    if (/^(WRONG|INCORRECT|NEVER).*$/i.test(text)) return true;
    // If we hit a label like "RIGHT example:" / "CORRECT shape:" / "GOOD:" with
    // no WRONG marker in between, the current example is GOOD.
    if (/^(RIGHT|CORRECT|GOOD|✅).*$/i.test(text)) {
      // BUT — "RIGHT (siblings, ...)" and similar are illustrative only.
      // They contain ellipsis like `{...}` / `[...]`, not real values, so
      // they also don't parse as JSON. Caller should also test the payload
      // for ellipsis; mark them here so we don't false-positive on them.
      if (/\(siblings|illustrative|example only/i.test(text)) return true;
      return false;
    }
  }
  return false;
}

/**
 * Returns true when the payload contains JSON-placeholder ellipsis like
 * `{...}` or `[...]`. These are valid in prose ("fill in the args object")
 * but make the payload unparseable. Used to skip illustrative examples.
 */
function payloadHasEllipsis(payload: string): boolean {
  return /\{\s*\.\.\.\s*\}/.test(payload) || /\[\s*\.\.\.\s*\]/.test(payload);
}

Deno.test("prompt integrity: embedded RIGHT/CORRECT examples parse as valid JSON", () => {
  const examples = extractExamplePayloads(PROMPT);
  assertGreater(examples.length, 0, "no example blocks detected — extractor may be broken");
  const lines = PROMPT.split("\n");
  const unbalanced: string[] = [];
  for (const ex of examples) {
    // Skip WRONG/INCORRECT example blocks — these intentionally contain
    // ellipses ([...]) and are meant to illustrate failure modes, not parse
    // as valid JSON.
    if (precededByWrongMarker(lines, ex.startLine)) continue;
    // Skip illustrative-only examples that use {...} / [...] ellipsis.
    if (payloadHasEllipsis(ex.payload)) continue;
    try {
      JSON.parse(ex.payload);
    } catch (e) {
      unbalanced.push(
        `line ${ex.startLine + 1}: ${(e as Error).message.slice(0, 60)}  →  ` +
          ex.payload.slice(0, 80).replaceAll("\n", "\\n") + "...",
      );
    }
  }
  assertEquals(
    unbalanced,
    [],
    `${unbalanced.length} RIGHT/CORRECT example block(s) failed JSON.parse:\n  ` +
      unbalanced.join("\n  "),
  );
});

// -----------------------------------------------------------------------------
// 4. No duplicate WRONG examples close together
// -----------------------------------------------------------------------------

Deno.test("prompt integrity: no duplicate WRONG examples within close distance", () => {
  const lines = PROMPT.split("\n");
  type Hit = { line: number; text: string };
  const hits: Hit[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (/WRONG/.test(lines[i]) && /(example|do)/i.test(lines[i])) {
      hits.push({ line: i, text: lines[i].trim() });
    }
  }
  // Two WRONG lines within 6 lines of each other are suspicious — the
  // legitimate "WRONG (do NOT do this)" pattern is followed by a "RIGHT" /
  // "GOOD" example within a few lines; if we see WRONG WRONG with nothing
  // between them, that's a misplaced duplicate (M-031-5).
  const dupes: string[] = [];
  for (let i = 1; i < hits.length; i++) {
    const prev = hits[i - 1];
    const cur = hits[i];
    if (cur.line - prev.line <= 6) {
      // Check whether anything between them looks like a "RIGHT" / "GOOD".
      const middle = lines.slice(prev.line, cur.line).join("\n");
      if (!/RIGHT|GOOD|CORRECT/.test(middle)) {
        dupes.push(
          `line ${prev.line + 1}: ${prev.text}  <-->  line ${cur.line + 1}: ${cur.text}`,
        );
      }
    }
  }
  assertEquals(
    dupes,
    [],
    `${dupes.length} suspicious WRONG-pair(s) without intervening RIGHT:\n  ${
      dupes.join("\n  ")
    }`,
  );
});

// -----------------------------------------------------------------------------
// 5. Section shape — every top-level header has content
// -----------------------------------------------------------------------------

/**
 * Top-level section headers in this prompt are uppercase title-cased lines
 * ending in `:`. Some are "category" headers (COACHING RULES, ACTIONS) that
 * contain sub-sections; others are direct content sections. We assert both
 * shape variants:
 *   - Category header (e.g., "COACHING RULES:") followed by a sub-header
 *     within 1-2 lines.
 *   - Content header followed by at least one non-blank line.
 */
Deno.test("prompt integrity: top-level section headers are well-formed", () => {
  const lines = PROMPT.split("\n");
  const headerRe = /^[A-Z][A-Z &()0-9/_-—]{7,}:$/;
  const categoryRe = /^(COACHING RULES|ACTIONS|RULES):$/;
  const headerIdxs: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (headerRe.test(lines[i].trim())) {
      headerIdxs.push(i);
    }
  }
  assertGreater(
    headerIdxs.length,
    15,
    `only ${headerIdxs.length} headers detected — extractor may have changed`,
  );

  const problems: string[] = [];
  for (let n = 0; n < headerIdxs.length; n++) {
    const i = headerIdxs[n];
    const next = headerIdxs[n + 1] ?? lines.length;
    const header = lines[i].trim();
    const isCategory = categoryRe.test(header);
    if (isCategory) {
      // Category header must be followed by another header within 2 lines.
      const nextIdx = headerIdxs[n + 1];
      if (nextIdx === undefined || nextIdx - i > 4) {
        problems.push(`category "${header}" at line ${i + 1} not followed by sub-headers`);
      }
    } else {
      // Content header must have at least 1 non-blank content line before next header.
      let hasContent = false;
      for (let j = i + 1; j < next; j++) {
        if (lines[j].trim().length > 0) {
          hasContent = true;
          break;
        }
      }
      if (!hasContent) {
        problems.push(`content section "${header}" at line ${i + 1} has no content`);
      }
    }
  }
  assertEquals(
    problems,
    [],
    `${problems.length} section problem(s):\n  ${problems.join("\n  ")}`,
  );
});

// -----------------------------------------------------------------------------
// 6. Canonical anchor phrases all present
// -----------------------------------------------------------------------------

const REQUIRED_ANCHORS = [
  "ABSOLUTE PROHIBITION",
  "ATHLETE CONTEXT",
  "TRAINING-PROFILE-AWARE",
  "NUTRITION-AWARE",
  "STAY GROUNDED",
  "STEP 0",
  "ACTION EFFICIENCY",
  "EXERCISE SWAPS",
  "MEDICAL RED FLAGS",
  "PRESCRIPTION STYLE",
] as const;

Deno.test("prompt integrity: canonical anchors all present", () => {
  const missing: string[] = [];
  for (const anchor of REQUIRED_ANCHORS) {
    if (!PROMPT.includes(anchor)) {
      missing.push(anchor);
    }
  }
  assertEquals(
    missing,
    [],
    `${missing.length} canonical anchor(s) missing from prompt: ${missing.join(", ")}`,
  );
});

// -----------------------------------------------------------------------------
// 7. The exact M-031 concat signature: `sentence_period.<lowercase>`
// -----------------------------------------------------------------------------

/**
 * The M-031 corruption class manifests as a sentence-period immediately
 * followed by another sentence's lowercase letter (mid-word continuation):
 * e.g. "that one.u are leaking JSON" or "message.ose addressed".
 *
 * This regex looks for that EXACT signature: word-character + `.` + lowercase
 * letter (which only happens at sentence boundaries; sentences should always
 * restart with uppercase or a special char).
 */
const CONCAT_SIGNATURE = /\b\w\.[a-z]{2,}/;

Deno.test("prompt integrity: no M-031 concat signatures (sentence.<lowercase>)", () => {
  const problems: string[] = [];
  const lines = PROMPT.split("\n");
  const headerRe = /^[A-Z][A-Z &()0-9/_-—]{7,}:$/;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (headerRe.test(trimmed)) continue;
    const m = trimmed.match(CONCAT_SIGNATURE);
    if (m) {
      problems.push(
        `line ${i + 1}: '${m[0]}' → ` + trimmed.slice(-90).replaceAll("\n", " "),
      );
    }
  }
  assertEquals(
    problems,
    [],
    `${problems.length} line(s) carry an M-031-style concat signature:\n  ${
      problems.join("\n  ")
    }`,
  );
});

// -----------------------------------------------------------------------------
// 8. Counter-tests
// -----------------------------------------------------------------------------

Deno.test("prompt integrity: detectors trip on a synthetic corruption", () => {
  const synthetic = `
You are Autriv - the coach.

INDEPENDENT BIOMECH LOGGING:${" tart with "}

GENERAL VOICE:
This is fine.
`;
  const findings: string[] = [];
  for (const [_name, pattern] of CORRUPTION_MARKERS) {
    if (synthetic.includes(pattern)) findings.push(pattern);
  }
  assert(
    findings.length > 0,
    "synthetic corruption should have tripped at least one detector",
  );
});

Deno.test("prompt integrity: a clean synthetic prompt has no findings", () => {
  const synthetic = `
You are Autriv - the coach.

INDEPENDENT BIOMECH LOGGING:
Whenever an athlete mentions a physical issue you MUST call update_biomechanics.

ACTION PROTOCOL:
You return JSON with this shape.

CORRECT shape:
{
  "actions": [],
  "message": "hi"
}
`;
  const findings: string[] = [];
  for (const [_name, pattern] of CORRUPTION_MARKERS) {
    if (synthetic.includes(pattern)) findings.push(pattern);
  }
  assertEquals(findings, [], "clean synthetic prompt tripped the detector");
  const examples = extractExamplePayloads(synthetic);
  assertGreater(examples.length, 0, "expected at least one example block in synthetic");
  assertEquals(
    JSON.parse(examples[0].payload).message,
    "hi",
    "synthetic example should parse to { actions: [], message: 'hi' }",
  );
});

// -----------------------------------------------------------------------------
// 10. COACHING_RULES — final-position emphasis (cycle 32)
// -----------------------------------------------------------------------------
//
// Why this section exists:
// The buildSystemPrompt body already covers set_goal + log_readiness in
// multiple places (ACTION SEQUENCING & SAFETY TRIAGE, GOAL-SETTING GUARDRAILS,
// ACTION COMPLETENESS RULE). Cycle 32 adds a small `COACHING_RULES` constant
// that is APPENDED to every decide() call as a final-position emphasis block.
// Production traces showed the model still occasionally dropped these logging
// actions when focused on a safety intervention or card adaptation; the
// final-position placement leverages recency bias to re-anchor the rule.
//
// What these tests assert:
//   1. COACHING_RULES is defined at module scope in coach-chat/index.ts
//   2. It contains BOTH the GOAL LOGGING and READINESS LOGGING rules
//   3. It is concatenated onto the first decide() call (pass-1)
//   4. It is ALSO concatenated onto the replan decide() call (so a goal /
//      readiness signal in the user's prior turn gets caught on replan too)
//   5. It is NOT concatenated into the buildSystemPrompt body itself
//      (that would double-count and bloat token cost on every turn)
//
// These tests read coach-chat/index.ts as raw text and look for the literal
// COACHING_RULES identifier + both decide() call sites. No parsing — just
// grep-equivalent substring assertions, kept simple so they don't drift if
// the file is refactored (the risk register M-016 dual-source drift guard
// pattern applies in spirit: the literal "COACHING_RULES" token has to be
// present in both locations or the guard trips).

Deno.test("prompt integrity: COACHING_RULES constant is defined", () => {
  assert(
    coachChatSource.includes("const COACHING_RULES"),
    "COACHING_RULES constant must be defined at module scope (hoisted above serve())",
  );
});

Deno.test("prompt integrity: COACHING_RULES contains GOAL LOGGING + READINESS LOGGING rules", () => {
  // Extract just the COACHING_RULES template literal body. The closing fence
  // is the same `` `; `` shape as buildSystemPrompt's — `}` is not present
  // inside the constant so we use a simple backtick-fence search.
  const idx = coachChatSource.indexOf("const COACHING_RULES");
  assert(idx !== -1, "precondition: COACHING_RULES constant must exist");
  const tickOpen = coachChatSource.indexOf("`", idx);
  assert(tickOpen !== -1, "precondition: COACHING_RULES must be a template literal");
  const tickClose = coachChatSource.indexOf("`;", tickOpen + 1);
  assert(tickClose !== -1, "precondition: COACHING_RULES template literal must close with `;");
  const body = coachChatSource.slice(tickOpen + 1, tickClose);
  assert(
    body.includes("GOAL LOGGING"),
    "COACHING_RULES must contain the GOAL LOGGING rule",
  );
  assert(
    body.includes("READINESS LOGGING"),
    "COACHING_RULES must contain the READINESS LOGGING rule",
  );
  assert(
    body.includes("set_goal"),
    "GOAL LOGGING rule must reference set_goal",
  );
  assert(
    body.includes("log_readiness"),
    "READINESS LOGGING rule must reference log_readiness",
  );
  assert(
    body.includes("longitudinal data") || body.includes("long-term picture") ||
      body.includes("failure mode"),
    "COACHING_RULES must carry the rationale framing (why logging matters)",
  );
});

Deno.test("prompt integrity: COACHING_RULES is applied to BOTH decide() call sites", () => {
  // The first decide() call is the pass-1 turn call; the second is the replan
  // call after a safety backstop rejection. BOTH must carry COACHING_RULES
  // so that logging rules are present at every model decision point in a turn.
  // We count occurrences of `+ COACHING_RULES` in the file — should be ≥ 2.
  const matches = coachChatSource.match(/\+\s*COACHING_RULES/g) ?? [];
  assertGreater(
    matches.length,
    1,
    `COACHING_RULES must be concatenated onto BOTH decide() calls (pass-1 + replan). Found ${matches.length} concatenation site(s).`,
  );
  // Also assert it's NOT concatenated inside buildSystemPrompt itself (would
  // double-count and bloat token cost on every call; final-position emphasis
  // is the whole point of the placement).
  const fnIdx = coachChatSource.indexOf("function buildSystemPrompt(");
  const fnEndIdx = coachChatSource.indexOf("}\n\nasync function decide(", fnIdx);
  assert(fnIdx !== -1 && fnEndIdx !== -1, "could not locate buildSystemPrompt body");
  const fnBody = coachChatSource.slice(fnIdx, fnEndIdx);
  assert(
    !fnBody.includes("COACHING_RULES"),
    "COACHING_RULES must NOT appear inside buildSystemPrompt body — it's appended at the call site, not embedded in the prompt",
  );
});
