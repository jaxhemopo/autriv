// Parallel module: safeParseDecision + tryRepairTruncatedJson
//
// Why this file exists (cycle 38):
// These two helpers live inside `supabase/functions/coach-chat/index.ts` (they
// are NOT exported). They sit on the critical-path parsing boundary: every
// coach-chat call from BOTH providers (Gemini + DeepSeek) flows through
// `safeParseDecision(raw)` before any decision is acted on. The `tryRepair…`
// helper handles the "model truncated mid-JSON" failure mode that the inline
// docstring explicitly names as the failure we see on adversarial inputs.
//
// Neither had automated test coverage before this cycle. A regression in the
// repair logic would surface only as a silent "model gave empty decision" in
// production — no metric, no alert.
//
// The dual-source pattern (mirror B-012 / B-015 / B-020): this file is a
// PARALLEL module — the inline copies in coach-chat/index.ts stay
// byte-for-byte identical, and the test suite acts as the regression guard.
// A future refactor cycle (with Jackson's sign-off) can collapse to a single
// source by importing from this module.
//
// Pure offline module. No Supabase, no network, no Deno-specific imports.
// Run: deno test --no-config supabase/functions/_shared/decision_parse.test.ts

// -----------------------------------------------------------------------------
// Public types (mirrored from coach-chat/index.ts for the test surface)
// -----------------------------------------------------------------------------

export type ParseResult<T> =
  | { ok: true; decision: T }
  | { ok: false; error: string };

// -----------------------------------------------------------------------------
// safeParseDecision — strip markdown fences + JSON.parse with repair fallback
// -----------------------------------------------------------------------------

export function safeParseDecision<T = unknown>(raw: string): ParseResult<T> {
  let cleaned = raw.trim();
  if (cleaned.startsWith("```")) {
    const head = cleaned.split("\n", 1);
    cleaned = (head.length > 1 ? head[1] : cleaned);
    const last = cleaned.lastIndexOf("```");
    if (last !== -1) cleaned = cleaned.slice(0, last);
  }
  try {
    return { ok: true, decision: JSON.parse(cleaned) as T };
  } catch (_e) {
    const repaired = tryRepairTruncatedJson(cleaned);
    if (repaired !== null) {
      try {
        return { ok: true, decision: JSON.parse(repaired) as T };
      } catch (_e2) {
        // fall through
      }
    }
    return { ok: false, error: `JSON parse failed after repair attempt (head: ${cleaned.slice(0, 80)})` };
  }
}

// -----------------------------------------------------------------------------
// tryRepairTruncatedJson — best-effort repair: close open strings + append }/]
// -----------------------------------------------------------------------------

export function tryRepairTruncatedJson(s: string): string | null {
  let depthBrace = 0, depthBracket = 0;
  let inString = false;
  let stringChar = "";
  let escape = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (escape) { escape = false; continue; }
    if (inString) {
      if (c === "\\") { escape = true; continue; }
      if (c === stringChar) { inString = false; }
      continue;
    }
    if (c === '"' || c === "'") { inString = true; stringChar = c; continue; }
    if (c === "{") depthBrace++;
    else if (c === "}") depthBrace--;
    else if (c === "[") depthBracket++;
    else if (c === "]") depthBracket--;
  }
  if (depthBrace === 0 && depthBracket === 0 && !inString) return null;
  let out = s;
  if (inString) out += stringChar;
  for (let i = 0; i < depthBracket; i++) out += "]";
  for (let i = 0; i < depthBrace; i++) out += "}";
  return out;
}
