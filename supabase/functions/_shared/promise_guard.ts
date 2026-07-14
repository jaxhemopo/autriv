// No-promises enforcement (live-fire fix, 2026-07-14).
//
// Why this exists: the coach repeatedly SAID it would create a conditioning
// card ("I'll create a conditioning card for you") without calling write_card —
// it took several user reminders before the tool actually fired. Prompt rules
// alone did not stop it (adherence ≠ enforcement), so coach-chat now detects
// the pattern deterministically after a pass with no card action and forces
// ONE replan: either call the tool or rewrite the reply without the promise.
//
// Zero-import pure module so the regex is unit-testable:
//   deno test --no-config supabase/functions/_shared/promise_guard.test.ts

// First-person promise verb + a card noun within the same sentence fragment
// (no sentence-ending punctuation between them, ≤80 chars apart).
// - "I'll / I'm going to / let me / I can / I've" — straight or curly apostrophe.
// - Promise verbs: create/add/set/build/write/generate/put/spin/draft (+suffixes,
//   so "creating", "setting up", "drafting" all match).
// - Card nouns: card / session / workout.
// Deliberately NOT matched: plain past tense ("I created your card" — no
// pronoun+contraction form), second/third person ("you should create a habit"),
// and card mentions without a promise verb ("your card is ready").
// NOTE: "I've created your card" DOES match — the caller only fires the guard
// when NO card action succeeded this request, in which case that sentence is a
// falsehood that must be replanned away.
export const CARD_PROMISE_RE =
  /\b(i(?:'|’)?ll|i(?:'|’)?m going to|let me|i can|i(?:'|’)?ve)\s+(create|add|set|build|write|generate|put|spin|draft)\w*\b[^.!?]{0,80}\b(card|session|workout)\b/i;

/** True when the reply text promises a card/session write. Null-safe. */
export function promisesCardWrite(message: unknown): boolean {
  if (typeof message !== "string" || message.length === 0) return false;
  return CARD_PROMISE_RE.test(message);
}
