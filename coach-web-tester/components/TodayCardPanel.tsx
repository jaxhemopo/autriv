"use client";

import { useEffect, useState } from "react";
import { generateWorkoutCard, getContextPacket, getTodayCard, setCardStatus } from "@/lib/coach";
import type { ContextPacket, Exercise, WorkoutCard } from "@/lib/types";

export default function TodayCardPanel() {
  const [card, setCard] = useState<WorkoutCard | null>(null);
  const [packet, setPacket] = useState<ContextPacket | null>(null);
  const [focus, setFocus] = useState("");
  const [constraints, setConstraints] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [warn, setWarn] = useState<string | null>(null);
  const [showPacket, setShowPacket] = useState(false);

  async function refresh() {
    try {
      setCard(await getTodayCard());
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function loadPacket() {
    setErr(null);
    try {
      setPacket(await getContextPacket());
      setShowPacket(true);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function generate() {
    setBusy(true);
    setErr(null);
    setWarn(null);
    try {
      const res = await generateWorkoutCard(undefined, focus || undefined, constraints || undefined);
      if (res.status === "rejected") {
        setWarn(
          `Safety backstop rejected the card: ${
            res.violations?.map((v) => `${v.exercise} (${v.restriction})`).join(", ") ?? ""
          }. ${res.note ?? ""}`,
        );
      }
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <>
      <div className="card">
        <div className="spread">
          <h2>Today&apos;s card</h2>
          <button className="ghost" onClick={loadPacket}>
            Inspect context packet
          </button>
        </div>
        {err && <div className="banner err">{err}</div>}
        {warn && <div className="banner warn">{warn}</div>}

        {!card && <p className="muted">No card yet for today. Generate one below.</p>}

        {card && (
          <div>
            <div className="spread">
              <h3>{card.title ?? "Untitled session"}</h3>
              <span className="pill active">{card.status}</span>
            </div>
            <div className="muted">{card.workout_type}</div>
            {card.coach_note && (
              <p style={{ marginTop: 8, fontStyle: "italic" }}>“{card.coach_note}”</p>
            )}
            {(card.exercises ?? []).map((ex: Exercise, idx: number) => (
              <div key={idx} className="ex">
                <h3>{ex.name}</h3>
                {ex.prescription && <div className="muted">{ex.prescription}</div>}
              </div>
            ))}
            {card.id && (
              <div className="row" style={{ marginTop: 14 }}>
                <button className="secondary" onClick={() => setCardStatus(card.id!, "done").then(refresh)}>
                  Mark done
                </button>
                <button className="ghost" onClick={() => setCardStatus(card.id!, "skipped").then(refresh)}>
                  Skip
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="card">
        <h2>Generate / regenerate</h2>
        <label>Focus (optional)</label>
        <input value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="lower body, 30 min" />
        <label>Constraints today (optional)</label>
        <input
          value={constraints}
          onChange={(e) => setConstraints(e.target.value)}
          placeholder="only dumbbells, tight hips"
        />
        <div style={{ marginTop: 14 }}>
          <button onClick={generate} disabled={busy}>
            {busy ? "Coaching…" : card ? "Regenerate today's card" : "Generate today's card"}
          </button>
        </div>
        <p className="muted" style={{ marginTop: 10 }}>
          Needs the <code>GEMINI_API_KEY</code> secret on the project. Add an active <b>severe</b> injury, then
          generate, to watch the safety backstop reject + regenerate.
        </p>
      </div>

      {showPacket && packet && (
        <div className="card">
          <div className="spread">
            <h2>Context packet</h2>
            <button className="ghost" onClick={() => setShowPacket(false)}>
              Hide
            </button>
          </div>
          <pre>{JSON.stringify(packet, null, 2)}</pre>
        </div>
      )}
    </>
  );
}
