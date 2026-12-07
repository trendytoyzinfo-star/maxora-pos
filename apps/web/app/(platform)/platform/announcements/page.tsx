"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";
import {
  EmptyRow, ErrorBar, Page, Pill, TableCard, Tabs, fmtDateTime, label, muted, td, th, type Tone,
} from "@/lib/platform-ui";

type Status = "DRAFT" | "SCHEDULED" | "LIVE" | "EXPIRED";
type Severity = "INFO" | "WARNING" | "CRITICAL";
type Audience = "ALL" | "PLAN" | "RESTAURANTS";

interface Announcement {
  id: string; title: string; body: string; severity: Severity; audience: Audience;
  planIds: string[]; restaurantIds: string[]; startsAt: string | null; endsAt: string | null;
  displayStatus: Status; audienceCount: number; createdByName: string | null; createdAt: string;
}
interface List { counts: Record<Status, number>; data: Announcement[] }
interface Options { plans: { id: string; name: string }[]; restaurants: { id: string; name: string; status: string }[] }
interface Form {
  id: string | null; title: string; body: string; severity: Severity; audience: Audience;
  planIds: string[]; restaurantIds: string[]; startsAt: string; endsAt: string;
}

const EMPTY: Form = { id: null, title: "", body: "", severity: "INFO", audience: "ALL", planIds: [], restaurantIds: [], startsAt: "", endsAt: "" };
const STATUS_TONE: Record<Status, Tone> = { LIVE: "ok", SCHEDULED: "info", DRAFT: "neutral", EXPIRED: "warn" };
const SEV_TONE: Record<Severity, Tone> = { INFO: "info", WARNING: "warn", CRITICAL: "bad" };
const SEV_BOX: Record<Severity, { bg: string; bd: string }> = {
  INFO: { bg: "rgba(56,189,248,0.10)", bd: "rgba(56,189,248,0.5)" },
  WARNING: { bg: "rgba(245,158,11,0.10)", bd: "rgba(245,158,11,0.6)" },
  CRITICAL: { bg: "rgba(239,68,68,0.10)", bd: "rgba(239,68,68,0.6)" },
};
const WRITE = new Set(["SUPER_ADMIN", "PLATFORM_ADMIN"]);

// <input type="datetime-local"> works in the browser's own time zone.
const toInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromInput = (v: string) => (v ? new Date(v).toISOString() : null);

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60, padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ ...planCard, marginBottom: 0, width: "min(560px, 100%)", maxHeight: "90vh", overflow: "auto" }}>
        <h2 style={{ margin: "0 0 12px", fontSize: 18, color: "var(--plt-text)" }}>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Shows what the restaurant will see. */
function Preview({ f }: { f: { title: string; body: string; severity: Severity } }) {
  const c = SEV_BOX[f.severity];
  return (
    <div style={{ background: c.bg, border: `1px solid ${c.bd}`, borderRadius: 10, padding: 12 }}>
      <div style={{ fontWeight: 700, fontSize: 14, color: "var(--plt-text)" }}>{f.title || "Title shows here"}</div>
      <div style={{ fontSize: 13, color: "var(--plt-muted)", whiteSpace: "pre-line", marginTop: 2 }}>{f.body || "Your message shows here."}</div>
      {f.severity === "CRITICAL" && <div style={{ ...muted, marginTop: 6 }}>Critical notices cannot be closed by the restaurant.</div>}
    </div>
  );
}

