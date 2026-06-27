"use client";

import { useEffect, useState } from "react";
import { getReadiness, upsertReadiness } from "@/lib/coach";
import { today } from "@/lib/types";

const SCALES: { key: "soreness" | "joint_stiffness" | "sleep_energy"; label: string; hint: string }[] = [
  { key: "soreness", label: "Soreness", hint: "1 = none · 5 = wrecked" },
  { key: "joint_stiffness", label: "Joint stiffness", hint: "1 = loose · 5 = locked up" },
  { key: "sleep_energy", label: "Sleep / energy", hint: "1 = exhausted · 5 = fresh" },
];

export default function ReadinessPanel({ userId }: { userId: string }) {
  const [vals, setVals] = useState<Record<string, number | null>>({
    soreness: null,
    joint_stiffness: null,
    sleep_energy: null,
  });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    getReadiness()
      .then((r) => {
        if (r) {
          setVals({ soreness: r.soreness, joint_stiffness: r.joint_stiffness, sleep_energy: r.sleep_energy });
          setNote(r.note ?? "");
          setSaved(true);
        }
      })
      .catch((e) => setErr((e as Error).message));
  }, []);

  async function save() {
    setBusy(true);
    setErr(null);
    try {
      await upsertReadiness(userId, {
        check_date: today(),
        soreness: vals.soreness,
        joint_stiffness: vals.joint_stiffness,
        sleep_energy: vals.sleep_energy,
        note: note || null,
      });
      setSaved(true);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="card">
      <h2>Morning pre-flight — {today()}</h2>
      {err && <div className="banner err">{err}</div>}
      {saved && <div className="banner ok">Saved. This feeds today&apos;s generation.</div>}
      {SCALES.map((s) => (
        <div key={s.key} style={{ marginBottom: 14 }}>
          <label>
            {s.label} <span className="muted">— {s.hint}</span>
          </label>
          <div className="scale">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                className={vals[s.key] === n ? "sel" : ""}
                onClick={() => {
                  setVals((v) => ({ ...v, [s.key]: n }));
                  setSaved(false);
                }}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ))}
      <label>Note (optional)</label>
      <textarea
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
          setSaved(false);
        }}
        placeholder="left calf tight"
      />
      <div style={{ marginTop: 14 }}>
        <button onClick={save} disabled={busy}>
          {busy ? "..." : "Save readiness"}
        </button>
      </div>
    </div>
  );
}
