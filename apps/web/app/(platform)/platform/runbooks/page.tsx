"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";
import { EmptyRow, ErrorBar, Page, Pill, TableCard, Tabs, Tile, Tiles, ago, fmtDay, label, muted, td, th, type Tone } from "@/lib/platform-ui";

type DrillStatus = "NEVER" | "OVERDUE" | "CURRENT";
interface Step { text: string; detail: string }
interface Row { id: string; title: string; category: string; summary: string; stepCount: number; version: number; status: string; lastDrillAt: string | null; drill: DrillStatus; updatedAt: string; updatedByName: string | null }
interface ListResp { data: Row[]; counts: { ACTIVE: number; ARCHIVED: number; neverDrilled: number; overdue: number }; categories: string[]; drillEveryDays: number }
interface Version { id: string; version: number; title: string; category: string; summary: string; steps: Step[]; changeNote: string; savedByName: string | null; savedAt: string }
interface Drill { id: string; runbookVersion: number; drilledAt: string; result: string; notes: string; minutes: number | null; byName: string | null }
interface Full { id: string; title: string; category: string; summary: string; steps: Step[]; version: number; status: string; lastDrillAt: string | null; drill: DrillStatus; versions: Version[]; drills: Drill[] }
interface Form { id: string | null; title: string; category: string; summary: string; steps: Step[]; changeNote: string }

const DRILL_TONE: Record<DrillStatus, Tone> = { NEVER: "bad", OVERDUE: "warn", CURRENT: "ok" };
const today = () => new Date().toISOString().slice(0, 10);
const drillText = (d: DrillStatus, at: string | null) => (d === "NEVER" ? "Never practised" : d === "OVERDUE" ? `Overdue, last ${fmtDay(at as string)}` : `Practised ${fmtDay(at as string)}`);

