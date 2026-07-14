// Unit tests for the no-promises detector (promise_guard.ts).
//
// Live-fire origin (2026-07-14): the coach repeatedly SAID it would create a
// conditioning card without calling write_card. coach-chat now forces one
// replan when this regex fires on a pass with no card action.
//
// Pure offline test. Run:
//   deno test --no-config supabase/functions/_shared/promise_guard.test.ts

import { assert, assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { promisesCardWrite } from "./promise_guard.ts";

// ── Fires ─────────────────────────────────────────────────────────────────────

Deno.test("promise_guard - fires on \"I'll create a conditioning card\"", () => {
  assert(promisesCardWrite("I'll create a conditioning card for you right after this."));
});

Deno.test("promise_guard - fires on \"let me set up a session for you\"", () => {
  assert(promisesCardWrite("Great question — let me set up a session for you."));
});

Deno.test("promise_guard - fires on \"I'm going to build ... workout\"", () => {
  assert(promisesCardWrite("I'm going to build a low-impact workout around that."));
});

Deno.test("promise_guard - fires on \"I've created your card\" (falsehood when no action succeeded)", () => {
  assert(promisesCardWrite("Done! I've created your strength card for today."));
});

Deno.test("promise_guard - fires with curly apostrophes", () => {
  assert(promisesCardWrite("I’ll add a conditioning card to your day."));
  assert(promisesCardWrite("I’m going to draft a session now."));
});

Deno.test("promise_guard - fires on \"I can draft a session\" and verb suffixes", () => {
  assert(promisesCardWrite("I can draft a session that fits your equipment."));
  assert(promisesCardWrite("I'll put together a quick recovery session."));
  assert(promisesCardWrite("Let me generate a fresh workout for tomorrow."));
  assert(promisesCardWrite("I'll spin up a conditioning card."));
});

// ── Does NOT fire ─────────────────────────────────────────────────────────────

Deno.test("promise_guard - does NOT fire on second-person advice (\"you should create a habit\")", () => {
  assertEquals(promisesCardWrite("You should create a habit of logging every session."), false);
});

Deno.test("promise_guard - does NOT fire on card mentions without a promise verb", () => {
  assertEquals(promisesCardWrite("Your card is ready — three movements, all low impact."), false);
  assertEquals(promisesCardWrite("Today's session has goblet squats and rows."), false);
  assertEquals(promisesCardWrite("The workout looks solid; hit the card as written."), false);
});

Deno.test("promise_guard - does NOT fire on plain past tense (\"I created your card earlier\")", () => {
  assertEquals(promisesCardWrite("I created your card earlier today, check the Training tab."), false);
});

Deno.test("promise_guard - does NOT fire across sentence boundaries (verb and noun in different sentences)", () => {
  assertEquals(promisesCardWrite("I'll create a plan. Your card is ready when you are."), false);
});

Deno.test("promise_guard - does NOT fire when noun is >80 chars past the verb", () => {
  const filler = "x".repeat(90);
  assertEquals(promisesCardWrite(`I'll create ${filler} card`), false);
});

Deno.test("promise_guard - does NOT fire on promise verbs with non-card nouns", () => {
  assertEquals(promisesCardWrite("I'll set a goal for the Bronco test."), false);
  assertEquals(promisesCardWrite("Let me write down that niggle in your profile."), false);
});

Deno.test("promise_guard - null-safe on non-string / empty input", () => {
  assertEquals(promisesCardWrite(null), false);
  assertEquals(promisesCardWrite(undefined), false);
  assertEquals(promisesCardWrite(""), false);
  assertEquals(promisesCardWrite(42), false);
});

Deno.test("promise_guard - fires regardless of case", () => {
  assert(promisesCardWrite("i'll CREATE a WORKOUT for you"));
});
