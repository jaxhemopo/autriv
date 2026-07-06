"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import {
  coachChat,
  finishCard,
  flagExerciseDemo,
  getIsPremium,
  getReadiness,
  getTodayCards,
  logExercise,
  runMaintenance,
  upsertReadiness,
  type ChatTurn,
  type TraceTurn,
} from "@/lib/coach";
import { supabase } from "@/lib/supabase";
import { today, type Exercise, type WorkoutCard } from "@/lib/types";

const GREETING =
  "I'm your coach. Ask me to build today's session, add a mobility block, swap a movement " +
  "(\"no seated calf machine\"), or tell me how you're feeling and I'll adapt the card.";

// Weekly review (replaces the retired Sunday Strategist auto-trigger): the
// coach IS the strategist, but only when the athlete opts in. This is the
// message the Sunday chip sends — one ordinary coach turn.
const WEEKLY_REVIEW_PROMPT =
  "Let's do the weekly review — how did last week actually go, and what's the plan for this week?";

// Approx gemini-2.5-flash rates (USD per 1M tokens) — adjust if pricing changes.
const RATE_IN = 0.3;
const RATE_OUT = 2.5;

const LABELS: Record<string, string> = {
  strength: "Strength",
  mobility: "Mobility",
  "rehab-prehab": "Rehab / Prehab",
  conditioning: "Conditioning",
};
const labelFor = (t?: string | null) =>
  t ? LABELS[t] ?? t.charAt(0).toUpperCase() + t.slice(1) : "Session";

// Dev/eval helper: serialise the whole session to a markdown artifact you can paste
// to a second/third model (Claude, Gemini) for review. Includes the conversation AND
// the current card state (which a screenshot can't carry) + token usage.
const toolBtn: React.CSSProperties = {
  fontSize: 12,
  padding: "4px 10px",
  borderRadius: 8,
  border: "1px solid rgba(255,255,255,0.18)",
  background: "transparent",
  color: "inherit",
  cursor: "pointer",
  opacity: 0.85,
};

// Prescription lines: labelled (Setup/Volume/Execution/Rest). Sizing/contrast comes
// from .presc (small, mono, muted); Volume is the number the athlete acts on, so it
// gets a restrained gold chip to stand out of the block.
const prescLine: React.CSSProperties = { lineHeight: 1.55, marginTop: 2 };
const prescLabel: React.CSSProperties = { fontWeight: 600, color: "#cfcfd4" };
const volumeLine: React.CSSProperties = {
  display: "inline-block",
  margin: "5px 0 3px",
  padding: "2px 8px",
  fontSize: 12,
  fontWeight: 600,
  color: "#d4af37",
  background: "rgba(212,175,55,0.08)",
  border: "1px solid rgba(212,175,55,0.35)",
  borderRadius: 6,
};
const volumeLabel: React.CSSProperties = { fontWeight: 700 };

// Render a decision trace as one line per step: "adapt_card(mode=adjust) → ok".
function fmtTraceArgs(args: Record<string, unknown>): string {
  return Object.entries(args)
    .map(([k, v]) => `${k}=${Array.isArray(v) ? `[${(v as unknown[]).join(", ")}]` : String(v)}`)
    .join(", ");
}
function traceLines(trace?: TraceTurn[]): string[] {
  if (!trace || !trace.length) return [];
  const out: string[] = [];
  for (const t of trace) {
    if (!t.steps.length) { out.push("reply only — no actions"); continue; }
    for (const s of t.steps) {
      const a = fmtTraceArgs(s.args);
      const tag = t.pass > 0 ? ` [re-plan #${t.pass}]` : "";
      out.push(`${s.action}${a ? `(${a})` : ""} → ${s.status}${tag}`);
    }
  }
  return out;
}

