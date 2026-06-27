"use client";

import { useEffect, useState } from "react";
import { addInjury, listInjuries, resolveInjury } from "@/lib/coach";
import type { Injury, RestrictionType, Severity } from "@/lib/types";
import { RESTRICTION_OPTIONS } from "@/lib/types";

export default function InjuriesPanel({ userId }: { userId: string }) {
  const [injuries, setInjuries] = useState<Injury[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [bodyPart, setBodyPart] = useState("");
  const [description, setDescription] = useState("");
  const [tactical, setTactical] = useState("");
  const [severity, setSeverity] = useState<Severity>("active");
  const [restriction, setRestriction] = useState<RestrictionType>(null);

  async function refresh() {
    try {
      setInjuries(await listInjuries());
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!bodyPart || !description) return setErr("Body part and description are required.");
    setBusy(true);
    setErr(null);
    try {
      await addInjury(userId, {
        body_part: bodyPart,
        description,
        tactical_adjustment: tactical || null,
        severity,
        restriction_type: severity === "severe" ? restriction : null,
      });
      setBodyPart("");
      setDescription("");
      setTactical("");
      setSeverity("active");
      setRestriction(null);
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <>
      <div className="card">
        <h2>Active injuries / restrictions</h2>
        {err && <div className="banner err">{err}</div>}
        {injuries.length === 0 && <p className="muted">None active. Add one below to feed the coach&apos;s safety input.</p>}
        {injuries.map((i) => (
          <div key={i.id} className="ex spread">
            <div>
              <h3>
                {i.body_part} <span className={`pill ${i.severity}`}>{i.severity}</span>
              </h3>
              <div className="muted">{i.description}</div>
              {i.restriction_type && <div className="muted">⛔ {i.restriction_type}</div>}
              {i.tactical_adjustment && <div className="muted">↳ {i.tactical_adjustment}</div>}
            </div>
            <button className="ghost" onClick={() => resolveInjury(i.id).then(refresh)}>
              Resolve
            </button>
          </div>
        ))}
      </div>

      <form className="card" onSubmit={submit}>
        <h2>Add injury card</h2>
        <label>Body part</label>
        <input value={bodyPart} onChange={(e) => setBodyPart(e.target.value)} placeholder="left shoulder" />
        <label>Description (the model reads this)</label>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="capsule restricted, painful overhead"
        />
        <label>Tactical adjustment (optional)</label>
        <input
          value={tactical}
          onChange={(e) => setTactical(e.target.value)}
          placeholder="neutral-grip pressing only"
        />
        <label>Severity</label>
        <select value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
          <option value="note">note — context only</option>
          <option value="active">active — the model adapts</option>
          <option value="severe">severe — deterministic backstop enforces</option>
        </select>
        {severity === "severe" && (
          <>
            <label>Restriction type (what the backstop blocks)</label>
            <select
              value={restriction ?? ""}
              onChange={(e) => setRestriction((e.target.value || null) as RestrictionType)}
            >
              <option value="">— select —</option>
              {RESTRICTION_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <p className="muted" style={{ marginTop: 6 }}>
              Severe + a restriction type is what makes the safety net actually reject unsafe cards.
            </p>
          </>
        )}
        <div style={{ marginTop: 16 }}>
          <button type="submit" disabled={busy}>
            {busy ? "..." : "Add injury"}
          </button>
        </div>
      </form>
    </>
  );
}
