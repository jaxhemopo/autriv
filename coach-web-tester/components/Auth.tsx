"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";

export default function Auth() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function signInPassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setMsg(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setErr(error.message);
    setBusy(false);
  }

  async function magicLink() {
    if (!email) return setErr("Enter your email first.");
    setBusy(true);
    setErr(null);
    setMsg(null);
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin },
    });
    if (error) setErr(error.message);
    else setMsg("Magic link sent — check your email, open it in this browser.");
    setBusy(false);
  }

  return (
    <main>
      <h1>Autriv Coach — Tester</h1>
      <p className="muted">Sign in with your real Autriv account to test the coach against your own data.</p>
      <form className="card" onSubmit={signInPassword}>
        <h2>Sign in</h2>
        {err && <div className="banner err">{err}</div>}
        {msg && <div className="banner ok">{msg}</div>}
        <label>Email</label>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <label>Password</label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
        <div className="row" style={{ marginTop: 16 }}>
          <button type="submit" disabled={busy}>
            {busy ? "..." : "Sign in"}
          </button>
          <button type="button" className="secondary" onClick={magicLink} disabled={busy}>
            Email me a magic link
          </button>
        </div>
        <p className="muted" style={{ marginTop: 12 }}>
          No password set on your account? Use the magic link.
        </p>
      </form>
    </main>
  );
}