type UsageState = { prompt: number; output: number; total: number; last: number };
function buildTranscript(messages: ChatTurn[], cards: WorkoutCard[], usage: UsageState): string {
  const L: string[] = [];
  L.push(`# Autriv Coach — session transcript`);
  L.push(`_exported ${new Date().toISOString()}_`);
  L.push("");
  L.push(`## Conversation`);
  for (const m of messages) {
    if (m.content === GREETING) continue; // static UI greeting, not part of the convo
    L.push(`**${m.role === "user" ? "Athlete" : "Coach"}:** ${m.content}`);
    if (m.role === "assistant") for (const l of traceLines(m.trace)) L.push(`    - ${l}`);
    L.push("");
  }
  L.push(`## Today's cards (current state)`);
  if (!cards.length) L.push("_(none)_");
  for (const c of cards) {
    L.push("");
    L.push(`### ${c.title ?? "Session"} — ${c.workout_type ?? "?"} · ${c.status ?? "?"}`);
    if (c.coach_note) L.push(`> ${c.coach_note}`);
    (c.exercises ?? []).forEach((ex, i) => {
      L.push(`${i + 1}. **${ex.name}**`);
      if (ex.prescription) for (const pl of String(ex.prescription).split("\n")) L.push(`   ${pl}`);
      const lg = (ex.logged ?? {}) as { weight?: string; reps?: string };
      if (lg.weight || lg.reps) L.push(`   _logged: ${lg.weight ?? "?"} × ${lg.reps ?? "?"}_`);
    });
  }
  if (usage.total > 0) {
    L.push("");
    L.push(`## Tokens`);
    L.push(`- last turn: ${usage.last.toLocaleString()}`);
    L.push(`- session total: ${usage.total.toLocaleString()} (prompt ${usage.prompt.toLocaleString()}, output ${usage.output.toLocaleString()})`);
  }
  return L.join("\n");
}

