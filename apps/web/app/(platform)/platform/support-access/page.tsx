"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";

interface RestaurantOption {
  id: string;
  name: string;
  status: string;
}

interface SupportSession {
  id: string;
  platformUserId: string;
  adminName: string | null;
  adminEmail: string | null;
  restaurantName: string | null;
  reason: string;
  startedAt: string;
  expiresAt: string;
  endedAt: string | null;
  endedReason: string | null;
  status: "ACTIVE" | "ENDED" | "EXPIRED";
}

const IST = { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" } as const;
const fmt = (iso: string) => new Date(iso).toLocaleString("en-IN", IST);
const STARTABLE = new Set(["ACTIVE", "TRIAL"]);

export default function SupportAccessPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([]);
  const [sessions, setSessions] = useState<SupportSession[] | null>(null);
  const [restaurantId, setRestaurantId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);

  const load = useCallback(async () => {
    try {
      const [list, rest] = await Promise.all([
        platformRequest<SupportSession[]>("support-access"),
        platformRequest<{ data: RestaurantOption[] }>("restaurants?take=200&sort=name"),
      ]);
      setSessions(list);
      setRestaurants(rest.data.filter((r) => STARTABLE.has(r.status)));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => { if (me) void load(); }, [me, load]);

  // The support session runs in its own tab. When you come back to this one,
  // refresh the list so a session that was exited or expired shows as ended.
  useEffect(() => {
    if (!me) return;
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [me, load]);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    // Open the tab right now, on the click, so the browser does not block it
    // as a popup. It is pointed at the restaurant once the session exists.
    const tab = window.open("", "_blank");
    try {
      const out = await platformRequest<{ redirectTo: string }>(
        `restaurants/${restaurantId}/support-access`,
        "POST",
        { reason },
      );
      if (tab) {
        tab.location.href = out.redirectTo;
        setReason("");
        setRestaurantId("");
        setBusy(false);
        await load();
      } else {
        // Popup blocked: fall back to this tab.
        window.location.href = out.redirectTo;
      }
    } catch (err) {
      tab?.close();
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function end(id: string) {
    setError(null);
    try {
      await platformRequest(`support-access/${id}/end`, "POST");
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!me) return null;
  const canStart = ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT_AGENT"].includes(me.role);
  const canEndAny = me.role === "SUPER_ADMIN" || me.role === "PLATFORM_ADMIN";

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", padding: 24 }}>
      <h1 style={{ margin: "0 0 6px", fontSize: 22, fontWeight: 700, color: "var(--plt-text)" }}>Support access</h1>
      <p style={{ margin: "0 0 20px", fontSize: 13, color: "var(--plt-muted)" }}>
        Open a restaurant&apos;s app in a new tab to help its owner. Access is read-only, lasts 30 minutes,
        needs a reason, and every start and end is recorded in the audit log.
      </p>

      {error && <div style={{ color: "#ef4444", fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {canStart && (
        <form onSubmit={start} style={planCard}>
          <label style={{ fontSize: 12, color: "var(--plt-muted)", display: "block" }}>
            Restaurant (active or trial)
            <select
              required
              value={restaurantId}
              onChange={(e) => setRestaurantId(e.target.value)}
              style={{ ...planInput, marginTop: 4 }}
            >
              <option value="">Select a restaurant…</option>
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: 12, color: "var(--plt-muted)", display: "block", marginTop: 12 }}>
            Reason (10 to 500 characters)
            <textarea
              required
              minLength={10}
              maxLength={500}
              rows={3}
              value={reason}
              placeholder="e.g. Owner reports the bill printer is not working"
              onChange={(e) => setReason(e.target.value)}
              style={{ ...planInput, marginTop: 4, resize: "vertical" }}
            />
          </label>
          <button
            type="submit"
            disabled={busy || !restaurantId || reason.trim().length < 10}
            style={{ ...planButton, color: "var(--plt-gold)", marginTop: 16 }}
          >
            {busy ? "Opening…" : "Start read-only support access"}
          </button>
        </form>
      )}

      <h2 style={{ fontSize: 15, fontWeight: 700, color: "var(--plt-text)", margin: "8px 0 12px" }}>Recent sessions</h2>
      {sessions === null ? (
        <div style={{ color: "var(--plt-muted)", fontSize: 13 }}>Loading…</div>
      ) : sessions.length === 0 ? (
        <div style={{ ...planCard, color: "var(--plt-muted)", fontSize: 13 }}>No support sessions yet.</div>
      ) : (
        sessions.map((s) => (
          <div key={s.id} style={{ ...planCard, padding: 16, marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--plt-text)" }}>
                  {s.restaurantName ?? "Unknown restaurant"}
                </div>
                <div style={{ fontSize: 12, color: "var(--plt-muted)", marginTop: 2 }}>
                  {s.adminName ?? s.adminEmail ?? "—"} · {fmt(s.startedAt)} IST ·{" "}
                  <span style={{ color: s.status === "ACTIVE" ? "var(--plt-gold)" : "var(--plt-muted)", fontWeight: 600 }}>
                    {s.status === "ACTIVE" ? `ACTIVE until ${fmt(s.expiresAt)}` : s.status}
                  </span>
                </div>
                <div style={{ fontSize: 13, color: "var(--plt-text)", marginTop: 6 }}>{s.reason}</div>
              </div>
              {s.status === "ACTIVE" && (canEndAny || s.platformUserId === me.id) && (
                <button onClick={() => end(s.id)} style={{ ...planButton, alignSelf: "flex-start" }}>
                  End now
                </button>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
