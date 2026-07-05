"use client";

import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import Auth from "@/components/Auth";
import ChatCoach from "@/components/ChatCoach";
import InjuriesPanel from "@/components/InjuriesPanel";
import ReadinessPanel from "@/components/ReadinessPanel";

export default function Page() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [showData, setShowData] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  if (!ready) return <main><p className="muted">Loading…</p></main>;
  if (!session) return <Auth />;

  const userId = session.user.id;

  return (
    <main>
      <header className="topbar">
        <span className="brand">Autriv Coach</span>
        <div className="row">
          <span className="muted" style={{ fontSize: 12 }}>{session.user.email}</span>
          <button className="ghost" onClick={() => setShowData((v) => !v)}>
            {showData ? "Hide data" : "Data"}
          </button>
          <button className="ghost" onClick={() => supabase.auth.signOut()}>
            Sign out
          </button>
        </div>
      </header>

      {/* Inspection panels — collapsed by default; the coach is the main interface */}
      {showData && (
        <div style={{ marginBottom: 16 }}>
          <ReadinessPanel userId={userId} />
          <InjuriesPanel userId={userId} />
        </div>
      )}

      <ChatCoach />
    </main>
  );
}
