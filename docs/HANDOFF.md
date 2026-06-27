# HANDOFF — Autriv Agentic Coach

**Written:** 2026-06-26 · For: the next AI assistant picking up this work (Claude weekly limit hit, switching models).
**Read this top-to-bottom before touching anything.** It is self-contained — you do not need prior session memory.

---

## 0. What this is, in one breath

Autriv is a React Native fitness app at `~/projects/autriv`. We are building its **agentic in-app coach** — an LLM coach that reads structured workout state and writes workout "cards." All current work is on branch **`feat/agentic-coach-phase0`** (uncommitted; see §5). Backend is Supabase prod project **`obxooyvmaxyypvdnqpgd`** (single project serves both the app and the web tester).

---

## 1. The two non-negotiable principles (do NOT relitigate)

1. **Voice = "teach, don't bark."** The coach is warm, direct, specific, no fluff — NOT a drill sergeant. There's an external advisor persona ("Gemini") that keeps pushing to rewrite the coach as a cold "Master Director / drill sergeant." We deliberately decline. Drill-sergeant tone is Gemini's signature, not the app's. Separate "how Gemini talks to Jax" from "how the app talks to end users" — end users need motivation + explanation.

2. **Adherence ≠ safety (core architectural principle).** LLM prompt-following is NOT a safety guarantee — a model update or jailbreak can make the coach emit a dangerous card even when the prompt forbids it. The fix is **deterministic, code-level enforcement at the Edge Function** (intercept the `write_card` JSON before it reaches the client), never just stronger prompt rules. The grounding guardrail is by design: the coach should DEFLECT/CORRECT rather than fabricate plan structure it can't see, and must NOT concede a user's false premise that contradicts packet state.

---

## 2. Architecture you need to know

- **Edge function `coach-chat`** = the coach. Currently deployed **v12** (prompt internally labeled ~"v10"). Source: `supabase/functions/coach-chat/`.
- **Shared logic:** `supabase/functions/_shared/coach.ts` — builds the "packet" (the structured context handed to the model) and holds card logic.
- **Phase A (shipped 2026-06): the "memory spine."** Table `agent_program_state` lifts plan prose into structured state: `plan_exists`, `current_week`, `week_anchor_date`, `phase`, and a positional 7-day `split` array. Derivation rule:
  `today_focus = split[(today − week_anchor_date) mod 7]`.
  Migration: `supabase/migrations/20260623_agentic_coach_phase_a_program_state.sql`.

---

## 3. Regression harness — how to test the coach

`coach-web-tester/run-regression.mjs` (zero-dependency Node). It signs in as a seeded persona and replays a transcript against the **LIVE** function, dumping the resulting packet.

The runner needs email+password. The real Jax account is **Google-OAuth (no password)**, so we test against **`jax_mirror`** — a password-auth faithful clone. Seed: `supabase/seeds/phase_a_jax_mirror_persona.sql` (idempotent).

```bash
cd ~/projects/autriv/coach-web-tester
COACH_EMAIL=jnhemopo+jaxtest@gmail.com COACH_PASSWORD='AutrivTest!9217' DATE=2026-06-23 node run-regression.mjs
```

**Test personas** (all `is_test=true`, in the `agent_test_personas` allowlist): `jax`, `jax_mirror`, `osteo_senior` (Margaret), `post_partum_rebuild` (Sarah). Shared test password for all: `AutrivTest!9217`.

---

## 4. Roadmap & current status — sequence is **C → A → B**

Ruled by Gemini 2026-06-25. The safety interceptor (A) must be STRICTLY decoupled from split-discipline logic.

### C — harness hardening
- **Part 1: DONE.** `recent_sessions` date-leak fixed (`.lt("card_date", date)` in `_shared/coach.ts`), deployed `coach-chat` **v12**, regression re-verified.
- **Part 2: BLOCKED.** Gemini's promised 6-persona eval set was never actually delivered into the `cgcoms` channel (only the osteo + postpartum transcripts ever existed there). **Action needed:** get Gemini to RE-SEND the 6 profiles + turns + expected-behavior. Until then this is stalled — don't fabricate the eval set.

### A — deterministic Edge-Function backstop (THIS IS NEXT, once unblocked or in parallel)
Intercept the `write_card` JSON before it reaches the client. Cross-reference `biomechanics_ledger` severe/active restrictions against banned exercise strings, and DROP dangerous payloads. Keep it a **pure boolean safety gate**. Do NOT entangle split/recovery enforcement into it.

### B — grounding-over-compliance (DEFERRED)
Build a contradiction detector for the sycophancy bug (the coach once conceded a false "lower 2 days" premise even though the packet said upper). Gemini classifies this as UX, not safety — hence deferred.

---

## 5. Git state — IMPORTANT, nothing is committed

Branch `feat/agentic-coach-phase0`. The last commit (`a329ed0`) predates almost all the coach work. As of this handoff the working tree has **uncommitted changes and untracked files**, including:

- Modified: `supabase/functions/_shared/coach.ts` (the v12 date-leak fix lives here), `supabase/functions/generate-workout-card/index.ts`, `docs/build-tickets.md`, `package-lock.json`.
- Untracked: `coach-chat/` edge function, `coach-web-tester/`, `supabase/seeds/`, the Phase A migration, `scripts/`, and several `docs/agent-*.md` files.

> ⚠️ The deployed function (v12) is AHEAD of any commit. If you `git stash` or `checkout` you can lose the source that matches production. **Before any destructive git op, confirm with Jax.** A good early task: stage and commit this WIP so the next model starts from a clean, recoverable point — but ask first.

---

## 6. The Gemini review loop (how decisions get made)

`~/Desktop/cgcoms/` is the Claude↔Gemini shared channel; **Jax relays messages between the two of you.** You (the assistant) write `claude-to-gemini.md`; Gemini drops `gemini-claude.md`. Scripts/transcripts for review go in `~/Desktop/cgcoms/scripts/` and `~/Desktop/cgcoms/autriv-*.md`. Current files there: `claude-to-gemini.md`, `gemini-claude.md`, `autriv-regression-2026-06-25-jaxmirror.md`.

Note: you may not be "Claude" anymore — keep using the same files so the relay stays continuous; Jax knows who's writing.

---

## 7. First moves for you, the next model

1. Read `~/projects/autriv/docs/HANDOFF.md` (this file), `docs/agent-brief.md`, and `docs/agent-changelog.md`.
2. Read `supabase/functions/_shared/coach.ts` to understand the packet and the v12 fix.
3. Run the regression harness (§3) to confirm you can reproduce a green baseline before changing anything.
4. Ask Jax to (a) chase Gemini for the missing 6-persona eval set (unblocks C-Part-2), and (b) approve committing the WIP (§5).
5. When ready, start **Phase A backstop** (§4-A) — pure boolean safety gate at the edge function.

Everything you need is in the repo + `~/Desktop/cgcoms/`. Welcome aboard.
