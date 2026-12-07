"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, X } from "lucide-react";
import { api } from "@/lib/api";

interface Item { kind: "ticket" | "feedback"; id: string; title: string; event: string; at: string }
interface Notifications { count: number; items: Item[] }

const POLL_MS = 30_000;
const href = (i: Item) => (i.kind === "ticket" ? `/help-center?ticket=${i.id}` : "/help-center?tab=feedback");

/** Bell for replies from Maxora support, plus a popup when a new one arrives. */
export function SupportNotifier() {
  const router = useRouter();
  const [data, setData] = useState<Notifications>({ count: 0, items: [] });
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState<Item | null>(null);
  const popped = useRef<string>("");
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const d = await api.get<Notifications>("/support/notifications");
      setData(d);
      const newest = d.items[0];
      if (newest && newest.at !== popped.current) {
        popped.current = newest.at;
        setToast(newest);
      }
    } catch { /* not signed in, offline or no access: stay quiet */ }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  // Read-only support sessions cannot save "seen"; that is fine, so errors are ignored.
  const markSeen = async (upTo?: string) => { try { await api.post("/support/seen", upTo ? { upTo } : {}); } catch { /* ignore */ } };

  const open = async (i: Item) => {
    setMenu(false); setToast(null);
    await markSeen(i.at);
    void load();
    router.push(href(i));
  };
  const readAll = async () => { setMenu(false); setToast(null); await markSeen(); setData({ count: 0, items: [] }); };

  return (
    <>
      <div className="relative" ref={box}>
        <button type="button" onClick={() => setMenu((v) => !v)} aria-label={`Replies from Maxora support${data.count ? `, ${data.count} new` : ""}`}
          className="relative flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary">
          <Bell className="h-[18px] w-[18px]" />
          {data.count > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">
              {data.count > 9 ? "9+" : data.count}
            </span>
          )}
        </button>
        {menu && (
          <div className="absolute right-0 z-50 mt-2 w-80 rounded-xl border bg-card p-2 shadow-lg">
            <div className="flex items-center justify-between px-2 py-1 text-sm font-medium">
              Replies from Maxora
              {data.count > 0 && <button className="text-xs font-normal text-primary underline" onClick={() => void readAll()}>Mark all as read</button>}
            </div>
            {data.items.length === 0 ? (
              <div className="px-2 py-4 text-sm text-muted-foreground">No new replies.</div>
            ) : data.items.map((i) => (
              <button key={`${i.kind}-${i.id}`} onClick={() => void open(i)} className="block w-full rounded-lg px-2 py-2 text-left text-sm hover:bg-secondary">
                <div className="font-medium">{i.event}</div>
                <div className="truncate text-xs text-muted-foreground">{i.title}</div>
              </button>
            ))}
            <button onClick={() => { setMenu(false); router.push("/help-center"); }} className="mt-1 block w-full rounded-lg px-2 py-2 text-left text-xs text-muted-foreground hover:bg-secondary">
              Open Help and feedback
            </button>
          </div>
        )}
      </div>

      {toast && (
        <div role="status" className="fixed bottom-4 right-4 z-[60] w-80 rounded-xl border bg-card p-4 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div className="text-sm font-semibold">{toast.event}</div>
            <button aria-label="Dismiss" onClick={() => setToast(null)} className="text-muted-foreground"><X className="h-4 w-4" /></button>
          </div>
          <div className="mt-1 truncate text-sm text-muted-foreground">{toast.title}</div>
          <div className="mt-3 flex gap-2">
            <button onClick={() => void open(toast)} className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground">
              {toast.kind === "ticket" ? "Open ticket" : "Open feedback"}
            </button>
            <button onClick={() => setToast(null)} className="rounded-lg border px-3 py-1.5 text-sm hover:bg-secondary">Later</button>
          </div>
        </div>
      )}
    </>
  );
}