export default function ChatCoach() {
  const [cards, setCards] = useState<WorkoutCard[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatTurn[]>([{ role: "assistant", content: GREETING }]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [usage, setUsage] = useState({ prompt: 0, output: 0, total: 0, last: 0 });
  const [copied, setCopied] = useState(false);
  // T15: daily-cap state. When the budget gate answers instead of the model,
  // the reply renders normally, cards stay interactive, and this banner
  // explains why the coach went quiet (+ upgrade affordance on free tier).
  const [capped, setCapped] = useState(false);
  const [isPremium, setIsPremium] = useState<boolean | null>(null);
  // Sunday weekly-review nudge: shown on Sundays until used or dismissed.
  const [reviewDismissed, setReviewDismissed] = useState(false);
  const feedRef = useRef<HTMLDivElement>(null);

  const isSunday = new Date().getDay() === 0;
  const reviewDone = messages.some((m) => m.role === "user" && m.content === WEEKLY_REVIEW_PROMPT);
  const showReviewChip = isSunday && !reviewDone && !reviewDismissed && !capped;

  useEffect(() => {
    getTodayCards().then((c) => setCards(c)).catch(() => {});
    getIsPremium().then(setIsPremium).catch(() => {});
  }, []);

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    await submit(input.trim());
  }

  async function submit(text: string) {
    if (!text || busy) return;
    setErr(null);
    setInput("");
    const next: ChatTurn[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setBusy(true);
    try {
      const res = await coachChat(next.filter((m) => m.content !== GREETING));
      setMessages([...next, { role: "assistant", content: res.reply, trace: res.trace }]);
      setCapped(res.capped);
      const fresh = res.cards?.length ? res.cards : await getTodayCards();
      setCards(fresh);
      // Pop open the newest card so the change is visible.
      if (fresh.length) setOpenId(fresh[fresh.length - 1].id ?? null);
      setUsage((u) => ({
        prompt: u.prompt + res.usage.prompt,
        output: u.output + res.usage.output,
        total: u.total + res.usage.total,
        last: res.usage.total,
      }));
    } catch (e) {
      setErr((e as Error).message || "Something went wrong.");
      setMessages([...next, { role: "assistant", content: "Sorry — I couldn't process that. Try again?" }]);
    }
    setBusy(false);
  }

  function onLogged(cardId: string, exercises: Exercise[]) {
    setCards((cs) => cs.map((c) => (c.id === cardId ? { ...c, exercises } : c)));
  }

  // Close out a card. Optimistic: 'done' flips the status pill in place (the
  // card stays in the dock until reload); 'skipped' collapses it out, matching
  // getTodayCards' skipped filter. On failure, revert quietly — no alert spam.
  async function onFinish(card: WorkoutCard, status: "done" | "skipped") {
    const prevCards = cards;
    const prevOpenId = openId;
    if (status === "skipped") {
      setCards((cs) => cs.filter((c) => c.id !== card.id));
      setOpenId(null);
    } else {
      setCards((cs) => cs.map((c) => (c.id === card.id ? { ...c, status } : c)));
    }
    try {
      await finishCard(card.id!, status);
      // Fold the finished session into memory right away (fire-and-forget).
      const { data } = await supabase.auth.getUser();
      if (data.user) runMaintenance(data.user.id);
    } catch (e) {
      console.warn("finish card failed:", e);
      setCards(prevCards);
      setOpenId(prevOpenId);
    }
  }

  function downloadChat() {
    const md = buildTranscript(messages, cards, usage);
    const url = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `autriv-chat-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyChat() {
    const md = buildTranscript(messages, cards, usage);
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      downloadChat(); // clipboard blocked (e.g. non-secure context) — fall back to a file
    }
  }

  const openCard = cards.find((c) => c.id === openId) ?? null;
  // Group today's cards by type for the segmented switcher (one segment per type,
  // count badge when a type has more than one card).
  const cardGroups: { type: string; group: WorkoutCard[] }[] = [];
  for (const c of cards) {
    const type = c.workout_type ?? "session";
    const existing = cardGroups.find((g) => g.type === type);
    if (existing) existing.group.push(c);
    else cardGroups.push({ type, group: [c] });
  }

  return (
    <div className="coach">
      {/* Segmented switcher + open card share one sticky zone above the chat */}
      <div className="cardZone">
        {cardGroups.length > 0 && (
          <div className="segBar" role="tablist" aria-label="Today's cards">
            {cardGroups.map(({ type, group }) => {
              const active = openCard != null && (openCard.workout_type ?? "session") === type;
              return (
                <button
                  key={type}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`seg${active ? " active" : ""}`}
                  title={group.map((c) => c.title ?? "Session").join(" · ")}
                  onClick={() => {
                    // Open the first card of this type; if one is already open
                    // and the type has more, cycle to the next.
                    const idx = group.findIndex((c) => c.id === openId);
                    const next = group[(idx + 1) % group.length] ?? group[0];
                    setOpenId(next.id ?? null);
                  }}
                >
                  <span className="segLabel">{labelFor(type)}</span>
                  {group.length > 1 && <span className="segCount">{group.length}</span>}
                </button>
              );
            })}
          </div>
        )}

        <div className={`cardDock ${openCard ? "" : "collapsed"}`}>
          {openCard && (
            <CardView
              card={openCard}
              onHide={() => setOpenId(null)}
              onLogged={onLogged}
              onFinish={(status) => void onFinish(openCard, status)}
            />
          )}
        </div>
      </div>

      {/* Morning Pre-Flight — soft once-a-day readiness check-in, above the feed */}
      <MorningPreFlight />

      <div className="feed" ref={feedRef}>
        {messages.map((m, i) => {
          const lines = m.role === "assistant" ? traceLines(m.trace) : [];
          return (
            <Fragment key={i}>
              <div className={`bubble ${m.role}`}>{m.content}</div>
              {lines.length > 0 && (
                <details className="trace">
                  <summary>Actions ({lines.length})</summary>
                  <div className="traceBody">
                    {lines.map((l, j) => (
                      <div key={j}>{l}</div>
                    ))}
                  </div>
                </details>
              )}
            </Fragment>
          );
        })}
        {busy && <div className="bubble assistant muted">coach is thinking…</div>}
      </div>

      {err && <div className="banner err">{err}</div>}

      {showReviewChip && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 2px" }}>
          <button
            type="button"
            onClick={() => void submit(WEEKLY_REVIEW_PROMPT)}
            disabled={busy}
            style={{
              flex: 1,
              textAlign: "left",
              padding: "10px 14px",
              borderRadius: 10,
              border: "1px solid rgba(212,175,55,0.35)",
              background: "rgba(212,175,55,0.08)",
              color: "inherit",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: 400,
            }}
            title="Review last week and plan the week ahead with your coach"
          >
            <strong>It&apos;s Sunday</strong> — review last week &amp; plan the week ahead?
          </button>
          <button
            type="button"
            onClick={() => setReviewDismissed(true)}
            aria-label="Dismiss weekly review suggestion"
            style={{ ...toolBtn, padding: "8px 10px" }}
          >
            ✕
          </button>
        </div>
      )}

      {capped && (
        <div
          className="banner warn"
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}
        >
          <span>
            Daily coaching limit reached — your cards and plan still work. The chat lane resets tomorrow (UTC).
          </span>
          {isPremium === false && (
            <span
              style={{
                whiteSpace: "nowrap",
                padding: "3px 12px",
                borderRadius: 999,
                fontWeight: 600,
                fontSize: 12,
                color: "#d4af37",
                background: "rgba(212,175,55,0.1)",
                border: "1px solid rgba(212,175,55,0.35)",
              }}
              title="Upgrade in the Autriv app for more daily coaching"
            >
              Upgrade for more daily coaching
            </span>
          )}
        </div>
      )}

      {usage.total > 0 && (
        <div className="tokens">
          {usage.last.toLocaleString()} last · {usage.total.toLocaleString()} session
          <span className="tokCost"> · ~${(usage.prompt / 1e6 * RATE_IN + usage.output / 1e6 * RATE_OUT).toFixed(4)} est</span>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", padding: "4px 2px" }}>
        <button
          type="button"
          onClick={copyChat}
          disabled={messages.length <= 1}
          title="Copy the conversation + current card state as markdown (paste to Claude / Gemini)"
          style={toolBtn}
        >
          {copied ? "Copied" : "Copy chat"}
        </button>
        <button
          type="button"
          onClick={downloadChat}
          disabled={messages.length <= 1}
          title="Download the transcript as a .md file"
          style={toolBtn}
        >
          Download .md
        </button>
      </div>

      <form className="composer" onSubmit={send}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Talk to your coach…"
          disabled={busy}
          autoFocus
        />
        <button type="submit" disabled={busy || !input.trim()}>{busy ? "…" : "Send"}</button>
      </form>
    </div>
  );
}

function CardView({
  card,
  onHide,
  onLogged,
  onFinish,
}: {
  card: WorkoutCard;
  onHide: () => void;
  onLogged: (cardId: string, exercises: Exercise[]) => void;
  onFinish: (status: "done" | "skipped") => void;
}) {
  // Only load-based sessions get weight x reps logging (mobility/rehab don't).
  const loggable = ["strength", "conditioning"].includes((card.workout_type ?? "").toLowerCase());
  const isDone = /done|complete/i.test(card.status ?? "");
  return (
    <div className="card pinned">
      <div className="spread" style={{ alignItems: "flex-start" }}>
        <h3 style={{ margin: 0 }}>{card.title ?? "Session"}</h3>
        <button className="hideBtn" onClick={onHide} aria-label="Hide card">Hide ›</button>
      </div>
      {(card.workout_type || card.status) && (
        <div className="row" style={{ marginTop: 6, gap: 6 }}>
          {card.workout_type && <span className="pill note">{labelFor(card.workout_type)}</span>}
          {card.status && (
            <span className={`pill status ${/done|complete/i.test(card.status) ? "done" : "planned"}`}>
              {card.status}
            </span>
          )}
        </div>
      )}
      {card.coach_note && (
        <p className="muted" style={{ margin: "8px 0 0", fontStyle: "italic" }}>“{card.coach_note}”</p>
      )}
      <ol className="exlist">
        {(card.exercises ?? []).map((ex: Exercise, i: number) => (
          <ExerciseRow key={i} ex={ex} showLog={loggable} onLog={async (logged) => {
            const next = await logExercise(card, i, logged);
            onLogged(card.id!, next as Exercise[]);
          }} />
        ))}
      </ol>
      {/* Close-out footer: the one solid-gold action on the card, plus a quiet
          skip. A done card stays docked with its pill until reload; only skip
          removes it (matching the skipped filter in getTodayCards). */}
      <div className="cardFooter">
        <button
          type="button"
          className="finishBtn"
          disabled={isDone}
          onClick={() => onFinish("done")}
        >
          {isDone ? "Completed ✓" : "Finish workout"}
        </button>
        {!isDone && (
          <button type="button" className="skipBtn" onClick={() => onFinish("skipped")}>
            Skip
          </button>
        )}
      </div>
    </div>
  );
}

// ---- Morning Pre-Flight -----------------------------------------------------
// Soft, once-a-day readiness check-in. Never a popup, never a nag: it renders
// only when today has no readiness_check row (the coach can also log readiness
// from chat, so an existing row — manual OR auto — hides it), Skip hides it for
// the rest of this session, and any query error renders nothing.
let preflightSkippedOn: string | null = null; // module-level same-session skip flag

const PF_SCALE = [1, 2, 3, 4, 5] as const;

function MorningPreFlight() {
  const [phase, setPhase] = useState<"loading" | "form" | "confirm" | "hidden">("loading");
  const [soreness, setSoreness] = useState<number | null>(null);
  const [stiffness, setStiffness] = useState<number | null>(null);
  const [energy, setEnergy] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    if (preflightSkippedOn === today()) {
      setPhase("hidden");
      return;
    }
    getReadiness()
      .then((r) => {
        if (alive) setPhase(r ? "hidden" : "form");
      })
      .catch(() => {
        // Query error → render nothing. The check-in is polish, never a nag.
        if (alive) setPhase("hidden");
      });
    return () => {
      alive = false;
    };
  }, []);

  async function logIt() {
    if (soreness == null || stiffness == null || energy == null || saving) return;
    setSaving(true);
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new Error("not signed in");
      await upsertReadiness(data.user.id, {
        check_date: today(),
        soreness,
        joint_stiffness: stiffness,
        sleep_energy: energy,
        note: note.trim() || null,
      });
      setPhase("confirm");
      setTimeout(() => setPhase("hidden"), 2400); // matches the pfFade animation
    } catch (e) {
      console.warn("readiness pre-flight failed:", e);
      setPhase("hidden"); // fail quietly — never block the chat
    }
    setSaving(false);
  }

  function skip() {
    preflightSkippedOn = today();
    setPhase("hidden");
  }

  if (phase === "hidden" || phase === "loading") return null;

  if (phase === "confirm") {
    return <div className="card preflight pfConfirm">Logged — the coach will factor it in</div>;
  }

  const row = (
    label: string,
    low: string,
    high: string,
    value: number | null,
    set: (n: number) => void,
  ) => (
    <div className="pfRow">
      <span className="pfLabel">{label}</span>
      <span className="pfEnd">{low}</span>
      <div className="pfPips" role="radiogroup" aria-label={label}>
        {PF_SCALE.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            className={`pfPip${value === n ? " sel" : ""}`}
            onClick={() => set(n)}
          >
            {n}
          </button>
        ))}
      </div>
      <span className="pfEnd right">{high}</span>
    </div>
  );

  const ready = soreness != null && stiffness != null && energy != null;

  return (
    <div className="card preflight">
      <h4>How are we feeling today?</h4>
      {row("Soreness", "none", "rough", soreness, setSoreness)}
      {row("Stiffness", "none", "rough", stiffness, setStiffness)}
      {row("Energy", "rough", "great", energy, setEnergy)}
      <input
        className="pfNote"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Anything the coach should know? (optional)"
        maxLength={200}
      />
      <div className="pfActions">
        <button type="button" className="pfLog" disabled={!ready || saving} onClick={() => void logIt()}>
          {saving ? "…" : "Log it"}
        </button>
        <button type="button" className="pfSkip" onClick={skip}>
          Skip
        </button>
      </div>
    </div>
  );
}

// T15: long-press duration for the "Wrong video?" flag on touch devices.
const LONG_PRESS_MS = 550;

function ExerciseRow({ ex, showLog, onLog }: { ex: Exercise; showLog: boolean; onLog: (logged: { weight?: string; reps?: string }) => Promise<void> }) {
  const prev = (ex.logged ?? {}) as { weight?: string; reps?: string };
  const [weight, setWeight] = useState(prev.weight ?? "");
  const [reps, setReps] = useState(prev.reps ?? "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // T15: demo flag state. "idle" → confirm → "flagged" (or silent skip when
  // the catalog row isn't found — flag UI is polish, never critical path).
  const [flagState, setFlagState] = useState<"idle" | "flagged">("idle");
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function flagDemo() {
    if (flagState === "flagged") return;
    if (!window.confirm(`Wrong video for “${ex.name}”? Flag the demo so it gets re-resolved.`)) return;
    const res = await flagExerciseDemo(ex.name);
    if (res === "flagged") setFlagState("flagged");
    // not_found / error: skip silently per spec — no catalog row, no flag UI.
  }

  function pressStart() {
    pressTimer.current = setTimeout(() => void flagDemo(), LONG_PRESS_MS);
  }
  function pressEnd() {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  }

  async function save() {
    setSaving(true);
    try {
      await onLog({ weight, reps });
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } finally {
      setSaving(false);
    }
  }

  return (
    <li>
      <strong
        onContextMenu={(e) => {
          // Right-click = desktop stand-in for long-press.
          if (!ex.video_link) return;
          e.preventDefault();
          void flagDemo();
        }}
        onTouchStart={ex.video_link ? pressStart : undefined}
        onTouchEnd={pressEnd}
        onTouchCancel={pressEnd}
        style={ex.video_link ? { userSelect: "none" } : undefined}
      >
        {ex.name}
      </strong>
      {ex.video_link && (
        <a
          href={ex.video_link}
          target="_blank"
          rel="noopener noreferrer"
          className={`demoChip${flagState === "flagged" ? " flagged" : ""}`}
          title={flagState === "flagged" ? "Demo flagged — thanks" : `Watch a demo of ${ex.name} (long-press / right-click the name to flag a wrong video)`}
        >
          <svg width="8" height="9" viewBox="0 0 8 9" aria-hidden="true">
            <path d="M0 0.5 L8 4.5 L0 8.5 Z" fill="currentColor" />
          </svg>
          {flagState === "flagged" ? "Demo · flagged" : "Demo"}
        </a>
      )}
      {ex.prescription && (
        <div className="presc" style={{ marginTop: 4 }}>
          {String(ex.prescription).split("\n").map((line, i) => {
            const m = line.match(/^\s*([A-Za-z][A-Za-z /-]*?):\s*(.*)$/);
            if (!m) return line.trim() ? <div key={i} className="muted" style={prescLine}>{line}</div> : null;
            const label = m[1].trim();
            const isVolume = /^volume$/i.test(label);
            return (
              <div key={i} style={isVolume ? volumeLine : prescLine}>
                <span style={isVolume ? volumeLabel : prescLabel}>{label}:</span> {m[2]}
              </div>
            );
          })}
        </div>
      )}
      {showLog && (
        <div className="logrow">
          <input className="logIn" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="weight" />
          <span className="logx">×</span>
          <input className="logIn" inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value)} placeholder="reps" />
          <button type="button" className="logSave" onClick={save} disabled={saving}>
            {saving ? "…" : saved ? "✓" : "Log"}
          </button>
        </div>
      )}
    </li>
  );
}