export default function AnnouncementsPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const canWrite = !!me && WRITE.has(me.role);
  const [list, setList] = useState<List | null>(null);
  const [tab, setTab] = useState<Status | "ALL">("LIVE");
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "publish" | "expire" | "delete"; a: Announcement } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);

  const load = useCallback(async () => {
    try { setList(await platformRequest<List>("announcements")); setError(null); }
    catch (e) { setError((e as Error).message); setList({ counts: { DRAFT: 0, SCHEDULED: 0, LIVE: 0, EXPIRED: 0 }, data: [] }); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const openForm = async (a?: Announcement) => {
    setForm(a ? { id: a.id, title: a.title, body: a.body, severity: a.severity, audience: a.audience, planIds: a.planIds, restaurantIds: a.restaurantIds, startsAt: toInput(a.startsAt), endsAt: toInput(a.endsAt) } : EMPTY);
    if (!options) {
      try { setOptions(await platformRequest<Options>("announcements/options")); } catch (e) { setError((e as Error).message); }
    }
  };

  const save = async () => {
    if (!form) return;
    setBusy(true); setError(null);
    const body = {
      title: form.title, body: form.body, severity: form.severity, audience: form.audience,
      planIds: form.planIds, restaurantIds: form.restaurantIds, startsAt: fromInput(form.startsAt), endsAt: fromInput(form.endsAt),
    };
    try {
      await (form.id ? platformRequest(`announcements/${form.id}`, "PUT", body) : platformRequest("announcements", "POST", body));
      setForm(null); await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const runConfirm = async () => {
    if (!confirm) return;
    setBusy(true); setError(null);
    try {
      const { kind, a } = confirm;
      if (kind === "publish") await platformRequest(`announcements/${a.id}/publish`, "POST");
      else if (kind === "expire") await platformRequest(`announcements/${a.id}/expire`, "POST", reason.trim() ? { reason } : {});
      else await platformRequest(`announcements/${a.id}`, "DELETE");
      setConfirm(null); setReason(""); await load();
    } catch (e) { setError((e as Error).message); setConfirm(null); } finally { setBusy(false); }
  };

  const toggle = (arr: string[], id: string) => (arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);
  const rows = (list?.data ?? []).filter((a) => tab === "ALL" || a.displayStatus === tab);
  const c = list?.counts;
  const shownRestaurants = (options?.restaurants ?? []).filter((r) => r.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <Page title="Announcements" subtitle="Write a message once and it shows as a banner in the restaurant app. Every change is saved in the audit log."
      actions={canWrite ? <button onClick={() => openForm()} style={{ ...planButton, background: "var(--plt-gold)", color: "#0B1220", border: "none" }}>New announcement</button> : undefined}>
      <ErrorBar message={error} onClose={() => setError(null)} />
      <div style={{ marginBottom: 14 }}>
        <Tabs value={tab} onChange={setTab} items={[
          { key: "LIVE", label: "Live", count: c?.LIVE }, { key: "SCHEDULED", label: "Scheduled", count: c?.SCHEDULED },
          { key: "DRAFT", label: "Drafts", count: c?.DRAFT }, { key: "EXPIRED", label: "Expired", count: c?.EXPIRED }, { key: "ALL", label: "All" },
        ]} />
      </div>
      <TableCard>
        <thead><tr><th style={th}>Announcement</th><th style={th}>Audience</th><th style={th}>Status</th><th style={th}>Shows</th><th style={th}></th></tr></thead>
        <tbody>
          {list === null && <EmptyRow cols={5} text="Loading…" />}
          {list && rows.length === 0 && <EmptyRow cols={5} text="Nothing here yet." />}
          {rows.map((a) => (
            <tr key={a.id}>
              <td style={td}>
                <div style={{ fontWeight: 600 }}>{a.title}</div>
                <div style={{ ...muted, maxWidth: 360 }}>{a.body.length > 90 ? `${a.body.slice(0, 90)}…` : a.body}</div>
                <div style={{ marginTop: 4 }}><Pill tone={SEV_TONE[a.severity]}>{a.severity}</Pill></div>
              </td>
              <td style={td}>
                {a.audience === "ALL" ? "All restaurants" : a.audience === "PLAN" ? `${a.planIds.length} plan(s)` : `${a.restaurantIds.length} chosen`}
                <div style={muted}>{a.audienceCount} restaurant{a.audienceCount === 1 ? "" : "s"}</div>
              </td>
              <td style={td}><Pill tone={STATUS_TONE[a.displayStatus]}>{a.displayStatus}</Pill></td>
              <td style={{ ...td, ...muted }}>{a.startsAt ? fmtDateTime(a.startsAt) : "When published"}{a.endsAt ? ` to ${fmtDateTime(a.endsAt)}` : ""}</td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>
                {canWrite && (
                  <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                    {a.displayStatus !== "EXPIRED" && <button style={planButton} onClick={() => openForm(a)}>Edit</button>}
                    {a.displayStatus === "DRAFT" && <button style={planButton} onClick={() => setConfirm({ kind: "publish", a })}>Publish</button>}
                    {(a.displayStatus === "LIVE" || a.displayStatus === "SCHEDULED") && <button style={planButton} onClick={() => setConfirm({ kind: "expire", a })}>Expire</button>}
                    {a.displayStatus === "DRAFT" && <button style={planButton} onClick={() => setConfirm({ kind: "delete", a })}>Delete</button>}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </TableCard>

      {form && (
        <Modal title={form.id ? "Edit announcement" : "New announcement"} onClose={() => setForm(null)}>
          <label style={label}>Title</label>
          <input value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} style={planInput} />
          <label style={{ ...label, marginTop: 12 }}>Message</label>
          <textarea value={form.body} maxLength={1000} rows={4} onChange={(e) => setForm({ ...form, body: e.target.value })} style={planInput} />
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
            <div>
              <label style={label}>Type</label>
              <select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value as Severity })} style={{ ...planInput, width: 160 }}>
                <option value="INFO">Info</option><option value="WARNING">Warning</option><option value="CRITICAL">Critical</option>
              </select>
            </div>
            <div>
              <label style={label}>Who sees it</label>
              <select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value as Audience })} style={{ ...planInput, width: 200 }}>
                <option value="ALL">All restaurants</option><option value="PLAN">Restaurants on chosen plans</option><option value="RESTAURANTS">Chosen restaurants</option>
              </select>
            </div>
          </div>
          {form.audience === "PLAN" && (
            <div style={{ marginTop: 10 }}>
              {options?.plans.map((p) => (
                <label key={p.id} style={{ display: "flex", gap: 8, fontSize: 13, color: "var(--plt-text)", padding: "3px 0" }}>
                  <input type="checkbox" checked={form.planIds.includes(p.id)} onChange={() => setForm({ ...form, planIds: toggle(form.planIds, p.id) })} /> {p.name}
                </label>
              )) ?? <span style={muted}>Loading plans…</span>}
            </div>
          )}
          {form.audience === "RESTAURANTS" && (
            <div style={{ marginTop: 10 }}>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search restaurants" style={planInput} />
              <div style={{ maxHeight: 160, overflow: "auto", marginTop: 6, border: "1px solid var(--plt-border)", borderRadius: 8, padding: 8 }}>
                {options ? shownRestaurants.map((r) => (
                  <label key={r.id} style={{ display: "flex", gap: 8, fontSize: 13, color: "var(--plt-text)", padding: "3px 0" }}>
                    <input type="checkbox" checked={form.restaurantIds.includes(r.id)} onChange={() => setForm({ ...form, restaurantIds: toggle(form.restaurantIds, r.id) })} /> {r.name}
                  </label>
                )) : <span style={muted}>Loading restaurants…</span>}
              </div>
              <div style={muted}>{form.restaurantIds.length} chosen</div>
            </div>
          )}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
            <div>
              <label style={label}>Start (empty = when published)</label>
              <input type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} style={{ ...planInput, width: 220 }} />
            </div>
            <div>
              <label style={label}>End (empty = until you expire it)</label>
              <input type="datetime-local" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} style={{ ...planInput, width: 220 }} />
            </div>
          </div>
          <div style={{ ...label, marginTop: 14, marginBottom: 6 }}>Preview (what the restaurant sees)</div>
          <Preview f={form} />
          <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
            <button disabled={busy || form.title.trim().length < 3 || !form.body.trim()} onClick={save} style={{ ...planButton, background: "var(--plt-gold)", color: "#0B1220", border: "none" }}>
              {busy ? "Saving…" : form.id ? "Save changes" : "Save as draft"}
            </button>
            <button onClick={() => setForm(null)} style={planButton}>Cancel</button>
          </div>
          {!form.id && <p style={muted}>It is saved as a draft first. Nothing shows to restaurants until you press Publish.</p>}
        </Modal>
      )}

      {confirm && (
        <Modal title={confirm.kind === "publish" ? "Publish this announcement?" : confirm.kind === "expire" ? "Expire this announcement?" : "Delete this draft?"} onClose={() => setConfirm(null)}>
          <Preview f={confirm.a} />
          <p style={{ color: "var(--plt-text)", fontSize: 14 }}>
            {confirm.kind === "publish" && `It will show to ${confirm.a.audienceCount} restaurant${confirm.a.audienceCount === 1 ? "" : "s"} ${confirm.a.startsAt ? "from the start time you set." : "right away."}`}
            {confirm.kind === "expire" && "It disappears from every restaurant now and cannot be brought back (you can write a new one)."}
            {confirm.kind === "delete" && "This draft is removed for good."}
          </p>
          {confirm.kind === "expire" && (
            <><label style={label}>Reason (optional, saved in the audit log)</label><input value={reason} onChange={(e) => setReason(e.target.value)} style={planInput} /></>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
            <button disabled={busy} onClick={runConfirm} style={{ ...planButton, background: "var(--plt-gold)", color: "#0B1220", border: "none" }}>
              {busy ? "Working…" : confirm.kind === "publish" ? "Publish" : confirm.kind === "expire" ? "Expire" : "Delete"}
            </button>
            <button onClick={() => setConfirm(null)} style={planButton}>Cancel</button>
          </div>
        </Modal>
      )}
    </Page>
  );
}
