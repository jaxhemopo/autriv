// T16 — model-in-the-loop eval for the onboarding-intake extractor.
// Runs every fixture utterance through the REAL Flash-Lite model (same prompt
// + parser the edge function uses) and scores the extraction against the
// fixture's expected items. The parser-level tests (intake.test.ts) prove the
// plumbing; THIS proves the model. B-003 §9 target: ≥90% fixture pass rate.
//
// Run from the repo root (needs the real key — never commit it):
//   GEMINI_API_KEY=<key> deno run --allow-net --allow-env scripts/eval_intake_model.ts
//
// Scoring is deliberately tolerant (the model may phrase content differently):
//   - movement_dislike items: pass if some extracted dislike matches
//     (case-insensitive substring, either direction).
//   - motivation items: pass if the model produced ANY non-null motivation
//     (content is free-form; printed for eyeballing).
//   - memory items: pass if SOME extracted memory has the same category AND
//     shares ≥1 significant keyword with the expected content.
//   - zero-expectation fixtures (skip/noise): pass only if the model produced
//     NOTHING (any extraction on a skip-shaped utterance is a failure — that's
//     the confabulation guard).
//   - Extra extractions on non-empty fixtures are noted, not failed
//     (over-capture is dedupe's problem; a MISS fails the fixture).

import { buildIntakePrompt, parseIntakeResponse } from "../supabase/functions/_shared/intake.ts";
import { INTAKE_FIXTURES, type IntakeFixture } from "../supabase/functions/_shared/intake_fixtures.ts";
import { callMemoryModel } from "../supabase/functions/_shared/memory_write.ts";

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "for", "with", "his", "her", "their",
  "they", "athlete", "has", "have", "is", "are", "was", "does", "not", "no",
  "to", "of", "in", "on", "at", "per", "into",
]);

function keywords(s: string): Set<string> {
  return new Set(
    s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
      .filter((w) => w.length > 2 && !STOPWORDS.has(w)),
  );
}

function sharesKeyword(a: string, b: string): boolean {
  const ka = keywords(a), kb = keywords(b);
  for (const w of ka) if (kb.has(w)) return true;
  return false;
}

async function evalFixture(f: IntakeFixture): Promise<{ pass: boolean; failures: string[]; notes: string[] }> {
  const failures: string[] = [];
  const notes: string[] = [];

  const { system, user } = buildIntakePrompt(f.utterance);
  const raw = await callMemoryModel(system, user);
  if (raw === null) return { pass: false, failures: ["model call failed"], notes };

  const parsed = parseIntakeResponse(raw);
  if (!parsed.ok) return { pass: false, failures: [`parse failed: ${parsed.error}`], notes };
  const got = parsed.result;
  const gotCount = got.movement_dislikes.length + got.memories.length + (got.motivation_text ? 1 : 0);

  // Zero-expectation fixture: the model must stay silent.
  if (f.expected.length === 0) {
    if (gotCount > 0) {
      failures.push(
        `expected NOTHING but got: dislikes=${JSON.stringify(got.movement_dislikes)} ` +
          `motivation=${JSON.stringify(got.motivation_text)} ` +
          `memories=${got.memories.map((m) => `[${m.category}] ${m.content}`).join(" | ")}`,
      );
    }
    return { pass: failures.length === 0, failures, notes };
  }

  for (const item of f.expected) {
    if (item.kind === "movement_dislike") {
      const hit = got.movement_dislikes.some((g) =>
        g.toLowerCase().includes(item.value.toLowerCase()) ||
        item.value.toLowerCase().includes(g.toLowerCase())
      );
      if (!hit) failures.push(`missing dislike "${item.value}" (got ${JSON.stringify(got.movement_dislikes)})`);
    } else if (item.kind === "motivation") {
      if (!got.motivation_text) failures.push(`missing motivation (wanted ~"${item.value}")`);
      else notes.push(`motivation (eyeball): "${got.motivation_text}"`);
    } else {
      const hit = got.memories.some((g) => g.category === item.category && sharesKeyword(g.content, item.content));
      if (!hit) {
        failures.push(
          `missing memory [${item.category}] ~"${item.content}" (got: ${
            got.memories.map((g) => `[${g.category}] ${g.content}`).join(" | ") || "none"
          })`,
        );
      }
    }
  }

  const expectedCount = f.expected.length;
  if (gotCount > expectedCount) notes.push(`${gotCount - expectedCount} extra extraction(s) — noted, not failed`);
  return { pass: failures.length === 0, failures, notes };
}

// ── Main ─────────────────────────────────────────────────────────────────────
if (!Deno.env.get("GEMINI_API_KEY")) {
  console.error("GEMINI_API_KEY not set — this eval calls the real model.");
  Deno.exit(2);
}

console.log(`Running ${INTAKE_FIXTURES.length} fixtures against the live model...\n`);

let passed = 0;
let failedCount = 0;
for (const f of INTAKE_FIXTURES) {
  const r = await evalFixture(f);
  if (r.pass) {
    passed += 1;
    console.log(`PASS  ${f.id}${r.notes.length ? `  (${r.notes.join("; ")})` : ""}`);
  } else {
    failedCount += 1;
    console.log(`FAIL  ${f.id}  "${f.utterance.slice(0, 70)}"`);
    for (const msg of r.failures) console.log(`      - ${msg}`);
    if (f.note) console.log(`      fixture note: ${f.note}`);
  }
  // Gentle pacing — Flash-Lite quota friendly.
  await new Promise((res) => setTimeout(res, 400));
}

const total = INTAKE_FIXTURES.length;
const rate = Math.round((passed / total) * 1000) / 10;
console.log(`\n${passed}/${total} fixtures passed — ${rate}% (target ≥90%)`);
if (failedCount > 0) {
  console.log("A failed fixture means either a prompt tweak (intake.ts) or a fixture-expectation fix — judge each.");
}
Deno.exit(rate >= 90 ? 0 : 1);
