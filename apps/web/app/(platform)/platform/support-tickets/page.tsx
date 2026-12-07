"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";
import {
  EmptyRow, ErrorBar, Page, Pager, Pill, TableCard, Tabs, fmtDateTime, label, muted, qs, td, th, useDebounced,
  type RestaurantOption, type Tone,
} from "@/lib/platform-ui";

interface Ticket {
  id: string; number: number; restaurantId: string | null; restaurantName: string | null; subject: string;
  status: string; priority: string; assigneeId: string | null; assigneeName: string | null;
  resolution: string | null; createdAt: string; updatedAt: string;
  requesterName: string | null; source: string;
}
interface Message { id: string; kind: string; body: string; createdAt: string; authorName: string | null; authorType: string }
interface Detail extends Ticket { messages: Message[] }
interface List { total: number; counts: Record<string, number>; rows: Ticket[] }
interface Assignee { id: string; name: string; role: string }

const TAKE = 20;
const PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"];
const prTone: Record<string, Tone> = { LOW: "neutral", NORMAL: "info", HIGH: "warn", URGENT: "bad" };
const stTone: Record<string, Tone> = { OPEN: "warn", PENDING: "info", RESOLVED: "ok" };
type View = "ACTIVE" | "OPEN" | "PENDING" | "RESOLVED" | "ALL";

