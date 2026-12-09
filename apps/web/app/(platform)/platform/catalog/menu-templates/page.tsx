"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";
import { EmptyRow, ErrorBar, Page, Pill, TableCard, Tabs, Tile, Tiles, fmtDay, label, muted, td, th } from "@/lib/platform-ui";

interface Item { name: string; description: string; price: number; isVeg: boolean; taxRatePercent: number }
interface Cat { name: string; items: Item[] }
interface Row { id: string; name: string; cuisine: string; description: string; status: string; categoryCount: number; itemCount: number; imports: number; updatedAt: string }
interface Full extends Row { categories: Cat[] }
interface Resp { data: Row[]; counts: { DRAFT: number; PUBLISHED: number } }
interface FormCat { name: string; lines: string }
interface Form { id: string | null; name: string; cuisine: string; description: string; cats: FormCat[] }
type Filter = "all" | "PUBLISHED" | "DRAFT";

const HELP = "One item per line:  Name | price | V or N | tax % | description   (only name and price are required; V = veg, N = non-veg; tax is 0, 5, 12, 18 or 28 and defaults to 5)";
const EMPTY: Form = { id: null, name: "", cuisine: "", description: "", cats: [{ name: "", lines: "" }] };

const toLines = (items: Item[]) => items.map((i) => [i.name, i.price, i.isVeg ? "V" : "N", i.taxRatePercent, i.description].join(" | ").replace(/( \| )+$/, "")).join("\n");

