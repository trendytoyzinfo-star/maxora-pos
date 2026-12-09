"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { ContentReviewNotices } from "@/components/layout/content-review-notices";

interface Ticket {
  id: string;
  number: number;
  subject: string;
  status: "OPEN" | "PENDING" | "RESOLVED";
  statusLabel: string;
  requesterName: string | null;
  resolution: string | null;
  createdAt: string;
  updatedAt: string;
}
interface Message { id: string; fromSupport: boolean; authorName: string; body: string; createdAt: string }
interface TicketDetail extends Ticket { messages: Message[] }
interface SupportInfo { replyWithinHours: number; phone: string; email: string }
interface Feedback {
  id: string; type: string; rating: number | null; message: string; status: string;
  senderName: string | null; reply: string | null; repliedAt: string | null; createdAt: string;
}

const STEPS: Array<{ key: Ticket["status"]; label: string }> = [
  { key: "OPEN", label: "Received" },
  { key: "PENDING", label: "In progress" },
  { key: "RESOLVED", label: "Resolved" },
];
const FEEDBACK_TYPES = [
  { key: "IDEA", label: "Idea or suggestion" },
  { key: "BUG", label: "Something is not working" },
  { key: "PRAISE", label: "Something you like" },
  { key: "OTHER", label: "Other" },
];
const FEEDBACK_STATUS: Record<string, string> = { NEW: "Received", PLANNED: "Planned", DONE: "Done", DISMISSED: "Closed" };

const card = "rounded-xl border bg-card p-4";
const input = "w-full rounded-lg border bg-background px-3 py-2 text-sm";
const primary = "rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50";
const secondary = "rounded-lg border px-3 py-2 text-sm hover:bg-secondary disabled:opacity-50";

