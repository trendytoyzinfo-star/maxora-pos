"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";

interface Tpl { id: string; name: string; cuisine: string; description: string; categoryCount: number; itemCount: number }
interface Branch { id: string; name: string }
interface Preview extends Tpl { categories: Array<{ name: string; items: Array<{ name: string; price: number; isVeg: boolean }> }> }
interface Result { categoriesAdded: number; itemsAdded: number; itemsSkipped: number }

/** Starter menus from Maxora. Importing only adds items and categories; nothing is changed or removed. */
export default function MenuTemplatesPage() {
  const [list, setList] = useState<{ data: Tpl[]; branches: Branch[] } | null>(null);
  const [open, setOpen] = useState<Preview | null>(null);
  const [branchId, setBranchId] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<{ data: Tpl[]; branches: Branch[] }>("/menu-templates")
      .then((r) => { setList(r); if (r.branches.length === 1) setBranchId(r.branches[0].id); })
      .catch(() => setError("Could not load templates. Please try again."));
  }, []);

  async function show(id: string) {
    setResult(null); setError("");
    try { setOpen(await api.get<Preview>(`/menu-templates/${id}`)); } catch { setError("Could not open this template."); }
  }
  async function importNow() {
    if (!open || !branchId) { setError("Choose a branch first."); return; }
    setBusy(true); setError(""); setResult(null);
    try { setResult(await api.post<Result>(`/menu-templates/${open.id}/import`, { branchId })); }
    catch (e) { setError((e as Error).message || "Import failed."); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Menu templates</h1>
        <Link href="/help-center" className="text-sm text-primary underline">Back to Help and feedback</Link>
      </div>
      <p className="text-sm text-muted-foreground">Start from a ready menu. It adds categories and items to your branch. It never changes or removes what you already have, and you can edit every price afterwards. Only the owner can import.</p>
      {error && <div className="text-sm text-destructive">{error}</div>}

      {open ? (
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <button className="text-sm text-primary underline" onClick={() => { setOpen(null); setResult(null); }}>All templates</button>
          <h2 className="text-lg font-semibold">{open.name}</h2>
          <div className="text-xs text-muted-foreground">{open.itemCount} items in {open.categoryCount} categories</div>
          <div className="max-h-80 space-y-3 overflow-auto rounded-lg border p-3 text-sm">
            {open.categories.map((c) => (
              <div key={c.name}>
                <div className="font-medium">{c.name}</div>
                {c.items.map((i) => <div key={i.name} className="flex justify-between text-muted-foreground"><span>{i.isVeg ? "● " : "▲ "}{i.name}</span><span>₹{i.price}</span></div>)}
              </div>
            ))}
          </div>
          {result ? (
            <div className="rounded-lg border bg-secondary/50 p-3 text-sm">
              Done. Added {result.itemsAdded} item{result.itemsAdded === 1 ? "" : "s"} and {result.categoriesAdded} categor{result.categoriesAdded === 1 ? "y" : "ies"}.
              {result.itemsSkipped > 0 && <> {result.itemsSkipped} already on your menu {result.itemsSkipped === 1 ? "was" : "were"} left as they are.</>}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {(list?.branches.length ?? 0) > 1 && (
                <select className="rounded-lg border bg-background px-3 py-2 text-sm" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                  <option value="">Choose branch</option>
                  {list?.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              )}
              <button disabled={busy} onClick={() => void importNow()} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
                {busy ? "Importing…" : "Add this menu to my branch"}
              </button>
            </div>
          )}
        </div>
      ) : list === null ? <div className="text-sm text-muted-foreground">Loading…</div>
        : list.data.length === 0 ? <div className="text-sm text-muted-foreground">No templates yet.</div>
        : list.data.map((t) => (
          <button key={t.id} onClick={() => void show(t.id)} className="block w-full rounded-xl border bg-card p-4 text-left hover:bg-secondary">
            <div className="text-sm font-medium">{t.name}</div>
            <div className="text-xs text-muted-foreground">{t.cuisine ? `${t.cuisine} · ` : ""}{t.itemCount} items · {t.categoryCount} categories</div>
            {t.description && <div className="mt-1 text-xs text-muted-foreground">{t.description}</div>}
          </button>
        ))}
    </div>
  );
}
