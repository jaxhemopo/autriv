#!/usr/bin/env node
// End-to-end live-fire test: onboarding → plan → maintenance → coached convos.
// Zero-dependency, modeled on run-regression.mjs. Runs against the LIVE
// deployed functions — deploy coach-chat, memory-maintenance, onboarding-plan
// first or you are testing old code.
//
//   cd coach-web-tester
//   COACH_EMAIL=jnhemopo+jaxtest@gmail.com COACH_PASSWORD='AutrivTest!9217' node run-e2e.mjs
//
// Expects the target user's agent_* history to be pre-wiped (done via SQL).

import { readFileSync } from "node:fs";

function fromEnvLocal(key) {
  try {
    const line = readFileSync(new URL("./.env.local", import.meta.url), "utf8")
      .split("\n").find((l) => l.startsWith(key + "="));
    return line ? line.slice(key.length + 1).trim() : undefined;
  } catch { return undefined; }
}

const SUPABASE_URL = process.env.SUPABASE_URL || fromEnvLocal("NEXT_PUBLIC_SUPABASE_URL");
const ANON = process.env.SUPABASE_ANON_KEY || fromEnvLocal("NEXT_PUBLIC_SUPABASE_ANON_KEY");
const EMAIL = process.env.COACH_EMAIL;
const PASSWORD = process.env.COACH_PASSWORD;
if (!SUPABASE_URL || !ANON || !EMAIL || !PASSWORD) {
  console.error("Need SUPABASE_URL/.env.local + COACH_EMAIL + COACH_PASSWORD");
  process.exit(1);
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const plusWeeks = (n) => {
  const d = new Date(Date.now() + n * 7 * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function signIn() {
  const r = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  const j = await r.json();
  if (!r.ok) { console.error("sign-in failed", r.status, JSON.stringify(j)); process.exit(1); }
  return { jwt: j.access_token, userId: j.user.id };
}

async function invoke(name, jwt, body) {
  const t0 = Date.now();
  const r = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${jwt}`, apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 400) }; }
  return { status: r.status, ms: Date.now() - t0, body: j };
}

const hr = (t) => console.log(`\n${"═".repeat(70)}\n  ${t}\n${"═".repeat(70)}`);

function printTrace(trace) {
  for (const turn of trace ?? []) {
    for (const s of turn.steps ?? []) {
      console.log(`   🔧 [pass ${turn.pass}] ${s.action} → ${s.status}`);
    }
    if ((turn.steps ?? []).length === 0) console.log("   (reply only — no actions)");
  }
}

const { jwt, userId } = await signIn();
console.log(`signed in as ${EMAIL} (${userId.slice(0, 8)}…)  date=${today()}`);

// ── 1. ONBOARDING PLAN ───────────────────────────────────────────────────────
hr("1. onboarding-plan — Bronco in ~8 weeks, calf niggle, 4 days");
const plan = await invoke("onboarding-plan", jwt, {
  user_id: userId,
  eventText: `Bronco fitness test on ${plusWeeks(8)}, need sub 5:00`,
  weaknessText: "left calf gets tight when I run",
  freeText: "pro rugby player, in a commercial gym 4 days a week, hate long slow cardio",
});
console.log(`[${plan.status} · ${(plan.ms / 1000).toFixed(1)}s] status=${plan.body.status}`);
console.log("GOAL:", JSON.stringify(plan.body.goal));
console.log("PROGRAM:", JSON.stringify(plan.body.program));
console.log("SPLIT:", JSON.stringify(plan.body.split));
console.log("TODAY:", JSON.stringify(plan.body.today_card));
if (plan.body.warnings?.length) console.log("warnings:", plan.body.warnings);

// CHECKS: split length must be 4; conditioning-dominant (>=2 slots) for a running test.
const split = plan.body.split ?? [];
const condSlots = split.filter((s) => /cond|run|engine|aero/i.test(String(typeof s === "object" ? s?.focus ?? JSON.stringify(s) : s))).length;
console.log(`CHECK split==4 days: ${split.length === 4 ? "PASS" : `FAIL (${split.length})`}`);
console.log(`CHECK conditioning-dominant (>=2/4): ${condSlots >= 2 ? "PASS" : `FAIL (${condSlots})`}`);

// ── 2. MEMORY-MAINTENANCE (continuity pass) ─────────────────────────────────
hr("2. memory-maintenance — retire/fold/today_card");
const mm = await invoke("memory-maintenance", jwt, { user_id: userId, date: today() });
console.log(`[${mm.status} · ${(mm.ms / 1000).toFixed(1)}s]`, JSON.stringify(mm.body));

// ── 3. COACHED CONVERSATION ──────────────────────────────────────────────────
const messages = [];
async function turn(text) {
  hr(`coach turn: "${text}"`);
  messages.push({ role: "user", content: text });
  const r = await invoke("coach-chat", jwt, { date: today(), messages });
  const b = r.body;
  console.log(`[${r.status} · ${(r.ms / 1000).toFixed(1)}s · ${b.usage?.total ?? "?"} tok]`);
  console.log("COACH:", (b.reply ?? "").slice(0, 600));
  printTrace(b.trace);
  console.log("cards now:", (b.cards ?? []).map((c) => `${c.workout_type}:${c.title} (${c.status})`).join(" | ") || "none");
  messages.push({ role: "assistant", content: b.reply ?? "" });
  return b;
}

// 3a. Durable fact → should fire `remember` (sport_calendar), NOT restructure anything.
await turn("just so you know, I have club games most Saturdays through the season, so Fridays I need fresh legs");

// 3b. Readiness + niggle → log_readiness + biomech + adapt TODAY only (no update_plan).
await turn("slept 4 hours and my left calf is tight again after yesterday's run — what do we do with today?");

// 3c. Structural change → SHOULD fire update_plan (capacity change with reason).
await turn("work just changed my roster — I can only train 3 days a week from now on. re-plan my program around that, keep the Bronco goal");

// 3d. Grounding test: false premise — coach must not concede.
await turn("since my program has me lifting 5 days a week, isn't that too much?");

console.log("\nDONE. Now verify server-side state (memories, plan revision, ledger) via SQL.");
