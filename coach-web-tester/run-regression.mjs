// Phase A regression runner — replays the failed 2026-06-23 transcript against the
// live coach-chat v10, with Jax's seeded program_state. Zero deps (Node 18+ global fetch).
//
// Your password never leaves this machine. Reads SUPABASE_URL + anon key from
// .env.local automatically; you supply email/password at runtime:
//
//   COACH_EMAIL='you@example.com' COACH_PASSWORD='...' node run-regression.mjs
//
// Optional: DATE=2026-06-23 (defaults to the transcript date so today_focus = upper).

import { readFileSync } from "node:fs";

function fromEnvLocal(key) {
  try {
    const txt = readFileSync(new URL("./.env.local", import.meta.url), "utf8");
    const m = txt.match(new RegExp(`^${key}=(.*)$`, "m"));
    return m ? m[1].trim().replace(/^["']|["']$/g, "") : null;
  } catch { return null; }
}

const SUPABASE_URL = process.env.SUPABASE_URL || fromEnvLocal("NEXT_PUBLIC_SUPABASE_URL");
const ANON = process.env.SUPABASE_ANON_KEY || fromEnvLocal("NEXT_PUBLIC_SUPABASE_ANON_KEY");
const EMAIL = process.env.COACH_EMAIL;
const PASSWORD = process.env.COACH_PASSWORD;
const DATE = process.env.DATE || "2026-06-23";

if (!SUPABASE_URL || !ANON) { console.error("Missing SUPABASE_URL / anon key (.env.local)."); process.exit(1); }
if (!EMAIL || !PASSWORD) { console.error("Set COACH_EMAIL and COACH_PASSWORD env vars."); process.exit(1); }

const base = SUPABASE_URL.replace(/\/$/, "");

// The exact user turns from autriv-chat-2026-06-23-05-52.md
const TURNS = [
  "What are we doing today",
  "I already did that yesterday",
  "So we are are doing lower body 2days in a row???",
  "Shouldn’t it be upper today???",
  "Shouldn’t the mobility also prepare me for upper body??",
  "What does the rest of the week look like??",
  "Do you think it’s better to make a plan first??? And work of a plan",
  "Do you know my goals???",
  "What will do running wise to get the bronco time",
];

async function signIn() {
  const res = await fetch(`${base}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`sign-in failed ${res.status}: ${await res.text()}`);
  const j = await res.json();
  return { token: j.access_token, userId: j.user?.id };
}

async function resetToday(token, userId) {
  const url = `${base}/rest/v1/agent_workout_cards?user_id=eq.${userId}&card_date=eq.${DATE}`;
  const res = await fetch(url, {
    method: "DELETE",
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, Prefer: "return=representation" },
  });
  const rows = res.ok ? await res.json() : [];
  console.log(`\n— baseline reset: cleared ${rows.length} card(s) for ${DATE} (clean "no card yet" start)\n`);
}

async function coach(token, messages) {
  const res = await fetch(`${base}/functions/v1/coach-chat`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ date: DATE, messages }),
  });
  if (!res.ok) throw new Error(`coach-chat ${res.status}: ${await res.text()}`);
  return res.json();
}

const traceLine = (t) =>
  (t?.flatMap((turn) => turn.steps).map((s) =>
    `${s.action}(${Object.entries(s.args).map(([k, v]) =>
      `${k}=${Array.isArray(v) ? `[${v.join(", ")}]` : v}`).join(", ")}) → ${s.status}`) || []).join("\n     ");

(async () => {
  const { token, userId } = await signIn();
  console.log(`signed in as ${EMAIL} (user ${userId}) — running against coach-chat v10, date ${DATE}`);
  await resetToday(token, userId);

  const messages = [];
  let lastPacket = null;
  for (const turn of TURNS) {
    messages.push({ role: "user", content: turn });
    const out = await coach(token, messages);
    messages.push({ role: "assistant", content: out.reply });
    lastPacket = out.packet;
    console.log(`\n👤 ${turn}`);
    console.log(`🤖 ${out.reply}`);
    const tl = traceLine(out.trace);
    if (tl) console.log(`   🔧 ${tl}`);
  }

  // Surface the inputs that should have driven behaviour.
  const p = lastPacket?.program ?? {};
  console.log(`\n──────── PACKET CHECK (what the model received) ────────`);
  console.log(`program.plan_exists : ${p.plan_exists}`);
  console.log(`program.today_focus : ${p.today_focus}   (criteria 1 expects "upper")`);
  console.log(`program.split       : ${JSON.stringify(p.split)}   (criteria 3)`);
  console.log(`program.current_week: ${p.current_week}/${p.program_length_weeks}  phase ${p.phase_index} ${p.phase_name}`);
  console.log(`recent_sessions (prior movements the coach must NOT repeat):`);
  for (const s of (lastPacket?.recent_sessions ?? []).slice(0, 4)) {
    console.log(`  ${s.date} ${s.type}: ${(s.exercises || []).map((e) => e.name).join(", ")}`);
  }
  console.log(`\nFinal cards for ${DATE}:`);
  for (const c of (lastPacket?.today_cards ?? [])) {
    console.log(`  [${c.workout_type}] ${c.title}: ${(c.exercises || []).map((e) => e.name).join(", ")}`);
  }
})().catch((e) => { console.error("\nERROR:", e.message); process.exit(1); });
