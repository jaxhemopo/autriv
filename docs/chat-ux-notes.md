# Chat Coach — Entry UX Notes (spitball, not yet built)

Captured from a design conversation. Sequenced AFTER the engine is solid (resolver 0.4 →
prove adapt/audible). Do not bolt entry-point polish onto a stubbed engine.

## The problem
A cold, empty chat box makes the athlete do the work the coach should be doing. Worse for a
*coach* product than a generic chatbot.

## 1. Proactive greeting on open (highest impact, smallest lift)
The agent currently only speaks when spoken to (it injects `"Hey coach."` if there's no
message). Instead, on open the coach speaks first, using context it already assembles
(today's card, readiness, injuries):
> "Morning. You've got a strength session queued. How'd you sleep?"
This removes most of the "what do I even say" friction.

## 2. Static cold-open chips
Before any model turn there's nothing to generate from, so the first chips MUST be static.
The set:

1. **Start today's workout** — primary; give it visual weight.
   - State-aware *label* without a model call: card exists today → "Start today's workout";
     none → "Plan today's session". Deterministic from the packet, still "static".
2. **Warm-up / mobility** — maps to `write_card` type `"mobility"`. Means "give me a
   mobility/warm-up session"; let the coach ask which if ambiguous.
3. **Log my food** — *deep-link* to the existing food pipeline for now (see §Food).

## The chip principle (the rule that killed "How I'm feeling")
A chip must carry a **payload**, not just open a **topic**. "Only got 30 min" is a complete
message the agent can act on. "How I'm feeling" is just a subject line — tapping it forces the
coach to ask "how?" and the user types anyway: a wasted round-trip and wasted tokens. If a tap
doesn't complete a thought or fire an action, it shouldn't be a chip.

## Division of labor
- **Chips** = discrete, high-frequency *actions* (start, swap, mobility) — tap targets.
- **Voice / text** = freeform *state* ("slept 5 hours, knee's cranky") — what chips are bad at.

## Voice input (fairly high priority)
Voice-to-text actually *shrinks* how many chips are needed: chips are training wheels for the
"don't want to type" cold start; voice removes that friction for exactly the freeform
readiness/niggle input. They solve the same problem from opposite ends.

## 3. Dynamic per-turn chips (later — near-free in this architecture)
The agent already returns structured JSON `{ action, args, message }`. Add one optional field:
```
{ "action": "...", "message": "...", "suggestions": ["Slept great", "Rough night", "Let's go"] }
```
No extra round-trip, no extra latency — the model already has full context, so the chips are
sharp and follow what it just said. Render as chips; empty `suggestions` → show nothing.
Guardrails: max 3; never replace the text box; action chips send immediately, detail chips
("Swap my ___ for ___") pre-fill.

## Food: deep-link now, hybrid later
The coach agent (`coach-chat`) has **no food action** — food lives in the separate, mature
pipeline (`openai-vision` photo→calories, `openai-chat` Strategist).
- **Now:** the food chip is a deep-link to the existing logger. No new agent surface.
- **Later (Phase 2):** the coach *detects* food intent and calls the existing vision pipeline
  as a tool — keep the dialed-in food UX, just invocable from chat. Don't rebuild food
  logging inside the agent; let the agent *call* it.

## Build order
Engine first (resolver 0.4 → prove adapt/audible end-to-end) → then greeting + static chips +
voice → dynamic `suggestions` chips → food-hybrid last.
