"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";
import { ErrorBar, Page, Pill, fmtDay, label, muted } from "@/lib/platform-ui";

type Status = "TODO" | "DOING" | "DONE";
type Priority = "LOW" | "NORMAL" | "HIGH";
interface Task {
  id: string;
  title: string;
  details: string;
  status: Status;
  priority: Priority;
  source: string;
  restaurantId: string | null;
  restaurantName: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  dueAt: string | null;
  createdByName: string | null;
}
interface Options {
  restaurants: { id: string; name: string; status: string }[];
  assignees: { id: string; name: string; role: string }[];
}

const COLUMNS: { key: Status; title: string }[] = [
  { key: "TODO", title: "To do" },
  { key: "DOING", title: "Doing" },
  { key: "DONE", title: "Done (last 30 days)" },
];
const TONE = { HIGH: "bad", NORMAL: "info", LOW: "neutral" } as const;
const EMPTY = { title: "", details: "", priority: "NORMAL" as Priority, restaurantId: "", assigneeId: "", dueAt: "" };

export default function OpsTasksPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [options, setOptions] = useState<Options>({ restaurants: [], assignees: [] });
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);

  const load = useCallback(async () => {
    try {
      setTasks(await platformRequest<Task[]>("ops-tasks"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    if (!me) return;
    void load();
    platformRequest<Options>("ops-tasks/options").then(setOptions, () => undefined);
  }, [me, load]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const move = (t: Task, status: Status) => run(() => platformRequest(`ops-tasks/${t.id}`, "PATCH", { status }));
  const remove = (t: Task) => {
    if (!window.confirm(`Delete "${t.title}"?`)) return;
    return run(() => platformRequest(`ops-tasks/${t.id}`, "DELETE"));
  };
  const assign = (t: Task, assigneeId: string) => run(() => platformRequest(`ops-tasks/${t.id}`, "PATCH", { assigneeId }));
  const save = () =>
    run(async () => {
      if (!form) return;
      await platformRequest("ops-tasks", "POST", { ...form, dueAt: form.dueAt || null });
      setForm(null);
    });

  if (!me) return null;
  const denied = me.role !== "SUPER_ADMIN" && me.role !== "PLATFORM_ADMIN";
  if (denied) return null;

  return (
    <Page
      title="Ops tasks"
      subtitle="The team's to-do board. Create a task by hand, or from an at-risk restaurant on the Health scores page."
      actions={<button style={planButton} onClick={() => setForm({ ...EMPTY })}>New task</button>}
    >
      <ErrorBar message={error} onClose={() => setError(null)} />
      {form && (
        <div style={{ ...planCard, padding: 16, marginBottom: 16, display: "grid", gap: 10 }}>
          <label style={label}>Title
            <input autoFocus style={planInput} maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label style={label}>Details (optional)
            <textarea style={{ ...planInput, minHeight: 60 }} maxLength={1000} value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} />
          </label>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={label}>Priority
              <select style={planInput} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Priority })}>
                <option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option>
              </select>
            </label>
            <label style={label}>Restaurant (optional)
              <select style={planInput} value={form.restaurantId} onChange={(e) => setForm({ ...form, restaurantId: e.target.value })}>
                <option value="">None</option>
                {options.restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <label style={label}>Assign to
              <select style={planInput} value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}>
                <option value="">Nobody yet</option>
                {options.assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <label style={label}>Due date
              <input type="date" style={planInput} value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} />
            </label>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button style={planButton} disabled={busy || form.title.trim().length < 3} onClick={save}>Save task</button>
            <button style={planButton} onClick={() => setForm(null)}>Cancel</button>
          </div>
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 14, alignItems: "start" }}>
        {COLUMNS.map((col) => {
          const items = (tasks ?? []).filter((t) => t.status === col.key);
          return (
            <div key={col.key} style={{ ...planCard, padding: 12, marginBottom: 0 }}>
              <div style={{ fontWeight: 700, marginBottom: 10 }}>{col.title} <span style={muted}>({items.length})</span></div>
              {tasks === null && <div style={muted}>Loading…</div>}
              {tasks !== null && items.length === 0 && <div style={muted}>Nothing here.</div>}
              {items.map((t) => (
                <div key={t.id} style={{ border: "1px solid var(--plt-border)", borderRadius: 8, padding: 10, marginBottom: 8, background: "var(--plt-bg)" }}>
                  <div style={{ display: "flex", gap: 6, justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{t.title}</div>
                    <Pill tone={TONE[t.priority]}>{t.priority.toLowerCase()}</Pill>
                  </div>
                  {t.restaurantName && (
                    <div style={{ fontSize: 12, marginTop: 4 }}>
                      <Link href={`/platform/restaurants/${t.restaurantId}`} style={{ color: "var(--plt-gold)", textDecoration: "none" }}>{t.restaurantName}</Link>
                    </div>
                  )}
                  {t.details && <div style={{ ...muted, marginTop: 4, whiteSpace: "pre-line" }}>{t.details}</div>}
                  <div style={{ ...muted, marginTop: 4 }}>
                    {t.dueAt ? `Due ${fmtDay(t.dueAt)} · ` : ""}{t.source === "HEALTH" ? "From health scores · " : ""}by {t.createdByName ?? "–"}
                  </div>
                  <select style={{ ...planInput, marginTop: 6, fontSize: 12 }} value={t.assigneeId ?? ""} disabled={busy} onChange={(e) => assign(t, e.target.value)}>
                    <option value="">Not assigned</option>
                    {options.assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                    {t.status !== "TODO" && <button style={planButton} disabled={busy} onClick={() => move(t, t.status === "DONE" ? "DOING" : "TODO")}>← Back</button>}
                    {t.status !== "DONE" && <button style={planButton} disabled={busy} onClick={() => move(t, t.status === "TODO" ? "DOING" : "DONE")}>{t.status === "TODO" ? "Start →" : "Done ✓"}</button>}
                    <button style={{ ...planButton, color: "#ef4444" }} disabled={busy} onClick={() => remove(t)}>Delete</button>
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </Page>
  );
}
