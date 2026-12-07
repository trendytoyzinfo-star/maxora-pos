"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, AlertTriangle, Info, X } from "lucide-react";
import { api } from "@/lib/api";

interface Item { id: string; title: string; body: string; severity: "INFO" | "WARNING" | "CRITICAL"; dismissible: boolean }

const POLL_MS = 5 * 60_000;
const STYLE: Record<Item["severity"], string> = {
  INFO: "border-sky-500/50 bg-sky-500/10",
  WARNING: "border-amber-500/60 bg-amber-500/10",
  CRITICAL: "border-red-500/60 bg-red-500/10",
};
const ICON = { INFO: Info, WARNING: AlertTriangle, CRITICAL: AlertCircle } as const;

/** Notices from Maxora (maintenance, new features) shown above the page. Critical ones cannot be closed. */
export function AnnouncementBanner() {
  const [items, setItems] = useState<Item[]>([]);

  const load = useCallback(async () => {
    try {
      const d = await api.get<{ items: Item[] }>("/announcements/active");
      setItems(d.items);
    } catch { /* not signed in or offline: show nothing */ }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const close = async (id: string) => {
    const before = items;
    setItems((cur) => cur.filter((i) => i.id !== id));
    try { await api.post(`/announcements/${id}/dismiss`, {}); }
    catch { setItems(before); /* e.g. a read-only support session cannot save this */ }
  };

  if (items.length === 0) return null;
  return (
    <div className="mb-4 space-y-2" role="region" aria-label="Announcements from Maxora">
      {items.map((i) => {
        const Icon = ICON[i.severity] ?? Info;
        return (
          <div key={i.id} className={`flex items-start gap-3 rounded-lg border p-3 ${STYLE[i.severity] ?? STYLE.INFO}`}>
            <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-foreground">{i.title}</div>
              <div className="whitespace-pre-line text-sm text-muted-foreground">{i.body}</div>
            </div>
            {i.dismissible && (
              <button type="button" onClick={() => close(i.id)} aria-label="Close announcement"
                className="rounded p-1 text-muted-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
