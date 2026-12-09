"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";

interface Guide { id: string; title: string; slug: string; category: string; summary: string }
interface Full extends Guide { body: string }

/** Guides written by the Maxora team. Plain text only, so nothing a writer types can run as code. */
export default function GuidesPage() {
  const [guides, setGuides] = useState<Guide[] | null>(null);
  const [open, setOpen] = useState<Full | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      api.get<Guide[]>(`/help-articles${search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ""}`)
        .then((g) => { setGuides(g); setError(""); })
        .catch(() => setError("Could not load guides. Please try again."));
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  async function show(slug: string) {
    try { setOpen(await api.get<Full>(`/help-articles/${slug}`)); setError(""); }
    catch { setError("Could not open this guide."); }
  }

  const groups = (guides ?? []).reduce<Record<string, Guide[]>>((m, g) => { (m[g.category] ??= []).push(g); return m; }, {});

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Guides</h1>
        <Link href="/help-center" className="text-sm text-primary underline">Back to Help and feedback</Link>
      </div>
      {error && <div className="text-sm text-destructive">{error}</div>}
      {open ? (
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <button className="text-sm text-primary underline" onClick={() => setOpen(null)}>All guides</button>
          <h2 className="text-lg font-semibold">{open.title}</h2>
          <div className="text-xs text-muted-foreground">{open.category}</div>
          <div className="whitespace-pre-wrap text-sm leading-relaxed">{open.body}</div>
          <div className="border-t pt-3 text-sm text-muted-foreground">
            Still stuck? <Link href="/help-center" className="text-primary underline">Raise a ticket</Link>.
          </div>
        </div>
      ) : (
        <>
          <input className="w-full rounded-lg border bg-background px-3 py-2 text-sm" placeholder="Search guides" value={search} onChange={(e) => setSearch(e.target.value)} />
          {guides === null ? <div className="text-sm text-muted-foreground">Loading…</div>
            : guides.length === 0 ? <div className="text-sm text-muted-foreground">{search ? "No guides match." : "No guides yet."}</div>
            : Object.entries(groups).map(([cat, items]) => (
              <div key={cat} className="space-y-1">
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{cat}</div>
                {items.map((g) => (
                  <button key={g.id} onClick={() => void show(g.slug)} className="block w-full rounded-xl border bg-card p-3 text-left hover:bg-secondary">
                    <div className="text-sm font-medium">{g.title}</div>
                    {g.summary && <div className="text-xs text-muted-foreground">{g.summary}</div>}
                  </button>
                ))}
              </div>
            ))}
        </>
      )}
    </div>
  );
}
