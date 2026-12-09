"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";
import { EmptyRow, ErrorBar, Page, Pill, TableCard, Tabs, Tile, Tiles, fmtDay, label, muted, qs, td, th, useDebounced } from "@/lib/platform-ui";

interface Item { id: string; title: string; slug: string; category: string; summary: string; status: string; sortOrder: number; publishedAt: string | null; updatedAt: string; createdByName: string | null }
interface Full extends Item { body: string }
interface Resp { data: Item[]; counts: { DRAFT: number; PUBLISHED: number }; categories: string[] }
type Filter = "all" | "PUBLISHED" | "DRAFT";
interface Form { id: string | null; title: string; slug: string; category: string; summary: string; body: string; sortOrder: string }
const EMPTY: Form = { id: null, title: "", slug: "", category: "General", summary: "", body: "", sortOrder: "100" };

export default function HelpArticlesPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [resp, setResp] = useState<Resp | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useDebounced(search);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);
  const load = useCallback(async () => {
    try { setResp(await platformRequest<Resp>(`help-articles${qs({ status: filter === "all" ? "" : filter, search: q })}`)); }
    catch (e) { setError((e as Error).message); }
  }, [filter, q]);
  useEffect(() => { if (me) void load(); }, [me, load]);

  async function edit(id: string) {
    setError(null);
    try {
      const a = await platformRequest<Full>(`help-articles/${id}`);
      setForm({ id: a.id, title: a.title, slug: a.slug, category: a.category, summary: a.summary, body: a.body, sortOrder: String(a.sortOrder) });
    } catch (e) { setError((e as Error).message); }
  }
  async function save() {
    if (!form) return;
    setBusy(true); setError(null);
    const payload = { title: form.title, slug: form.slug, category: form.category, summary: form.summary, body: form.body, sortOrder: form.sortOrder === "" ? undefined : Number(form.sortOrder) };
    try {
      if (form.id) await platformRequest(`help-articles/${form.id}`, "PUT", payload);
      else await platformRequest("help-articles", "POST", payload);
      setForm(null); await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function act(id: string, what: "publish" | "unpublish" | "delete") {
    if (what === "delete" && !window.confirm("Delete this article for good?")) return;
    setError(null);
    try {
      if (what === "delete") await platformRequest(`help-articles/${id}`, "DELETE");
      else await platformRequest(`help-articles/${id}/${what}`, "POST", {});
      await load();
    } catch (e) { setError((e as Error).message); }
  }

  if (!me) return null;
  const set = (k: keyof Form, v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));

  return (
    <Page title="Help articles" subtitle="Guides for restaurants. Published guides show in the restaurant app under Help and feedback, then Guides." actions={!form && <button style={planButton} onClick={() => setForm({ ...EMPTY })}>New article</button>}>
      <ErrorBar message={error} onClose={() => setError(null)} />
      <Tiles>
        <Tile label="Published" value={resp?.counts.PUBLISHED ?? "–"} hint="visible to restaurants" />
        <Tile label="Drafts" value={resp?.counts.DRAFT ?? "–"} hint="only the team sees these" />
      </Tiles>

      {form && (
        <div style={{ ...planCard, padding: 16, marginBottom: 16, display: "grid", gap: 10 }}>
          <div style={{ fontWeight: 600 }}>{form.id ? "Edit article" : "New article"}</div>
          <label><span style={label}>Title</span><input style={planInput} value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={120} /></label>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ flex: 1, minWidth: 200 }}><span style={label}>Category</span>
              <select style={planInput} value={form.category} onChange={(e) => set("category", e.target.value)}>
                {(resp?.categories ?? ["General"]).map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label style={{ flex: 1, minWidth: 200 }}><span style={label}>Web address (optional, made from the title)</span><input style={planInput} value={form.slug} onChange={(e) => set("slug", e.target.value)} placeholder="set-up-a-kot-printer" /></label>
            <label style={{ width: 110 }}><span style={label}>Order</span><input style={planInput} inputMode="numeric" value={form.sortOrder} onChange={(e) => set("sortOrder", e.target.value)} /></label>
          </div>
          <label><span style={label}>One-line summary</span><input style={planInput} value={form.summary} onChange={(e) => set("summary", e.target.value)} maxLength={240} /></label>
          <label><span style={label}>Article (plain text; blank line starts a new paragraph)</span>
            <textarea style={{ ...planInput, minHeight: 220, fontFamily: "inherit" }} value={form.body} onChange={(e) => set("body", e.target.value)} maxLength={20000} />
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <button style={planButton} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
            <button style={planButton} disabled={busy} onClick={() => setForm(null)}>Cancel</button>
            <span style={{ ...muted, alignSelf: "center" }}>Saving keeps it as it is. Use Publish in the list to show it to restaurants.</span>
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14, alignItems: "center" }}>
        <input placeholder="Search title or summary" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...planInput, maxWidth: 280 }} />
        <Tabs<Filter> value={filter} onChange={setFilter} items={[{ key: "all", label: "All" }, { key: "PUBLISHED", label: "Published" }, { key: "DRAFT", label: "Drafts" }]} />
      </div>
      <TableCard>
        <thead><tr><th style={th}>Article</th><th style={th}>Category</th><th style={th}>Status</th><th style={th}>Updated</th><th style={th} /></tr></thead>
        <tbody>
          {resp === null ? <EmptyRow cols={5} text="Loading…" /> : resp.data.length === 0 ? <EmptyRow cols={5} text="No articles yet. Click New article." /> : resp.data.map((a) => (
            <tr key={a.id}>
              <td style={td}><strong>{a.title}</strong><div style={muted}>{a.summary || `/${a.slug}`}</div></td>
              <td style={td}>{a.category}<div style={muted}>order {a.sortOrder}</div></td>
              <td style={td}><Pill tone={a.status === "PUBLISHED" ? "ok" : "neutral"}>{a.status === "PUBLISHED" ? "Published" : "Draft"}</Pill></td>
              <td style={td}>{fmtDay(a.updatedAt)}<div style={muted}>{a.createdByName ?? ""}</div></td>
              <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                <button style={planButton} onClick={() => edit(a.id)}>Edit</button>{" "}
                {a.status === "PUBLISHED"
                  ? <button style={planButton} onClick={() => act(a.id, "unpublish")}>Unpublish</button>
                  : <><button style={planButton} onClick={() => act(a.id, "publish")}>Publish</button>{" "}<button style={planButton} onClick={() => act(a.id, "delete")}>Delete</button></>}
              </td>
            </tr>
          ))}
        </tbody>
      </TableCard>
    </Page>
  );
}