export default function SupportTicketsPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [view, setView] = useState<View>("ACTIVE");
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState("");
  const [skip, setSkip] = useState(0);
  const [list, setList] = useState<List | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ restaurantId: "", subject: "", message: "", priority: "NORMAL" });
  const [reply, setReply] = useState("");
  const [resolution, setResolution] = useState("");
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useDebounced(search);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);
  useEffect(() => { setSkip(0); }, [q, view, mine]);

  const load = useCallback(async () => {
    try {
      setList(await platformRequest<List>(
        `tickets${qs({ status: view === "ALL" ? "" : view, assignee: mine ? "me" : "", search: q, skip, take: TAKE })}`,
      ));
    } catch (e) { setError((e as Error).message); }
  }, [view, mine, q, skip]);

  const loadDetail = useCallback(async (id: string) => {
    try { setDetail(await platformRequest<Detail>(`tickets/${id}`)); } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => { if (me) void load(); }, [me, load]);
  useEffect(() => { setResolving(false); setResolution(""); if (openId) void loadDetail(openId); else setDetail(null); }, [openId, loadDetail]);
  useEffect(() => {
    if (!me) return;
    void platformRequest<Assignee[]>("tickets/assignees").then(setAssignees).catch(() => undefined);
    void platformRequest<{ data: RestaurantOption[] }>("restaurants?take=200&sort=name").then((r) => setRestaurants(r.data)).catch(() => undefined);
  }, [me]);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await fn(); await load(); if (openId) await loadDetail(openId); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const patch = (body: object) => act(() => platformRequest(`tickets/${openId}`, "PATCH", body));

  async function createTicket(e: React.FormEvent) {
    e.preventDefault();
    await act(async () => {
      const t = await platformRequest<Detail>("tickets", "POST", form);
      setForm({ restaurantId: "", subject: "", message: "", priority: "NORMAL" });
      setCreating(false);
      setOpenId(t.id);
    });
  }

  async function send(kind: "REPLY" | "NOTE") {
    await act(async () => {
      await platformRequest(`tickets/${openId}/messages`, "POST", { kind, body: reply });
      setReply("");
    });
  }

  if (!me) return null;

  return (
    <Page
      title="Support tickets"
      subtitle="Tickets raised by restaurant owners and staff from their Help page appear here. Reply, assign and resolve them. You can also log one yourself when an owner calls."
      actions={<button style={{ ...planButton, color: "var(--plt-gold)" }} onClick={() => setCreating((v) => !v)}>{creating ? "Close form" : "New ticket"}</button>}
    >
      <ErrorBar message={error} onClose={() => setError(null)} />

      {creating && (
        <form onSubmit={createTicket} style={planCard}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
            <label style={label}>Restaurant (optional)
              <select value={form.restaurantId} onChange={(e) => setForm({ ...form, restaurantId: e.target.value })} style={{ ...planInput, marginTop: 4 }}>
                <option value="">Not about one restaurant</option>
                {restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <label style={label}>Priority
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} style={{ ...planInput, marginTop: 4 }}>
                {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
              </select>
            </label>
          </div>
          <label style={{ ...label, marginTop: 12 }}>Subject
            <input required minLength={3} maxLength={120} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} style={{ ...planInput, marginTop: 4 }} />
          </label>
          <label style={{ ...label, marginTop: 12 }}>What happened?
            <textarea required rows={4} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} style={{ ...planInput, marginTop: 4, resize: "vertical" }} />
          </label>
          <button type="submit" disabled={busy} style={{ ...planButton, color: "var(--plt-gold)", marginTop: 12 }}>Create ticket</button>
        </form>
      )}

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14, alignItems: "center" }}>
        <input placeholder="Search subject, restaurant or ticket number" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...planInput, maxWidth: 320 }} />
        <Tabs<View>
          value={view}
          onChange={setView}
          items={[
            { key: "ACTIVE", label: "Not resolved" },
            { key: "OPEN", label: "New", count: list?.counts.OPEN },
            { key: "PENDING", label: "Pending", count: list?.counts.PENDING },
            { key: "RESOLVED", label: "Resolved", count: list?.counts.RESOLVED },
            { key: "ALL", label: "All" },
          ]}
        />
        <label style={{ ...muted, display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Assigned to me
        </label>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: openId ? "minmax(0,1fr) minmax(0,1fr)" : "minmax(0,1fr)", gap: 16, alignItems: "start" }}>
        <div>
          <TableCard>
            <thead><tr><th style={th}>#</th><th style={th}>Subject</th><th style={th}>Priority</th><th style={th}>Status</th><th style={th}>Assignee</th></tr></thead>
            <tbody>
              {!list ? <EmptyRow cols={5} text="Loading…" /> : list.rows.length === 0 ? <EmptyRow cols={5} text="No tickets here." /> :
                list.rows.map((t) => (
                  <tr key={t.id} onClick={() => setOpenId(t.id)} style={{ cursor: "pointer", background: openId === t.id ? "var(--plt-gold-dim)" : undefined }}>
                    <td style={td}>{t.number}</td>
                    <td style={td}><div style={{ fontWeight: 600 }}>{t.subject}</div><div style={muted}>{t.restaurantName ?? "General"} · {t.source === "RESTAURANT" ? `from ${t.requesterName ?? "restaurant"}` : "logged by team"} · {fmtDateTime(t.updatedAt)}</div></td>
                    <td style={td}><Pill tone={prTone[t.priority] ?? "neutral"}>{t.priority}</Pill></td>
                    <td style={td}><Pill tone={stTone[t.status] ?? "neutral"}>{t.status}</Pill></td>
                    <td style={td}>{t.assigneeName ?? <span style={muted}>Unassigned</span>}</td>
                  </tr>
                ))}
            </tbody>
          </TableCard>
          {list && <Pager total={list.total} skip={skip} take={TAKE} onChange={setSkip} />}
        </div>

        {openId && (
          <div style={{ ...planCard, marginBottom: 0 }}>
            {!detail ? <div style={muted}>Loading…</div> : (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: "var(--plt-text)" }}>#{detail.number} {detail.subject}</div>
                    <div style={muted}>
                      {detail.restaurantId
                        ? <Link href={`/platform/restaurants/${detail.restaurantId}`} style={{ color: "var(--plt-gold)", textDecoration: "none" }}>{detail.restaurantName}</Link>
                        : "General"} · {detail.source === "RESTAURANT" ? `raised by ${detail.requesterName ?? "restaurant staff"}` : "logged by our team"} · opened {fmtDateTime(detail.createdAt)}
                    </div>
                  </div>
                  <button style={planButton} onClick={() => setOpenId(null)}>Close</button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, margin: "14px 0" }}>
                  <label style={label}>Status
                    <select value={detail.status} disabled={busy}
                      onChange={(e) => e.target.value === "RESOLVED" ? setResolving(true) : patch({ status: e.target.value })}
                      style={{ ...planInput, marginTop: 4 }}>
                      <option value="OPEN">Open</option><option value="PENDING">Pending</option><option value="RESOLVED">Resolved</option>
                    </select>
                  </label>
                  <label style={label}>Priority
                    <select value={detail.priority} disabled={busy} onChange={(e) => patch({ priority: e.target.value })} style={{ ...planInput, marginTop: 4 }}>
                      {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
                    </select>
                  </label>
                  <label style={label}>Assignee
                    <select value={detail.assigneeId ?? ""} disabled={busy} onChange={(e) => patch({ assigneeId: e.target.value })} style={{ ...planInput, marginTop: 4 }}>
                      <option value="">Unassigned</option>
                      {assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </label>
                </div>

                {resolving && detail.status !== "RESOLVED" && (
                  <div style={{ background: "var(--plt-bg)", border: "1px solid var(--plt-border)", borderRadius: 8, padding: 12, marginBottom: 12 }}>
                    <label style={label}>What was done to fix it?
                      <textarea rows={2} value={resolution} onChange={(e) => setResolution(e.target.value)} style={{ ...planInput, marginTop: 4 }} />
                    </label>
                    <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                      <button style={{ ...planButton, color: "var(--plt-gold)" }} disabled={busy || resolution.trim().length < 3}
                        onClick={async () => { await patch({ status: "RESOLVED", resolution: resolution.trim() }); setResolution(""); setResolving(false); }}>Resolve ticket</button>
                      <button style={planButton} onClick={() => { setResolution(""); setResolving(false); }}>Cancel</button>
                    </div>
                  </div>
                )}
                {detail.status === "RESOLVED" && detail.resolution && (
                  <div style={{ ...muted, marginBottom: 12 }}>Resolution: <span style={{ color: "var(--plt-text)" }}>{detail.resolution}</span></div>
                )}

                <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 320, overflowY: "auto", marginBottom: 12 }}>
                  {detail.messages.map((m) => (
                    <div key={m.id} style={{ background: m.kind === "NOTE" ? "rgba(245,158,11,0.10)" : m.authorType === "RESTAURANT" ? "var(--plt-gold-dim)" : "var(--plt-bg)", border: "1px solid var(--plt-border)", borderRadius: 8, padding: 10 }}>
                      <div style={muted}>
                        {m.authorName ?? "System"} · {fmtDateTime(m.createdAt)}{" "}
                        {m.kind === "NOTE" ? <Pill tone="warn">Internal note</Pill> : m.authorType === "RESTAURANT" ? <Pill tone="info">Restaurant</Pill> : <Pill tone="ok">Sent to restaurant</Pill>}
                      </div>
                      <div style={{ whiteSpace: "pre-wrap", fontSize: 13, color: "var(--plt-text)", marginTop: 4 }}>{m.body}</div>
                    </div>
                  ))}
                </div>

                <textarea rows={3} placeholder="Write a reply to the restaurant, or an internal note" value={reply} onChange={(e) => setReply(e.target.value)} style={{ ...planInput, resize: "vertical" }} />
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <button style={planButton} disabled={busy || !reply.trim()} onClick={() => send("REPLY")}>Reply to restaurant</button>
                  <button style={planButton} disabled={busy || !reply.trim()} onClick={() => send("NOTE")}>Add internal note</button>
                </div>
                <div style={{ ...muted, marginTop: 8 }}>A reply is shown to the restaurant on its Help page. An internal note stays with your team only.</div>
              </>
            )}
          </div>
        )}
      </div>
    </Page>
  );
}