function parseLines(catName: string, text: string): { items: Item[]; error?: string } {
  const items: Item[] = [];
  for (const [n, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (!line) continue;
    const p = line.split("|").map((x) => x.trim());
    const price = p[1] === undefined || p[1] === "" ? NaN : Number(p[1]);
    if (!p[0] || !Number.isFinite(price)) return { items, error: `"${catName || "Category"}", line ${n + 1}: needs a name and a price, like  Latte | 180 | V` };
    const v = (p[2] ?? "V").toUpperCase();
    if (v !== "V" && v !== "N" && v !== "") return { items, error: `"${catName}", line ${n + 1}: use V (veg) or N (non-veg)` };
    const tax = p[3] === undefined || p[3] === "" ? 5 : Number(p[3]);
    items.push({ name: p[0], price, isVeg: v !== "N", taxRatePercent: tax, description: p.slice(4).join(" | ") });
  }
  return { items };
}

export default function MenuTemplatesPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [resp, setResp] = useState<Resp | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);
  const load = useCallback(async () => {
    try { setResp(await platformRequest<Resp>(`menu-templates${filter === "all" ? "" : `?status=${filter}`}`)); }
    catch (e) { setError((e as Error).message); }
  }, [filter]);
  useEffect(() => { if (me) void load(); }, [me, load]);

  async function edit(id: string) {
    setError(null);
    try {
      const t = await platformRequest<Full>(`menu-templates/${id}`);
      setForm({ id: t.id, name: t.name, cuisine: t.cuisine, description: t.description, cats: t.categories.map((c) => ({ name: c.name, lines: toLines(c.items) })) });
    } catch (e) { setError((e as Error).message); }
  }
  async function save() {
    if (!form) return;
    setError(null);
    const categories: Cat[] = [];
    for (const c of form.cats) {
      if (!c.name.trim() && !c.lines.trim()) continue;
      const r = parseLines(c.name.trim(), c.lines);
      if (r.error) { setError(r.error); return; }
      categories.push({ name: c.name.trim(), items: r.items });
    }
    setBusy(true);
    const payload = { name: form.name, cuisine: form.cuisine, description: form.description, categories };
    try {
      if (form.id) await platformRequest(`menu-templates/${form.id}`, "PUT", payload);
      else await platformRequest("menu-templates", "POST", payload);
      setForm(null); await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function act(id: string, what: "publish" | "unpublish" | "delete") {
    if (what === "delete" && !window.confirm("Delete this template for good?")) return;
    setError(null);
    try {
      if (what === "delete") await platformRequest(`menu-templates/${id}`, "DELETE");
      else await platformRequest(`menu-templates/${id}/${what}`, "POST", {});
      await load();
    } catch (e) { setError((e as Error).message); }
  }
  const setCat = (i: number, k: keyof FormCat, v: string) => setForm((f) => f && ({ ...f, cats: f.cats.map((c, j) => (j === i ? { ...c, [k]: v } : c)) }));

  if (!me) return null;
  return (
    <Page title="Menu templates" subtitle="Ready menus (cafe, biryani, fast food) a new restaurant can add to its branch in one click. Changing a template never changes menus that already imported it."
      actions={!form && <button style={planButton} onClick={() => setForm({ ...EMPTY, cats: [{ name: "", lines: "" }] })}>New template</button>}>
      <ErrorBar message={error} onClose={() => setError(null)} />
      <Tiles>
        <Tile label="Published" value={resp?.counts.PUBLISHED ?? "–"} hint="restaurants can import these" />
        <Tile label="Drafts" value={resp?.counts.DRAFT ?? "–"} hint="only the team sees these" />
      </Tiles>

      {form && (
        <div style={{ ...planCard, padding: 16, marginBottom: 16, display: "grid", gap: 10 }}>
          <div style={{ fontWeight: 600 }}>{form.id ? "Edit template" : "New template"}</div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ flex: 2, minWidth: 220 }}><span style={label}>Name</span><input style={planInput} value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label style={{ flex: 1, minWidth: 160 }}><span style={label}>Cuisine / type</span><input style={planInput} value={form.cuisine} maxLength={60} onChange={(e) => setForm({ ...form, cuisine: e.target.value })} placeholder="Cafe, Biryani, Fast food" /></label>
          </div>
          <label><span style={label}>Short description</span><input style={planInput} value={form.description} maxLength={400} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <div style={muted}>{HELP}</div>
          {form.cats.map((c, i) => (
            <div key={i} style={{ border: "1px solid var(--plt-border, rgba(148,163,184,.25))", borderRadius: 10, padding: 10, display: "grid", gap: 8 }}>
              <div style={{ display: "flex", gap: 8 }}>
                <input style={planInput} placeholder="Category name (e.g. Coffee)" value={c.name} maxLength={60} onChange={(e) => setCat(i, "name", e.target.value)} />
                <button style={planButton} onClick={() => setForm({ ...form, cats: form.cats.filter((_, j) => j !== i) })}>Remove</button>
              </div>
              <textarea style={{ ...planInput, minHeight: 110, fontFamily: "ui-monospace, monospace", fontSize: 13 }} placeholder={"Latte | 180 | V\nChicken sandwich | 220 | N | 5 | Grilled, with mayo"} value={c.lines} onChange={(e) => setCat(i, "lines", e.target.value)} />
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button style={planButton} onClick={() => setForm({ ...form, cats: [...form.cats, { name: "", lines: "" }] })}>Add category</button>
            <button style={planButton} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
            <button style={planButton} disabled={busy} onClick={() => setForm(null)}>Cancel</button>
          </div>
        </div>
      )}

      <div style={{ marginBottom: 14 }}>
        <Tabs<Filter> value={filter} onChange={setFilter} items={[{ key: "all", label: "All" }, { key: "PUBLISHED", label: "Published" }, { key: "DRAFT", label: "Drafts" }]} />
      </div>
      <TableCard>
        <thead><tr><th style={th}>Template</th><th style={th}>Menu</th><th style={th}>Imported</th><th style={th}>Status</th><th style={th} /></tr></thead>
        <tbody>
          {resp === null ? <EmptyRow cols={5} text="Loading…" /> : resp.data.length === 0 ? <EmptyRow cols={5} text="No templates yet. Click New template." /> : resp.data.map((t) => (
            <tr key={t.id}>
              <td style={td}><strong>{t.name}</strong><div style={muted}>{t.cuisine || t.description || "–"}</div></td>
              <td style={td}>{t.itemCount} items<div style={muted}>{t.categoryCount} categories</div></td>
              <td style={td}>{t.imports} time{t.imports === 1 ? "" : "s"}<div style={muted}>updated {fmtDay(t.updatedAt)}</div></td>
              <td style={td}><Pill tone={t.status === "PUBLISHED" ? "ok" : "neutral"}>{t.status === "PUBLISHED" ? "Published" : "Draft"}</Pill></td>
              <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                <button style={planButton} onClick={() => edit(t.id)}>Edit</button>{" "}
                {t.status === "PUBLISHED"
                  ? <button style={planButton} onClick={() => act(t.id, "unpublish")}>Unpublish</button>
                  : <><button style={planButton} onClick={() => act(t.id, "publish")}>Publish</button>{" "}<button style={planButton} onClick={() => act(t.id, "delete")}>Delete</button></>}
              </td>
            </tr>
          ))}
        </tbody>
      </TableCard>
    </Page>
  );
}
