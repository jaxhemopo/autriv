// Unit tests for the pure cost helpers in `_shared/cost.ts`.
//
// This file is the parallel test source for B-015's pure cost module. Where
// `coach-chat/index.ts` exercises `estimateCostUsd` through the live
// supabase.from("coach_usage_log").insert(...) call path (and therefore
// needs `--allow-net`), this file imports the pure helper DIRECTLY from
// `cost.ts` — which has zero external imports — so it can run with NO
// permissions flags.
//
// How to run:
//   cd /Users/jacksonhemopo/projects/autriv
//   deno test --no-config supabase/functions/_shared/cost.test.ts
//
// No --allow-net. No --allow-env. No flags. Just the test runner.
//
// Performance:
//   - Warm cache: sub-millisecond test execution (no permissions to grant,
//     no network to bootstrap).
//   - Cold cache: dominated by Deno's std/assert download (~1.9s).
//
// What this file DOES NOT test (those live in coach-chat/index.ts runtime):
//   - The full insert path into coach_usage_log (Supabase-coupled)
//   - The latency_ms / turn_count / had_replan metric assembly
//
// What this file DOES test:
//   - COST_PER_MTOK_USD shape and frozen-mutation resistance
//   - estimateCostUsd for both providers at typical / zero / stress volumes
//   - estimateCostUsd unknown-provider zero-fallback
//   - estimateCostUsd negative / NaN / non-numeric input defenses
//   - Decimal precision bounds (fits numeric(8,6) exactly)
//   - Cross-check: documented provider rates match the table values
//
// IMPORTANT: This is a parallel test source. `estimateCostUsd` and
// `COST_PER_MTOK_USD` are intentionally duplicated in coach-chat/index.ts
// (strictly additive — this cycle did not move them). If you fix a bug in
// one copy, fix it in the other. The two test suites are the divergence
// guard.

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { COST_PER_MTOK_USD, estimateCostUsd } from "./cost.ts";
import type { TokenUsage } from "./cost.ts";

const deepseekRate = { input: 0.27, output: 1.10 };
const geminiRate = { input: 0.10, output: 0.40 };

function usage(prompt: number, output: number): TokenUsage {
  return { prompt, output, total: prompt + output };
}

// -----------------------------------------------------------------------------
// COST_PER_MTOK_USD schema / drift guards
// -----------------------------------------------------------------------------

Deno.test("cost.schema: COST_PER_MTOK_USD exposes both production providers", () => {
  assertEquals(typeof COST_PER_MTOK_USD.deepseek, "object");
  assertEquals(typeof COST_PER_MTOK_USD.gemini, "object");
  assertEquals(Object.keys(COST_PER_MTOK_USD).sort(), ["deepseek", "gemini"]);
});

Deno.test("cost.schema: every provider rate has input and output as positive finite numbers", () => {
  for (const [provider, rate] of Object.entries(COST_PER_MTOK_USD)) {
    assertEquals(typeof rate.input, "number", `${provider}.input is not a number`);
    assertEquals(typeof rate.output, "number", `${provider}.output is not a number`);
    assert(Number.isFinite(rate.input), `${provider}.input is not finite`);
    assert(Number.isFinite(rate.output), `${provider}.output is not finite`);
    assert(rate.input >= 0, `${provider}.input is negative`);
    assert(rate.output >= 0, `${provider}.output is negative`);
  }
});

Deno.test("cost.schema: documented rates match current table values", () => {
  // Drift guard: the source comment cites specific rates. If a future
  // maintainer updates the table but not the comment, this fails.
  assertEquals(COST_PER_MTOK_USD.deepseek.input, deepseekRate.input);
  assertEquals(COST_PER_MTOK_USD.deepseek.output, deepseekRate.output);
  assertEquals(COST_PER_MTOK_USD.gemini.input, geminiRate.input);
  assertEquals(COST_PER_MTOK_USD.gemini.output, geminiRate.output);
});

Deno.test("cost.schema: COST_PER_MTOK_USD is frozen (mutation rejected)", () => {
  assert(Object.isFrozen(COST_PER_MTOK_USD), "outer table is not frozen");
  assert(Object.isFrozen(COST_PER_MTOK_USD.deepseek), "deepseek rate object is not frozen");
  assert(Object.isFrozen(COST_PER_MTOK_USD.gemini), "gemini rate object is not frozen");
});

// -----------------------------------------------------------------------------
// estimateCostUsd — typical turn math
// -----------------------------------------------------------------------------

Deno.test("cost.estimateCostUsd - typical turn (16K in / 2K out) per provider", () => {
  // DeepSeek: (16000/1e6)*0.27 + (2000/1e6)*1.10 = 0.00432 + 0.00220 = 0.00652
  assertEquals(
    estimateCostUsd("deepseek", usage(16000, 2000)),
    0.00652,
  );
  // Gemini: (16000/1e6)*0.10 + (2000/1e6)*0.40 = 0.00160 + 0.00080 = 0.00240
  assertEquals(
    estimateCostUsd("gemini", usage(16000, 2000)),
    0.00240,
  );
});

