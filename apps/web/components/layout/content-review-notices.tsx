"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

interface Notice { id: string; itemName: string; reason: string | null }

/** Menu photos Maxora removed, and why. Shown until the owner closes it. */
export function ContentReviewNotices() {
  const [items, setItems] = useState<Notice[]>([]);
  useEffect(() => { api.get<Notice[]>("/content-review/notices").then(setItems).catch(() => undefined); }, []);
  if (items.length === 0) return null;
  const close = async () => { setItems([]); try { await api.post("/content-review/notices/dismiss", {}); } catch { /* read-only support session: ignore */ } };
  return (
    <div role="alert" className="space-y-2 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm">
      <div className="font-medium">{items.length === 1 ? "A menu photo was removed" : `${items.length} menu photos were removed`}</div>
      {items.map((n) => <div key={n.id}><span className="font-medium">{n.itemName}:</span> {n.reason ?? "Did not meet our content rules."}</div>)}
      <div className="text-xs text-muted-foreground">You can add a different photo to the item at any time.</div>
      <button onClick={() => void close()} className="rounded-lg border px-3 py-1 text-xs hover:bg-secondary">Got it</button>
    </div>
  );
}