export default function RunbooksPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const canArchive = me?.role === "SUPER_ADMIN" || me?.role === "PLATFORM_ADMIN";
  const [list, setList] = useState<ListResp | null>(null);
  const [filter, setFilter] = useState<"ACTIVE" | "ARCHIVED">("ACTIVE");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Full | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [ticked, setTicked] = useState<Record<number, boolean>>({});
  const [viewV, setViewV] = useState<Version | null>(null);
  const [drill, setDrill] = useState<{ drilledAt: string; result: "PASSED" | "NEEDS_WORK"; minutes: string; notes: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);
  const load = useCallback(async () => {
    try { setList(await platformRequest<ListResp>(`runbooks?status=${filter}${search.trim() ? `&search=${encodeURIComponent(search.trim())}` : ""}`)); }
    catch (e) { setError((e as Error).message); }
  }, [filter, search]);
  useEffect(() => { if (me) { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); } }, [me, load]);

  async function show(id: string) {
    setError(null);
    try { setOpen(await platformRequest<Full>(`runbooks/${id}`)); setTicked({}); setViewV(null); setDrill(null); setForm(null); }
    catch (e) { setError((e as Error).message); }
  }
  async function save() {
    if (!form) return;
    setBusy(true); setError(null);
    const payload = { title: form.title, category: form.category, summary: form.summary, steps: form.steps, changeNote: form.changeNote };
    try {
      const r = form.id ? await platformRequest<Full>(`runbooks/${form.id}`, "PUT", payload) : await platformRequest<Full>("runbooks", "POST", payload);
      setForm(null); setOpen(r); setTicked({}); await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function post(path: string, body: unknown = {}) {
    setBusy(true); setError(null);
    try { const r = await platformRequest<Full>(path, "POST", body); setOpen(r); setViewV(null); setDrill(null); await load(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const setStep = (i: number, k: keyof Step, v: string) => setForm((f) => f && ({ ...f, steps: f.steps.map((s, j) => (j === i ? { ...s, [k]: v } : s)) }));
  const move = (i: number, d: number) => setForm((f) => { if (!f) return f; const j = i + d; if (j < 0 || j >= f.steps.length) return f; const s = [...f.steps]; [s[i], s[j]] = [s[j], s[i]]; return { ...f, steps: s }; });

  if (!me) return null;
  const cats = list?.categories ?? ["General"];

  // ── Editor ──
  if (form) {
    return (
      <Page title={form.id ? "Edit runbook" : "New runbook"} subtitle="Write steps in the order someone should do them, in plain words.">
        <ErrorBar message={error} onClose={() => setError(null)} />
        <div style={{ ...planCard, padding: 16, display: "grid", gap: 10 }}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ flex: 2, minWidth: 220 }}><span style={label}>Title</span><input style={planInput} value={form.title} maxLength={100} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
            <label style={{ flex: 1, minWidth: 180 }}><span style={label}>Category</span>
              <select style={planInput} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{cats.map((c) => <option key={c}>{c}</option>)}</select>
            </label>
          </div>
          <label><span style={label}>When do you use it?</span><input style={planInput} value={form.summary} maxLength={240} onChange={(e) => setForm({ ...form, summary: e.target.value })} /></label>
          {form.steps.map((s, i) => (
            <div key={i} style={{ display: "grid", gap: 6, border: "1px solid var(--plt-border, rgba(148,163,184,.25))", borderRadius: 10, padding: 10 }}>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <strong style={{ minWidth: 22 }}>{i + 1}.</strong>
                <input style={planInput} placeholder="What to do" value={s.text} maxLength={300} onChange={(e) => setStep(i, "text", e.target.value)} />
                <button style={planButton} onClick={() => move(i, -1)} disabled={i === 0}>Up</button>
                <button style={planButton} onClick={() => move(i, 1)} disabled={i === form.steps.length - 1}>Down</button>
                <button style={planButton} onClick={() => setForm({ ...form, steps: form.steps.filter((_, j) => j !== i) })}>Remove</button>
              </div>
              <input style={planInput} placeholder="Extra detail or tip (optional)" value={s.detail} maxLength={500} onChange={(e) => setStep(i, "detail", e.target.value)} />
            </div>
          ))}
          <div><button style={planButton} onClick={() => setForm({ ...form, steps: [...form.steps, { text: "", detail: "" }] })}>Add step</button></div>
          {form.id && <label><span style={label}>What did you change? (kept in the history)</span><input style={planInput} value={form.changeNote} maxLength={200} onChange={(e) => setForm({ ...form, changeNote: e.target.value })} /></label>}
          <div style={{ display: "flex", gap: 8 }}>
            <button style={planButton} disabled={busy} onClick={save}>{busy ? "Saving…" : form.id ? "Save as new version" : "Create runbook"}</button>
            <button style={planButton} disabled={busy} onClick={() => setForm(null)}>Cancel</button>
          </div>
        </div>
      </Page>
    );
  }

  // ── One runbook ──
  if (open) {
    const shown = viewV ?? { ...open, changeNote: "", savedByName: null, savedAt: "", id: "", steps: open.steps };
    const old = viewV !== null && viewV.version !== open.version;
    return (
      <Page title={open.title} subtitle={`${open.category}${open.summary ? `. ${open.summary}` : ""}`}
        actions={<><button style={planButton} onClick={() => { setOpen(null); setViewV(null); }}>All runbooks</button>{" "}
          {open.status === "ACTIVE" && <button style={planButton} onClick={() => setForm({ id: open.id, title: open.title, category: open.category, summary: open.summary, steps: open.steps.map((s) => ({ ...s })), changeNote: "" })}>Edit</button>}{" "}
          {canArchive && <button style={planButton} disabled={busy} onClick={() => post(`runbooks/${open.id}/${open.status === "ACTIVE" ? "archive" : "unarchive"}`)}>{open.status === "ACTIVE" ? "Archive" : "Unarchive"}</button>}</>}>
        <ErrorBar message={error} onClose={() => setError(null)} />
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
          <Pill tone={DRILL_TONE[open.drill]}>{drillText(open.drill, open.lastDrillAt)}</Pill>
          <span style={muted}>Version {open.version}{old ? `, you are looking at version ${viewV?.version}` : ""}</span>
          {old && <><button style={planButton} onClick={() => setViewV(null)}>Back to current</button> <button style={planButton} disabled={busy || open.status !== "ACTIVE"} onClick={() => post(`runbooks/${open.id}/restore/${viewV?.version}`)}>Restore this version</button></>}
        </div>
        <div style={{ ...planCard, padding: 16, display: "grid", gap: 10 }}>
          {shown.steps.map((s, i) => (
            <label key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: old ? "default" : "pointer", opacity: ticked[i] && !old ? 0.55 : 1 }}>
              {!old && <input type="checkbox" checked={!!ticked[i]} onChange={(e) => setTicked({ ...ticked, [i]: e.target.checked })} style={{ marginTop: 4 }} />}
              <span><strong>{i + 1}. </strong>{s.text}{s.detail && <div style={muted}>{s.detail}</div>}</span>
            </label>
          ))}
          {!old && <div style={muted}>Ticks are only for you while you work through it. They are not saved.</div>}
        </div>

        <h3 style={{ margin: "22px 0 8px" }}>Drills (practice runs)</h3>
        {open.status === "ACTIVE" && (drill ? (
          <div style={{ ...planCard, padding: 12, display: "grid", gap: 8, marginBottom: 10 }}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <label><span style={label}>Date</span><input type="date" style={planInput} max={today()} value={drill.drilledAt} onChange={(e) => setDrill({ ...drill, drilledAt: e.target.value })} /></label>
              <label><span style={label}>Result</span>
                <select style={planInput} value={drill.result} onChange={(e) => setDrill({ ...drill, result: e.target.value as "PASSED" | "NEEDS_WORK" })}><option value="PASSED">Worked</option><option value="NEEDS_WORK">Needs work</option></select></label>
              <label><span style={label}>Minutes taken</span><input style={{ ...planInput, width: 110 }} inputMode="numeric" value={drill.minutes} onChange={(e) => setDrill({ ...drill, minutes: e.target.value })} /></label>
            </div>
            <label><span style={label}>Notes {drill.result === "NEEDS_WORK" ? "(what needs work)" : "(optional)"}</span><input style={planInput} value={drill.notes} maxLength={1000} onChange={(e) => setDrill({ ...drill, notes: e.target.value })} /></label>
            <div style={{ display: "flex", gap: 8 }}>
              <button style={planButton} disabled={busy} onClick={() => post(`runbooks/${open.id}/drills`, { drilledAt: drill.drilledAt, result: drill.result, minutes: drill.minutes, notes: drill.notes })}>Save drill</button>
              <button style={planButton} onClick={() => setDrill(null)}>Cancel</button>
            </div>
          </div>
        ) : <div style={{ marginBottom: 10 }}><button style={planButton} onClick={() => setDrill({ drilledAt: today(), result: "PASSED", minutes: "", notes: "" })}>Record a drill</button></div>)}
        <TableCard>
          <thead><tr><th style={th}>Date</th><th style={th}>Result</th><th style={th}>Version</th><th style={th}>By</th><th style={th}>Notes</th></tr></thead>
          <tbody>
            {open.drills.length === 0 ? <EmptyRow cols={5} text="No drills recorded yet." /> : open.drills.map((d) => (
              <tr key={d.id}><td style={td}>{fmtDay(d.drilledAt)}</td><td style={td}><Pill tone={d.result === "PASSED" ? "ok" : "warn"}>{d.result === "PASSED" ? "Worked" : "Needs work"}</Pill></td><td style={td}>v{d.runbookVersion}</td><td style={td}>{d.byName ?? ""}</td><td style={td}>{d.notes}{d.minutes != null && <div style={muted}>{d.minutes} min</div>}</td></tr>
            ))}
          </tbody>
        </TableCard>

        <h3 style={{ margin: "22px 0 8px" }}>Version history</h3>
        <TableCard>
          <thead><tr><th style={th}>Version</th><th style={th}>What changed</th><th style={th}>Saved by</th><th style={th}>When</th><th style={th} /></tr></thead>
          <tbody>
            {open.versions.map((v) => (
              <tr key={v.id}><td style={td}>v{v.version}{v.version === open.version && <> <Pill tone="ok">current</Pill></>}</td><td style={td}>{v.changeNote}</td><td style={td}>{v.savedByName ?? ""}</td><td style={td}>{ago(v.savedAt)}</td>
                <td style={{ ...td, textAlign: "right" }}>{v.version !== open.version && <button style={planButton} onClick={() => setViewV(v)}>View</button>}</td></tr>
            ))}
          </tbody>
        </TableCard>
      </Page>
    );
  }

  // ── List ──
  const c = list?.counts;
  return (
    <Page title="Runbooks and drills" subtitle="What to do when something goes wrong, step by step, and when the team last practised it."
      actions={<button style={planButton} onClick={() => setForm({ id: null, title: "", category: "General", summary: "", steps: [{ text: "", detail: "" }], changeNote: "" })}>New runbook</button>}>
      <ErrorBar message={error} onClose={() => setError(null)} />
      <Tiles>
        <Tile label="Runbooks" value={c?.ACTIVE ?? "–"} hint={c ? `${c.ARCHIVED} archived` : undefined} />
        <Tile label="Never practised" value={c?.neverDrilled ?? "–"} hint="no drill recorded" />
        <Tile label="Overdue" value={c?.overdue ?? "–"} hint={`not practised for ${list?.drillEveryDays ?? 90}+ days`} />
      </Tiles>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14, alignItems: "center" }}>
        <input placeholder="Search runbooks" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...planInput, maxWidth: 260 }} />
        <Tabs<"ACTIVE" | "ARCHIVED"> value={filter} onChange={setFilter} items={[{ key: "ACTIVE", label: "Active" }, { key: "ARCHIVED", label: "Archived" }]} />
      </div>
      <TableCard>
        <thead><tr><th style={th}>Runbook</th><th style={th}>Category</th><th style={th}>Steps</th><th style={th}>Last drill</th><th style={th} /></tr></thead>
        <tbody>
          {list === null ? <EmptyRow cols={5} text="Loading…" /> : list.data.length === 0 ? <EmptyRow cols={5} text="No runbooks here." /> : list.data.map((r) => (
            <tr key={r.id}>
              <td style={td}><strong>{r.title}</strong><div style={muted}>{r.summary}</div></td>
              <td style={td}>{r.category}</td>
              <td style={td}>{r.stepCount}<div style={muted}>v{r.version}</div></td>
              <td style={td}><Pill tone={DRILL_TONE[r.drill]}>{drillText(r.drill, r.lastDrillAt)}</Pill></td>
              <td style={{ ...td, textAlign: "right" }}><button style={planButton} onClick={() => show(r.id)}>Open</button></td>
            </tr>
          ))}
        </tbody>
      </TableCard>
    </Page>
  );
}
