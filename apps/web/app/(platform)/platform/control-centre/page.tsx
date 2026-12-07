"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";
import { ErrorBar, Page, Pill, Tile, Tiles, fmtDay, muted, qs, useDebounced } from "@/lib/platform-ui";

interface R { id: string; name: string; status: string; trialEndsAt: string | null; billingStatus: string }
interface O { id: string; name: string; email: string | null; phone: string | null; isActive: boolean; restaurantId: string; restaurantName: string }
interface Status {
  checkedAt: string;
  db: { ok: boolean; ms: number; error?: string };
  server: { uptimeSeconds: number; node: string; memoryMb: number };
  restaurants: { total: number; active: number; trial: number; suspended: number };
  support: { newTickets: number; urgent: number; liveAccessSessions: number };
  billing: { overdue: number; grace: number };
  liveAnnouncements: number;
}
type Action = { kind: "suspend" | "trial" | "access"; r: R } | null;

const up = (s: number) => (s >= 86400 ? `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h` : s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m`);

export default function ControlCentrePage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [q, setQ] = useState("");
  const term = useDebounced(q);
  const [res, setRes] = useState<{ restaurants: R[]; owners: O[] }>({ restaurants: [], owners: [] });
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [action, setAction] = useState<Action>(null);
  const [reason, setReason] = useState("");
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);

  const loadStatus = useCallback(async () => {
    try { setStatus(await platformRequest<Status>("control-centre/status")); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => {
    if (!me) return;
    void loadStatus();
    const t = setInterval(loadStatus, 30_000);
    return () => clearInterval(t);
  }, [me, loadStatus]);

  const search = useCallback(async () => {
    if (term.trim().length < 2) { setRes({ restaurants: [], owners: [] }); return; }
    try { setRes(await platformRequest(`control-centre/search${qs({ q: term })}`)); } catch (e) { setError((e as Error).message); }
  }, [term]);
  useEffect(() => { if (me) void search(); }, [me, search]);

  const canAct = me?.role === "SUPER_ADMIN" || me?.role === "PLATFORM_ADMIN";

  async function submit() {
    if (!action) return;
    setBusy(true);
    setError(null);
    try {
      const { kind, r } = action;
      if (kind === "suspend") {
        await platformRequest(`restaurants/${r.id}/suspend`, "POST", { reason });
        setNote(`${r.name} is suspended.`);
      } else if (kind === "trial") {
        await platformRequest(`control-centre/restaurants/${r.id}/extend-trial`, "POST", { days, reason });
        setNote(`${r.name}: trial extended by ${days} days.`);
      } else {
        const out = await platformRequest<{ redirectTo: string }>(`restaurants/${r.id}/support-access`, "POST", { reason });
        window.location.assign(out.redirectTo);
        return;
      }
      setAction(null);
      setReason("");
      await Promise.all([search(), loadStatus()]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!me) return null;
  const minReason = action?.kind === "access" ? 10 : action?.kind === "trial" ? 5 : 3;

  return (
    <Page title="Control centre" subtitle="Find a restaurant or owner, then act on it. Every action is audited, exactly as on the Restaurants page.">
      <ErrorBar message={error} onClose={() => setError(null)} />
      {note && <div style={{ ...planCard, padding: 10, marginBottom: 12, fontSize: 13 }}>{note} <button style={{ ...planButton, marginLeft: 8 }} onClick={() => setNote(null)}>Close</button></div>}

      <div style={{ ...planCard, padding: 14, marginBottom: 16 }}>
        <input autoFocus placeholder="Search restaurant name, id, or owner name / phone / email" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...planInput, width: "100%" }} />
        {term.trim().length >= 2 && res.restaurants.length === 0 && res.owners.length === 0 && <div style={{ ...muted, marginTop: 10 }}>Nothing found.</div>}
        {res.restaurants.length > 0 && <div style={{ ...muted, marginTop: 12 }}>Restaurants</div>}
        {res.restaurants.map((r) => (
          <div key={r.id} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", padding: "8px 0", borderTop: "1px solid var(--plt-border)" }}>
            <div style={{ flex: "1 1 220px" }}>
              <Link href={`/platform/restaurants/${r.id}`} style={{ color: "var(--plt-gold)", textDecoration: "none", fontWeight: 600 }}>{r.name}</Link>
              <div style={muted}>
                <Pill tone={r.status === "SUSPENDED" ? "bad" : r.status === "TRIAL" ? "warn" : "ok"}>{r.status.toLowerCase()}</Pill>
                {r.status === "TRIAL" && r.trialEndsAt ? ` trial ends ${fmtDay(r.trialEndsAt)}` : ""}
                {r.billingStatus !== "CURRENT" ? ` · billing ${r.billingStatus.toLowerCase()}` : ""}
              </div>
            </div>
            <Link href={`/platform/restaurants/${r.id}`} style={{ ...planButton, textDecoration: "none" }}>Open</Link>
            {(r.status === "ACTIVE" || r.status === "TRIAL") && <button style={planButton} onClick={() => { setAction({ kind: "access", r }); setReason(""); }}>Support access</button>}
            {canAct && r.status === "TRIAL" && <button style={planButton} onClick={() => { setAction({ kind: "trial", r }); setReason(""); }}>Extend trial</button>}
            {canAct && r.status !== "SUSPENDED" && <button style={{ ...planButton, color: "#ef4444" }} onClick={() => { setAction({ kind: "suspend", r }); setReason(""); }}>Suspend</button>}
          </div>
        ))}
        {res.owners.length > 0 && <div style={{ ...muted, marginTop: 12 }}>Owners</div>}
        {res.owners.map((o) => (
          <div key={o.id} style={{ padding: "8px 0", borderTop: "1px solid var(--plt-border)", fontSize: 13 }}>
            <b>{o.name}</b> {!o.isActive && <Pill tone="bad">Blocked</Pill>}
            <div style={muted}>{[o.phone, o.email].filter(Boolean).join(" · ")} ·{" "}
              <Link href={`/platform/restaurants/${o.restaurantId}`} style={{ color: "var(--plt-gold)", textDecoration: "none" }}>{o.restaurantName}</Link>
            </div>
          </div>
        ))}
        {action && (
          <div style={{ marginTop: 12, padding: 12, border: "1px solid var(--plt-border)", borderRadius: 8, background: "var(--plt-bg)" }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>
              {action.kind === "suspend" ? `Suspend ${action.r.name}?` : action.kind === "trial" ? `Extend trial of ${action.r.name}` : `Open ${action.r.name} in read-only support mode`}
            </div>
            {action.kind === "suspend" && <div style={{ ...muted, marginBottom: 8 }}>Owner and staff are signed out and cannot log in until you reactivate.</div>}
            {action.kind === "trial" && (
              <label style={{ ...muted, display: "block", marginBottom: 8 }}>Days to add (1 to 60)
                <input type="number" min={1} max={60} value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ ...planInput, maxWidth: 100, marginLeft: 8 }} />
              </label>
            )}
            <input placeholder={action.kind === "access" ? "Why do you need access? (at least 10 characters)" : "Reason"} value={reason} onChange={(e) => setReason(e.target.value)} style={{ ...planInput, width: "100%" }} />
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button style={{ ...planButton, color: action.kind === "suspend" ? "#ef4444" : undefined }} disabled={busy || reason.trim().length < minReason} onClick={submit}>
                {action.kind === "suspend" ? "Suspend" : action.kind === "trial" ? "Extend trial" : "Start support access"}
              </button>
              <button style={planButton} onClick={() => setAction(null)}>Cancel</button>
            </div>
          </div>
        )}
      </div>

      <div style={{ fontWeight: 700, margin: "4px 0 10px" }}>System status {status && <span style={muted}> · checked {new Date(status.checkedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })}</span>}</div>
      {status ? (
        <Tiles>
          <Tile label="Database" value={status.db.ok ? "OK" : "DOWN"} hint={status.db.ok ? `${status.db.ms} ms` : status.db.error} />
          <Tile label="Server" value={up(status.server.uptimeSeconds)} hint={`up · ${status.server.memoryMb} MB · node ${status.server.node}`} />
          <Tile label="Restaurants" value={status.restaurants.total} hint={`${status.restaurants.active} active · ${status.restaurants.trial} trial · ${status.restaurants.suspended} suspended`} />
          <Tile label="New tickets" value={status.support.newTickets} hint={`${status.support.urgent} urgent`} />
          <Tile label="Billing overdue" value={status.billing.overdue} hint={`${status.billing.grace} in grace`} />
          <Tile label="Support sessions" value={status.support.liveAccessSessions} hint="open right now" />
          <Tile label="Live announcements" value={status.liveAnnouncements} />
        </Tiles>
      ) : <div style={muted}>Loading…</div>}
    </Page>
  );
}
