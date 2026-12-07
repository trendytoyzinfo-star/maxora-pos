"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";
import { ErrorBar, Page, Pager, Pill, Tabs, fmtDay, label, muted, qs, useDebounced, type RestaurantOption, type Tone } from "@/lib/platform-ui";

interface Item {
  id: string; restaurantId: string | null; restaurantName: string | null; type: string; rating: number | null;
  message: string; status: string; ticketId: string | null; createdAt: string;
  senderName: string | null; source: string; reply: string | null; repliedAt: string | null;
}
interface List { total: number; counts: Record<string, number>; rows: Item[] }

const TAKE = 20;
const TYPES = ["IDEA", "BUG", "PRAISE", "OTHER"];
const STATUSES = ["NEW", "PLANNED", "DONE", "DISMISSED"];
const tyTone: Record<string, Tone> = { IDEA: "info", BUG: "bad", PRAISE: "ok", OTHER: "neutral" };
type StatusFilter = "ALL" | "NEW" | "PLANNED" | "DONE" | "DISMISSED";

export default function FeedbackPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [status, setStatus] = useState<StatusFilter>("NEW");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [skip, setSkip] = useState(0);
  const [list, setList] = useState<List | null>(null);
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ restaurantId: "", type: "IDEA", rating: "", message: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [replying, setReplying] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const q = useDebounced(search);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);
  useEffect(() => { setSkip(0); }, [q, status, type]);

  const load = useCallback(async () => {
    try {
      setList(await platformRequest<List>(`feedback${qs({ status: status === "ALL" ? "" : status, type, search: q, skip, take: TAKE })}`));
    } catch (e) { setError((e as Error).message); }
  }, [status, type, q, skip]);

  useEffect(() => { if (me) void load(); }, [me, load]);
  useEffect(() => {
    if (me) void platformRequest<{ data: RestaurantOption[] }>("restaurants?take=200&sort=name").then((r) => setRestaurants(r.data)).catch(() => undefined);
  }, [me]);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void act(async () => {
      await platformRequest("feedback", "POST", { ...form, rating: form.rating === "" ? null : Number(form.rating) });
      setForm({ restaurantId: "", type: "IDEA", rating: "", message: "" });
      setAdding(false);
    });
  };

  if (!me) return null;

  return (
    <Page
      title="Feedback"
      subtitle="Ideas, bugs and praise sent by restaurant owners and staff. Reply to them (they see it on their Help page), mark what is planned, and turn a bug into a ticket."
      actions={<button style={{ ...planButton, color: "var(--plt-gold)" }} onClick={() => setAdding((v) => !v)}>{adding ? "Close form" : "Log feedback"}</button>}
    >
      <ErrorBar message={error} onClose={() => setError(null)} />
      {adding && (
        <form onSubmit={submit} style={planCard}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
            <label style={label}>Restaurant (optional)
              <select value={form.restaurantId} onChange={(e) => setForm({ ...form, restaurantId: e.target.value })} style={{ ...planInput, marginTop: 4 }}>
                <option value="">Not about one restaurant</option>
                {restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <label style={label}>Type
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} style={{ ...planInput, marginTop: 4 }}>
                {TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <label style={label}>Rating (optional)
              <select value={form.rating} onChange={(e) => setForm({ ...form, rating: e.target.value })} style={{ ...planInput, marginTop: 4 }}>
                <option value="">No rating</option>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} star{n > 1 ? "s" : ""}</option>)}
              </select>
            </label>
          </div>
          <label style={{ ...label, marginTop: 12 }}>What did they say?
            <textarea required rows={3} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} style={{ ...planInput, marginTop: 4, resize: "vertical" }} />
          </label>
          <button type="submit" disabled={busy} style={{ ...planButton, color: "var(--plt-gold)", marginTop: 12 }}>Save feedback</button>
        </form>
      )}

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14, alignItems: "center" }}>
        <input placeholder="Search message or restaurant" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...planInput, maxWidth: 280 }} />
        <select value={type} onChange={(e) => setType(e.target.value)} style={{ ...planInput, width: "auto" }}>
          <option value="">All types</option>
          {TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
        <Tabs<StatusFilter>
          value={status}
          onChange={setStatus}
          items={[
            { key: "NEW", label: "New", count: list?.counts.NEW },
            { key: "PLANNED", label: "Planned", count: list?.counts.PLANNED },
            { key: "DONE", label: "Done", count: list?.counts.DONE },
            { key: "DISMISSED", label: "Dismissed", count: list?.counts.DISMISSED },
            { key: "ALL", label: "All" },
          ]}
        />
      </div>

      {!list ? <div style={muted}>Loading…</div> : list.rows.length === 0 ? (
        <div style={{ ...planCard, ...muted }}>Nothing here.</div>
      ) : (
        list.rows.map((f) => (
          <div key={f.id} style={{ ...planCard, marginBottom: 12, padding: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <Pill tone={tyTone[f.type] ?? "neutral"}>{f.type}</Pill>
                {f.rating !== null && <span style={{ color: "var(--plt-gold)", fontSize: 13 }}>{"★".repeat(f.rating)}{"☆".repeat(5 - f.rating)}</span>}
                <span style={muted}>
                  {f.restaurantId ? <Link href={`/platform/restaurants/${f.restaurantId}`} style={{ color: "var(--plt-gold)", textDecoration: "none" }}>{f.restaurantName}</Link> : "General"} · {f.source === "RESTAURANT" ? `from ${f.senderName ?? "restaurant staff"}` : "logged by team"} · {fmtDay(f.createdAt)}
                </span>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <select value={f.status} disabled={busy} onChange={(e) => act(() => platformRequest(`feedback/${f.id}`, "PATCH", { status: e.target.value }))} style={{ ...planInput, width: "auto" }}>
                  {STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
                {f.ticketId ? <Pill tone="info">Ticket created</Pill> : (
                  <button style={planButton} disabled={busy} onClick={() => act(() => platformRequest(`feedback/${f.id}/ticket`, "POST"))}>Make ticket</button>
                )}
              </div>
            </div>
            <div style={{ whiteSpace: "pre-wrap", fontSize: 14, color: "var(--plt-text)", marginTop: 10 }}>{f.message}</div>
            {replying === f.id ? (
              <div style={{ marginTop: 12 }}>
                <textarea autoFocus rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Your reply. The restaurant sees it on its Help page." style={{ ...planInput, resize: "vertical" }} />
                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                  <button style={{ ...planButton, color: "var(--plt-gold)" }} disabled={busy || !draft.trim()}
                    onClick={() => act(async () => { await platformRequest(`feedback/${f.id}/reply`, "PUT", { reply: draft }); setReplying(null); setDraft(""); })}>Send reply</button>
                  <button style={planButton} onClick={() => setReplying(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <div style={{ marginTop: 12 }}>
                {f.reply && (
                  <div style={{ background: "var(--plt-bg)", border: "1px solid var(--plt-border)", borderRadius: 8, padding: 10, marginBottom: 8 }}>
                    <div style={muted}>Your reply · {fmtDay(f.repliedAt)}</div>
                    <div style={{ whiteSpace: "pre-wrap", fontSize: 13, color: "var(--plt-text)", marginTop: 4 }}>{f.reply}</div>
                  </div>
                )}
                <button style={planButton} onClick={() => { setReplying(f.id); setDraft(f.reply ?? ""); }}>{f.reply ? "Edit reply" : "Reply"}</button>
              </div>
            )}
          </div>
        ))
      )}
      {list && <Pager total={list.total} skip={skip} take={TAKE} onChange={setSkip} />}
    </Page>
  );
}