const contactLine = (i: SupportInfo | null) => {
  const bits = [i?.phone && `call ${i.phone}`, i?.email && `email ${i.email}`].filter(Boolean);
  return bits.length ? ` If it is urgent, ${bits.join(" or ")}.` : "";
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

function Progress({ status }: { status: Ticket["status"] }) {
  const at = STEPS.findIndex((s) => s.key === status);
  return (
    <div className="flex items-center gap-2" aria-label={`Ticket status: ${STEPS[at]?.label}`}>
      {STEPS.map((s, i) => (
        <div key={s.key} className="flex items-center gap-2">
          <span
            className={`flex h-6 items-center rounded-full px-3 text-xs font-medium ${
              i < at ? "bg-primary/20 text-primary" : i === at ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
            }`}
          >
            {i < at ? "✓ " : ""}{s.label}
          </span>
          {i < STEPS.length - 1 && <span className="h-px w-4 bg-border" />}
        </div>
      ))}
    </div>
  );
}

export default function HelpCenterPage() {
  const [tab, setTab] = useState<"tickets" | "feedback">("tickets");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ subject: "", message: "" });
  const [reply, setReply] = useState("");
  const [info, setInfo] = useState<SupportInfo | null>(null);

  const [feedback, setFeedback] = useState<Feedback[] | null>(null);
  const [fb, setFb] = useState({ type: "IDEA", rating: "", message: "" });

  const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

  const loadTickets = useCallback(async () => {
    try { setTickets(await api.get<Ticket[]>("/support/tickets")); } catch (e) { setError(message(e)); }
  }, []);
  const loadFeedback = useCallback(async () => {
    try { setFeedback(await api.get<Feedback[]>("/support/feedback")); } catch (e) { setError(message(e)); }
  }, []);
  const loadDetail = useCallback(async (id: string) => {
    try { setDetail(await api.get<TicketDetail>(`/support/tickets/${id}`)); } catch (e) { setError(message(e)); }
  }, []);

  useEffect(() => { void loadTickets(); void loadFeedback(); }, [loadTickets, loadFeedback]);
  useEffect(() => { api.get<SupportInfo>("/support/info").then(setInfo).catch(() => undefined); }, []);
  // Links from the bell: /help-center?ticket=<id> or ?tab=feedback
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const id = q.get("ticket");
    if (id) { setTab("tickets"); setOpenId(id); }
    else if (q.get("tab") === "feedback") setTab("feedback");
  }, []);
  useEffect(() => { if (openId) void loadDetail(openId); else setDetail(null); }, [openId, loadDetail]);

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }

  const createTicket = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const t = await api.post<TicketDetail>("/support/tickets", form);
      setForm({ subject: "", message: "" });
      setCreating(false);
      setNotice(`Ticket #${t.number} was sent. We will reply here and it will be resolved within the next ${info?.replyWithinHours ?? 24} hours.${contactLine(info)}`);
      await loadTickets();
      setOpenId(t.id);
    });
  };

  const sendReply = () =>
    void run(async () => {
      await api.post(`/support/tickets/${openId}/messages`, { body: reply });
      setReply("");
      await Promise.all([loadTickets(), loadDetail(openId as string)]);
    });

  const sendFeedback = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.post("/support/feedback", { type: fb.type, rating: fb.rating === "" ? null : Number(fb.rating), message: fb.message });
      setFb({ type: "IDEA", rating: "", message: "" });
      setNotice("Thank you. Your feedback was sent.");
      await loadFeedback();
    });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
      <div>
        <h1 className="text-xl font-semibold">Help and feedback</h1>
        <p className="text-sm text-muted-foreground">
          Tell us about a problem or an idea. We reply here, so check back. The owner can see everything the team sends.
        </p>
      </div>

      <div className="flex gap-2">
        <button className={tab === "tickets" ? primary : secondary} onClick={() => setTab("tickets")}>Support tickets</button>
        <button className={tab === "feedback" ? primary : secondary} onClick={() => setTab("feedback")}>Feedback</button>
        <a href="/help-center/guides" className={secondary}>Guides</a>
        <a href="/menu-templates" className={secondary}>Menu templates</a>
      </div>

      <ContentReviewNotices />
      <div className="rounded-xl border bg-secondary/50 p-3 text-sm">
        We aim to resolve every ticket within {info?.replyWithinHours ?? 24} hours.
        {info && (info.phone || info.email) ? (
          <> For anything urgent, contact us{info.phone && <> on <span className="font-medium">{info.phone}</span></>}{info.phone && info.email && " or"}{info.email && <> at <span className="font-medium">{info.email}</span></>}.</>
        ) : null}
      </div>

      {error && <div className="text-sm text-destructive">{error}</div>}
      {notice && <div className="text-sm text-primary">{notice}</div>}

      {tab === "tickets" && (
        <div className="space-y-4">
          <div>
            <button className={primary} onClick={() => setCreating((v) => !v)}>{creating ? "Close" : "Raise a ticket"}</button>
          </div>

          {creating && (
            <form onSubmit={createTicket} className={`${card} space-y-3`}>
              <label className="block text-sm">Subject
                <input required minLength={3} maxLength={120} className={`${input} mt-1`} placeholder="For example: Kitchen printer is not printing"
                  value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
              </label>
              <label className="block text-sm">What is happening?
                <textarea required rows={4} className={`${input} mt-1`} placeholder="Tell us what you see, and when it started."
                  value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
              </label>
              <button type="submit" className={primary} disabled={busy}>Send ticket</button>
            </form>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              {tickets === null ? <div className="text-sm text-muted-foreground">Loading…</div> :
                tickets.length === 0 ? <div className={`${card} text-sm text-muted-foreground`}>No tickets yet. Use “Raise a ticket” when you need help.</div> :
                tickets.map((t) => (
                  <button key={t.id} onClick={() => setOpenId(t.id)}
                    className={`${card} block w-full text-left ${openId === t.id ? "border-primary" : ""}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-medium">#{t.number} {t.subject}</div>
                      <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-xs">{t.statusLabel}</span>
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">{t.requesterName ? `${t.requesterName} · ` : ""}updated {when(t.updatedAt)}</div>
                  </button>
                ))}
            </div>

            {openId && (
              <div className={`${card} space-y-3`}>
                {!detail ? <div className="text-sm text-muted-foreground">Loading…</div> : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold">#{detail.number} {detail.subject}</div>
                      <button className="text-xs text-muted-foreground underline" onClick={() => setOpenId(null)}>Close</button>
                    </div>
                    <Progress status={detail.status} />
                    {detail.status === "RESOLVED" && detail.resolution && (
                      <div className="rounded-lg bg-secondary p-3 text-sm"><span className="font-medium">What we did:</span> {detail.resolution}</div>
                    )}
                    <div className="max-h-80 space-y-2 overflow-y-auto">
                      {detail.messages.map((m) => (
                        <div key={m.id} className={`rounded-lg p-3 text-sm ${m.fromSupport ? "bg-primary/10" : "bg-secondary"}`}>
                          <div className="text-xs text-muted-foreground">{m.authorName} · {when(m.createdAt)}</div>
                          <div className="mt-1 whitespace-pre-wrap">{m.body}</div>
                        </div>
                      ))}
                    </div>
                    <div>
                      <textarea rows={3} className={input} placeholder={detail.status === "RESOLVED" ? "Not fixed? Write here and we will reopen it." : "Add a message"}
                        value={reply} onChange={(e) => setReply(e.target.value)} />
                      <button className={`${primary} mt-2`} disabled={busy || !reply.trim()} onClick={sendReply}>
                        {detail.status === "RESOLVED" ? "Reopen with this message" : "Send message"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "feedback" && (
        <div className="space-y-4">
          <form onSubmit={sendFeedback} className={`${card} space-y-3`}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">What is it about?
                <select className={`${input} mt-1`} value={fb.type} onChange={(e) => setFb({ ...fb, type: e.target.value })}>
                  {FEEDBACK_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select>
              </label>
              <label className="block text-sm">How is the app for you? (optional)
                <select className={`${input} mt-1`} value={fb.rating} onChange={(e) => setFb({ ...fb, rating: e.target.value })}>
                  <option value="">No rating</option>
                  {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{"★".repeat(n)}{"☆".repeat(5 - n)}</option>)}
                </select>
              </label>
            </div>
            <label className="block text-sm">Your feedback
              <textarea required rows={3} className={`${input} mt-1`} value={fb.message} onChange={(e) => setFb({ ...fb, message: e.target.value })} />
            </label>
            <button type="submit" className={primary} disabled={busy}>Send feedback</button>
          </form>

          <div className="space-y-2">
            {feedback === null ? <div className="text-sm text-muted-foreground">Loading…</div> :
              feedback.length === 0 ? <div className="text-sm text-muted-foreground">You have not sent any feedback yet.</div> :
              feedback.map((f) => (
                <div key={f.id} className={card}>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="rounded-full bg-secondary px-2 py-0.5">{FEEDBACK_TYPES.find((t) => t.key === f.type)?.label ?? f.type}</span>
                    {f.rating !== null && <span>{"★".repeat(f.rating)}{"☆".repeat(5 - f.rating)}</span>}
                    <span>{f.senderName ? `${f.senderName} · ` : ""}{when(f.createdAt)}</span>
                    <span className="ml-auto rounded-full bg-secondary px-2 py-0.5">{FEEDBACK_STATUS[f.status] ?? f.status}</span>
                  </div>
                  <div className="mt-2 whitespace-pre-wrap text-sm">{f.message}</div>
                  {f.reply && (
                    <div className="mt-3 rounded-lg bg-primary/10 p-3 text-sm">
                      <div className="text-xs text-muted-foreground">Maxora Support{f.repliedAt ? ` · ${when(f.repliedAt)}` : ""}</div>
                      <div className="mt-1 whitespace-pre-wrap">{f.reply}</div>
                    </div>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