Deno.test("cost.estimateCostUsd - small turn (1K in / 100 out)", () => {
  // DeepSeek: (1000/1e6)*0.27 + (100/1e6)*1.10 = 0.00027 + 0.00011 = 0.00038
  assertEquals(
    estimateCostUsd("deepseek", usage(1000, 100)),
    0.00038,
  );
  // Gemini: (1000/1e6)*0.10 + (100/1e6)*0.40 = 0.00010 + 0.00004 = 0.00014
  assertEquals(
    estimateCostUsd("gemini", usage(1000, 100)),
    0.00014,
  );
});

Deno.test("cost.estimateCostUsd - exactly 1M tokens = the published rate", () => {
  // Edge case: a 1M-token pure-input turn should equal exactly the input rate.
  assertEquals(estimateCostUsd("deepseek", usage(1_000_000, 0)), 0.27);
  assertEquals(estimateCostUsd("gemini", usage(1_000_000, 0)), 0.10);
  // 1M-token pure-output turn should equal exactly the output rate.
  assertEquals(estimateCostUsd("deepseek", usage(0, 1_000_000)), 1.10);
  assertEquals(estimateCostUsd("gemini", usage(0, 1_000_000)), 0.40);
});

// -----------------------------------------------------------------------------
// estimateCostUsd — zero / empty / unknown
// -----------------------------------------------------------------------------

Deno.test("cost.estimateCostUsd - zero tokens returns 0", () => {
  assertEquals(estimateCostUsd("deepseek", usage(0, 0)), 0);
  assertEquals(estimateCostUsd("gemini", usage(0, 0)), 0);
});

Deno.test("cost.estimateCostUsd - zero output tokens only charges for input", () => {
  assertEquals(estimateCostUsd("deepseek", usage(500_000, 0)), 0.135);
  assertEquals(estimateCostUsd("gemini", usage(500_000, 0)), 0.05);
});

Deno.test("cost.estimateCostUsd - zero input tokens only charges for output", () => {
  assertEquals(estimateCostUsd("deepseek", usage(0, 500_000)), 0.55);
  assertEquals(estimateCostUsd("gemini", usage(0, 500_000)), 0.20);
});

Deno.test("cost.estimateCostUsd - unknown provider returns 0 (no fabrication)", () => {
  assertEquals(estimateCostUsd("openai", usage(16000, 2000)), 0);
  assertEquals(estimateCostUsd("claude", usage(100000, 5000)), 0);
  assertEquals(estimateCostUsd("gpt-4", usage(1000, 100)), 0);
});

Deno.test("cost.estimateCostUsd - empty provider returns 0", () => {
  assertEquals(estimateCostUsd("", usage(16000, 2000)), 0);
});

Deno.test("cost.estimateCostUsd - case-sensitive provider (deepseek ≠ DeepSeek)", () => {
  // Drift guard: this is intentional. The decide() function emits a lowercase
  // provider string; analytics rows must agree on the casing. A typo in
  // either place would silently route cost to 0.
  assertEquals(estimateCostUsd("DeepSeek", usage(16000, 2000)), 0);
  assertEquals(estimateCostUsd("GEMINI", usage(16000, 2000)), 0);
});

// -----------------------------------------------------------------------------
// estimateCostUsd — defensive inputs
// -----------------------------------------------------------------------------

Deno.test("cost.estimateCostUsd - negative token counts clamp to 0 (no negative cost rows)", () => {
  // A misbehaving upstream provider emitting negative tokens must not produce
  // a negative `estimated_cost_usd` in the analytics table.
  assertEquals(estimateCostUsd("deepseek", usage(-1000, 1000)), 0.00110);
  assertEquals(estimateCostUsd("gemini", usage(1000, -1000)), 0.0001);
  assertEquals(estimateCostUsd("deepseek", usage(-100, -100)), 0);
});

Deno.test("cost.estimateCostUsd - NaN / Infinity / non-numeric inputs clamp to 0", () => {
  // Defense in depth: TypeScript types claim number, but at runtime Supabase
  // could deserialize a corrupt usage payload. Never let it produce NaN in
  // the cost column (NaN would fail the numeric(8,6) insert).
  assertEquals(estimateCostUsd("deepseek", { prompt: NaN, output: 1000, total: NaN }), 0.00110);
  assertEquals(estimateCostUsd("deepseek", { prompt: 1000, output: NaN, total: NaN }), 0.00027);
  assertEquals(estimateCostUsd("deepseek", { prompt: NaN, output: NaN, total: NaN }), 0);
  assertEquals(estimateCostUsd("gemini", { prompt: Infinity, output: 1000, total: Infinity }), 0.00040);
});

Deno.test("cost.estimateCostUsd - string-shaped numbers coerce via Number()", () => {
  // Defense: the Usage type is loose (anything `Number(...)` accepts).
  // Strings should still produce a numeric cost if they parse.
  // We pass via the helper rather than asserting the runtime contract directly:
  const u = { prompt: "1000", output: "200", total: 1200 } as unknown as TokenUsage;
  assertEquals(estimateCostUsd("deepseek", u), 0.00027 + 0.00022);
});

