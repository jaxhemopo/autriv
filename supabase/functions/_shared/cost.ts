// Pure cost helpers — extracted from `coach-chat/index.ts` (B-015) so the
// pricing math can be tested in isolation WITHOUT dragging in the Supabase
// client tree (the Supabase SDK isn't even needed here — this is a pure
// number-in / number-out module).
//
// THIS FILE MUST HAVE ZERO EXTERNAL IMPORTS.
// No `https://...`, no npm, no `@supabase/supabase-js`. If you find yourself
// reaching for one of those, you've crossed a module boundary — the answer
// is a Supabase-coupled wrapper in `coach-chat/index.ts`, not a new dep here.
//
// Why this exists (mirrors B-012's safety module pattern):
//   `estimateCostUsd` is the function that populates the `estimated_cost_usd`
//   column on every `coach_usage_log` row. A math bug silently corrupts the
//   cost dashboard and the per-user spend numbers. The cost must be EXACT.
//
//   With this module:
//     - Tests run with NO permissions (`deno test --no-config cost.test.ts`)
//     - The pricing math is exhaustively testable in isolation
//     - The dual-source-of-truth mirrors B-012's safety pattern: any drift
//       between the inline copy in `coach-chat/index.ts` and this one will
//       be caught by the test suites.
//
//   `coach-chat/index.ts` keeps its inline definitions unchanged (strictly
//   additive — this cycle ships a parallel pure module rather than a move-
//   and-re-export, so nothing in the existing code paths is touched). A
//   future refactor cycle may deprecate the inline copy if Jackson signs off.

// Per-provider USD rates per 1M tokens (public API rates, approximate).
// Edit this object when provider pricing changes; both helpers read from it.
//   DeepSeek V3 (deepseek-chat):  $0.27 input / $1.10 output per 1M tokens
//   Gemini 2.5 Flash:             $0.10 input / $0.40 output per 1M tokens
export const COST_PER_MTOK_USD: Readonly<Record<string, Readonly<{ input: number; output: number }>>> = Object.freeze({
  deepseek: Object.freeze({ input: 0.27, output: 1.10 }),
  gemini: Object.freeze({ input: 0.10, output: 0.40 }),
});

// Minimal usage shape — the cost helper doesn't need total_tokens (it's the
// sum of prompt + output). Defined locally so this file has zero external
// type dependencies.
export interface TokenUsage {
  prompt: number;
  output: number;
  total: number;
}

// Pure: estimate USD cost for one provider's usage. Returns 0 for unknown
// providers so analytics rows never show a fabricated number.
//
// Math: (prompt/1e6)*rate.input + (output/1e6)*rate.output, rounded to 8
// decimal places so the `numeric(8,6)` column in `coach_usage_log` is exact.
//
// IMPORTANT: this function returns a non-negative finite number.
//   - Unknown provider → 0
//   - Non-finite token counts (NaN, Infinity, undefined, non-number strings)
//     are treated as 0 for that field, so a misbehaving upstream provider
//     can never produce a negative / NaN / Infinity cost row in analytics.
//     `numeric(8,6)` would reject those on insert.
export function estimateCostUsd(provider: string, u: TokenUsage): number {
  const rate = COST_PER_MTOK_USD[provider];
  if (!rate) return 0;
  const sanitize = (n: unknown): number => {
    const v = Number(n);
    return Number.isFinite(v) && v > 0 ? v : 0;
  };
  const promptTokens = sanitize(u.prompt);
  const outputTokens = sanitize(u.output);
  const usd =
    (promptTokens / 1_000_000) * rate.input +
    (outputTokens / 1_000_000) * rate.output;
  // 8-decimal cap to fit numeric(8,6) exactly.
  return Math.round(usd * 1e8) / 1e8;
}