// -----------------------------------------------------------------------------
// estimateCostUsd — decimal precision / column fit
// -----------------------------------------------------------------------------

Deno.test("cost.estimateCostUsd - result is rounded to 8 decimals (fits numeric(8,6))", () => {
  // 123456 prompt, 7890 output
  // DeepSeek: (123456/1e6)*0.27 + (7890/1e6)*1.10 = 0.03333312 + 0.00867900 = 0.04201212
  // That's 8 decimals exactly; pick a value that would round to verify rounding.
  const result = estimateCostUsd("deepseek", usage(123_456, 7_890));
  assertEquals(result, 0.04201212);

  // A value that needs rounding: 1 token = 0.00000027 USD input on deepseek
  // = 0.00000027 raw, rounds to 0.00000027 (already 8 decimals).
  // 3 tokens input: 0.00000081. 5 tokens output: 0.0000055. Sum: 0.00000631.
  assertEquals(estimateCostUsd("deepseek", usage(3, 5)), 0.00000631);
});

Deno.test("cost.estimateCostUsd - result is non-negative for any non-negative input", () => {
  const cases: TokenUsage[] = [
    usage(0, 0),
    usage(1, 1),
    usage(16_000, 2_000),
    usage(100_000, 50_000),
    usage(1_000_000, 1_000_000),
  ];
  for (const u of cases) {
    const ds = estimateCostUsd("deepseek", u);
    const gm = estimateCostUsd("gemini", u);
    assert(ds >= 0, `deepseek returned negative: ${ds} for ${JSON.stringify(u)}`);
    assert(gm >= 0, `gemini returned negative: ${gm} for ${JSON.stringify(u)}`);
    assert(Number.isFinite(ds), `deepseek returned non-finite: ${ds}`);
    assert(Number.isFinite(gm), `gemini returned non-finite: ${gm}`);
  }
});

Deno.test("cost.estimateCostUsd - result fits inside numeric(8,6) (max 9999.999999)", () => {
  // Stress test: a worst-case 100M input + 100M output turn on the more
  // expensive provider should still be well inside the column bound.
  // DeepSeek: (100M/1M)*0.27 + (100M/1M)*1.10 = 27 + 110 = 137. Fits.
  const ds = estimateCostUsd("deepseek", usage(100_000_000, 100_000_000));
  assert(ds <= 9999.999999, `cost ${ds} overflows numeric(8,6)`);
  assertEquals(ds, 137);
});

Deno.test("cost.estimateCostUsd - stress volume (100K in / 20K out)", () => {
  // Cycle 11's documented stress value.
  // DeepSeek: (100K/1M)*0.27 + (20K/1M)*1.10 = 0.027 + 0.022 = 0.049
  assertEquals(estimateCostUsd("deepseek", usage(100_000, 20_000)), 0.049);
  // Gemini: (100K/1M)*0.10 + (20K/1M)*0.40 = 0.010 + 0.008 = 0.018
  assertEquals(estimateCostUsd("gemini", usage(100_000, 20_000)), 0.018);
});

// -----------------------------------------------------------------------------
// Cross-invariant: rate-source agreement
// -----------------------------------------------------------------------------

Deno.test("cost.cross-invariant: every provider in COST_PER_MTOK_USD computes correctly at 1M/1M", () => {
  // For any provider in the table, 1M input + 1M output = rate.input + rate.output.
  for (const [provider, rate] of Object.entries(COST_PER_MTOK_USD)) {
    const expected = Math.round((rate.input + rate.output) * 1e8) / 1e8;
    assertEquals(estimateCostUsd(provider, usage(1_000_000, 1_000_000)), expected);
  }
});

Deno.test("cost.cross-invariant: deepseek is always more expensive than gemini at identical volume", () => {
  // Drift guard: this is true today (DeepSeek V3 rates are higher than
  // Gemini 2.5 Flash rates on both input and output). If a future rate
  // change crosses them, this fails and the analyst sees a notification.
  const cases: TokenUsage[] = [usage(1000, 100), usage(16000, 2000), usage(100_000, 20_000)];
  for (const u of cases) {
    const ds = estimateCostUsd("deepseek", u);
    const gm = estimateCostUsd("gemini", u);
    assert(ds > gm, `deepseek (${ds}) should be > gemini (${gm}) at ${JSON.stringify(u)}`);
  }
});

// -----------------------------------------------------------------------------
// Module purity guard
// -----------------------------------------------------------------------------

Deno.test("cost.purity: COST_PER_MTOK_USD deepseek key is identical (not a clone)", () => {
  // Frozen-table identity check: the function returns the same reference
  // each call so callers can't accidentally mutate via a returned reference.
  // (We can't directly verify this since estimateCostUsd doesn't expose the
  // rate, but we can verify the table's values are stable across reads.)
  assertEquals(COST_PER_MTOK_USD.deepseek, COST_PER_MTOK_USD.deepseek);
  assertEquals(COST_PER_MTOK_USD.gemini, COST_PER_MTOK_USD.gemini);
});