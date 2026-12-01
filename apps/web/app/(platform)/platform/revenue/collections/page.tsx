"use client";

import React, { useCallback, useEffect, useState } from "react";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { BrandLogo } from "@/components/ui/brand-logo";
import {
  planButton,
  planCard,
  planInput,
  platformRequest,
} from "@/lib/platform-plans";

const WRITE_ROLES = new Set(["SUPER_ADMIN", "BILLING_MANAGER"]);

interface Settings {
  gstEnabled: boolean;
  legalName: string | null;
  gstin: string | null;
  address: string | null;
  invoicePrefix: string;
  graceDays: number;
  letterhead?: Letterhead;
}
interface Letterhead {
  brandName: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  upiId: string | null;
  bankDetails: string | null;
}
interface Summary {
  mrrInr: number;
  collectedThisMonthPaise: number;
  outstandingPaise: number;
  overdueCount: number;
  settings: Settings;
}
interface Invoice {
  id: string;
  number: string;
  restaurantId: string;
  restaurantName?: string;
  planName: string | null;
  periodStart: string;
  periodEnd: string;
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  paidPaise: number;
  gstApplied: boolean;
  status: "ISSUED" | "PAID" | "VOID";
  customerName: string;
  customerGstin: string | null;
  supplierName: string | null;
  supplierGstin: string | null;
  supplierAddress: string | null;
  issuedAt: string;
  dueAt: string;
  voidReason: string | null;
  payments?: { id: string; amountPaise: number; method: string; reference: string | null; receivedAt: string }[];
}
interface RestaurantOption { id: string; name: string }

const inr = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

function statusOf(i: Invoice): { text: string; color: string } {
  if (i.status === "VOID") return { text: "VOID", color: "var(--plt-muted)" };
  if (i.status === "PAID") return { text: "PAID", color: "var(--plt-success, #22c55e)" };
  if (new Date(i.dueAt).getTime() < Date.now()) return { text: "OVERDUE", color: "var(--plt-danger, #ef4444)" };
  return { text: i.paidPaise > 0 ? "PARTIAL" : "ISSUED", color: "var(--plt-gold)" };
}

const Badge = ({ text, color }: { text: string; color: string }) => (
  <span style={{ color, border: `1px solid ${color}`, borderRadius: 999, padding: "2px 10px", fontSize: 11, fontWeight: 700 }}>
    {text}
  </span>
);

const th: React.CSSProperties = { textAlign: "left", padding: "8px 10px", fontSize: 12, color: "var(--plt-muted)", fontWeight: 600 };
const td: React.CSSProperties = { padding: "10px", fontSize: 13, borderTop: "1px solid var(--plt-border)" };

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60, padding: 16 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ ...planCard, marginBottom: 0, width: "min(720px, 100%)", maxHeight: "90vh", overflow: "auto" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h2 style={{ margin: 0, fontSize: 18, color: "var(--plt-text)" }}>{title}</h2>
          <button onClick={onClose} style={planButton} aria-label="Close">Close</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function CollectionsPage() {
  const { data: me } = usePlatformCurrentUser();
  const canWrite = !!me && WRITE_ROLES.has(me.role);

  const [summary, setSummary] = useState<Summary | null>(null);
  const [rows, setRows] = useState<Invoice[] | null>(null);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState("");
  const [month, setMonth] = useState("");
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [detail, setDetail] = useState<Invoice | null>(null);
  const PAGE = 25;

  const load = useCallback(async () => {
    setError(null);
    try {
      const qs = new URLSearchParams({ take: String(PAGE), skip: String(page * PAGE) });
      if (status) qs.set("status", status);
      if (month) qs.set("month", month);
      const [s, l] = await Promise.all([
        platformRequest<Summary>("billing/summary"),
        platformRequest<{ data: Invoice[]; total: number }>(`billing/invoices?${qs}`),
      ]);
      setSummary(s);
      setRows(l.data);
      setTotal(l.total);
    } catch (e) {
      setError((e as Error).message);
      setRows([]);
    }
  }, [status, month, page]);

  useEffect(() => { void load(); }, [load]);

  const openDetail = async (id: string) => {
    try {
      setDetail(await platformRequest<Invoice>(`billing/invoices/${id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const cards = summary
    ? [
        { label: "MRR", value: `₹${summary.mrrInr.toLocaleString("en-IN")}` },
        { label: "Collected this month", value: inr(summary.collectedThisMonthPaise) },
        { label: "Outstanding", value: inr(summary.outstandingPaise) },
        { label: "Overdue / grace restaurants", value: String(summary.overdueCount) },
      ]
    : [];

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: 24, color: "var(--plt-text)" }}>SaaS collections</h1>
        {canWrite && (
          <button onClick={() => setShowCreate(true)} style={{ ...planButton, background: "var(--plt-gold)", color: "#0B1220", border: "none" }}>
            Create invoice
          </button>
        )}
      </div>

      {error && <p role="alert" style={{ color: "var(--plt-danger, #ef4444)" }}>{error}</p>}

      {summary && !summary.settings.gstEnabled && (
        <div style={{ ...planCard, padding: 14, borderColor: "var(--plt-gold)" }}>
          <span style={{ color: "var(--plt-text)", fontSize: 13 }}>
            PLATFORM_GSTIN is not set, so invoices are issued as a <b>Bill of Supply</b> with no GST. Set PLATFORM_GSTIN,
            PLATFORM_LEGAL_NAME and PLATFORM_ADDRESS in the backend .env to issue GST invoices.
          </span>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16, marginBottom: 20 }}>
        {!summary
          ? [0, 1, 2, 3].map((n) => <div key={n} style={{ ...planCard, marginBottom: 0, height: 84, opacity: 0.5 }} aria-busy="true" />)
          : cards.map((c) => (
              <div key={c.label} style={{ ...planCard, marginBottom: 0 }}>
                <div style={{ fontSize: 12, color: "var(--plt-muted)" }}>{c.label}</div>
                <div style={{ fontSize: 24, fontWeight: 700, color: "var(--plt-text)", marginTop: 6 }}>{c.value}</div>
              </div>
            ))}
      </div>

      <div style={planCard}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
          <select value={status} onChange={(e) => { setPage(0); setStatus(e.target.value); }} style={{ ...planInput, width: 180 }} aria-label="Status filter">
            <option value="">All statuses</option>
            <option value="ISSUED">Issued</option>
            <option value="OVERDUE">Overdue</option>
            <option value="PAID">Paid</option>
            <option value="VOID">Void</option>
          </select>
          <input type="month" value={month} onChange={(e) => { setPage(0); setMonth(e.target.value); }} style={{ ...planInput, width: 170 }} aria-label="Month filter" />
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 680 }}>
            <thead>
              <tr>
                <th style={th}>Invoice</th><th style={th}>Restaurant</th><th style={th}>Issued</th><th style={th}>Due</th>
                <th style={th}>Total</th><th style={th}>Balance</th><th style={th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows === null && [0, 1, 2].map((n) => (
                <tr key={n}><td colSpan={7} style={{ ...td, opacity: 0.4 }}>Loading…</td></tr>
              ))}
              {rows?.length === 0 && (
                <tr><td colSpan={7} style={{ ...td, color: "var(--plt-muted)", textAlign: "center", padding: 28 }}>No invoices yet.</td></tr>
              )}
              {rows?.map((i) => {
                const st = statusOf(i);
                return (
                  <tr key={i.id} onClick={() => openDetail(i.id)} style={{ cursor: "pointer" }}>
                    <td style={{ ...td, color: "var(--plt-gold-text, var(--plt-gold))", fontWeight: 600 }}>{i.number}</td>
                    <td style={{ ...td, color: "var(--plt-text)" }}>{i.restaurantName}</td>
                    <td style={{ ...td, color: "var(--plt-muted)" }}>{day(i.issuedAt)}</td>
                    <td style={{ ...td, color: "var(--plt-muted)" }}>{day(i.dueAt)}</td>
                    <td style={{ ...td, color: "var(--plt-text)" }}>{inr(i.totalPaise)}</td>
                    <td style={{ ...td, color: "var(--plt-text)" }}>{i.status === "VOID" ? "–" : inr(i.totalPaise - i.paidPaise)}</td>
                    <td style={td}><Badge {...st} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, fontSize: 13, color: "var(--plt-muted)" }}>
          <span>{total} invoice{total === 1 ? "" : "s"}</span>
          <span style={{ display: "flex", gap: 8 }}>
            <button disabled={page === 0} onClick={() => setPage(page - 1)} style={planButton}>Previous</button>
            <button disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)} style={planButton}>Next</button>
          </span>
        </div>
      </div>

      {showCreate && (
        <CreateInvoice
          onClose={() => setShowCreate(false)}
          onDone={(inv) => { setShowCreate(false); void load(); setDetail(inv); }}
        />
      )}
      {detail && (
        <InvoiceDetail
          invoice={detail}
          settings={summary?.settings ?? null}
          canWrite={canWrite}
          onClose={() => setDetail(null)}
          onChanged={(inv) => { setDetail(inv); void load(); }}
        />
      )}
    </div>
  );
}

function CreateInvoice({ onClose, onDone }: { onClose: () => void; onDone: (i: Invoice) => void }) {
  const [options, setOptions] = useState<RestaurantOption[]>([]);
  const [restaurantId, setRestaurantId] = useState("");
  const [amount, setAmount] = useState("");
  const [dueInDays, setDueInDays] = useState("7");
  const [stateCode, setStateCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    platformRequest<{ data: RestaurantOption[] }>("restaurants?take=200&sort=name")
      .then((r) => setOptions(r.data))
      .catch((e) => setError((e as Error).message));
  }, []);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { restaurantId, dueInDays: Number(dueInDays) };
      if (amount.trim()) body.amountInr = Number(amount);
      if (stateCode.trim()) body.customerStateCode = stateCode.trim();
      onDone(await platformRequest<Invoice>("billing/invoices", "POST", body));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const label: React.CSSProperties = { fontSize: 12, color: "var(--plt-muted)", display: "block", margin: "12px 0 4px" };
  return (
    <Modal title="Create invoice" onClose={onClose}>
      <label style={label}>Restaurant</label>
      <select value={restaurantId} onChange={(e) => setRestaurantId(e.target.value)} style={planInput}>
        <option value="">Select a restaurant</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      <label style={label}>Amount before GST (₹). Leave empty to use the plan price</label>
      <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" style={planInput} />
      <label style={label}>Due in (days)</label>
      <input value={dueInDays} onChange={(e) => setDueInDays(e.target.value)} inputMode="numeric" style={planInput} />
      <label style={label}>Customer GST state code (optional, 2 digits. Taken from the branch GSTIN if empty)</label>
      <input value={stateCode} onChange={(e) => setStateCode(e.target.value)} maxLength={2} style={{ ...planInput, width: 100 }} />
      {error && <p role="alert" style={{ color: "var(--plt-danger, #ef4444)", fontSize: 13 }}>{error}</p>}
      <div style={{ marginTop: 16 }}>
        <button disabled={busy || !restaurantId} onClick={submit} style={{ ...planButton, background: "var(--plt-gold)", color: "#0B1220", border: "none" }}>
          {busy ? "Creating…" : "Create and issue invoice"}
        </button>
      </div>
    </Modal>
  );
}

function InvoiceDetail({
  invoice, settings, canWrite, onClose, onChanged,
}: { invoice: Invoice; settings: Settings | null; canWrite: boolean; onClose: () => void; onChanged: (i: Invoice) => void }) {
  const [mode, setMode] = useState<null | "pay" | "void">(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("UPI");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const balance = invoice.totalPaise - invoice.paidPaise;
  const st = statusOf(invoice);

  const run = async (path: string, body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      onChanged(await platformRequest<Invoice>(path, "POST", body));
      setMode(null);
      setAmount(""); setReference(""); setReason("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={invoice.number} onClose={onClose}>
      <InvoiceLetterhead invoice={invoice} settings={settings} balance={balance} status={st} />

      <div className="no-print" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 20 }}>
        <button onClick={() => window.print()} style={planButton}>Print</button>
        {canWrite && invoice.status === "ISSUED" && (
          <button onClick={() => { setMode("pay"); setAmount((balance / 100).toFixed(2)); }} style={planButton}>Record payment</button>
        )}
        {canWrite && invoice.status === "ISSUED" && invoice.paidPaise === 0 && (
          <button onClick={() => setMode("void")} style={planButton}>Void</button>
        )}
      </div>

      {mode === "pay" && (
        <div className="no-print" style={{ marginTop: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" aria-label="Amount (₹)" placeholder="Amount (₹)" style={planInput} />
            <select value={method} onChange={(e) => setMethod(e.target.value)} style={planInput} aria-label="Method">
              <option>UPI</option><option>BANK</option><option>CASH</option><option>OTHER</option>
            </select>
            <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / reference" style={planInput} />
          </div>
          <button
            disabled={busy}
            onClick={() => run(`billing/invoices/${invoice.id}/payments`, { amountInr: Number(amount), method, reference })}
            style={{ ...planButton, marginTop: 10, background: "var(--plt-gold)", color: "#0B1220", border: "none" }}
          >
            {busy ? "Saving…" : "Save payment"}
          </button>
        </div>
      )}
      {mode === "void" && (
        <div className="no-print" style={{ marginTop: 16 }}>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" style={planInput} />
          <button disabled={busy || reason.trim().length < 5} onClick={() => run(`billing/invoices/${invoice.id}/void`, { reason })} style={{ ...planButton, marginTop: 10 }}>
            {busy ? "Voiding…" : "Void invoice"}
          </button>
        </div>
      )}
      {error && <p role="alert" className="no-print" style={{ color: "var(--plt-danger, #ef4444)", fontSize: 13 }}>{error}</p>}
    </Modal>
  );
}

// ── Printable letterhead ───────────────────────────────────────────────────
// Always rendered as white paper (same on dark and light theme) so the screen
// preview matches what prints. Colours are forced in print with
// print-color-adjust so the navy band and gold accents survive.

const NAVY = "#0B1220";
const GOLD = "#D4AF37";
const INK = "#1F2937";
const MUTED = "#6B7280";
const LINE = "#E5E7EB";

const PRINT_CSS = `
.invoice-paper { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
@media print {
  @page { size: A4; margin: 0; }
  html, body { background: #fff !important; }
  body * { visibility: hidden !important; }
  .invoice-paper, .invoice-paper * { visibility: visible !important; }
  .invoice-paper {
    position: absolute !important; left: 0; top: 0;
    width: 210mm !important; min-height: 297mm;
    margin: 0 !important; border: none !important; border-radius: 0 !important; box-shadow: none !important;
  }
  .no-print { display: none !important; }
}`;

const STATUS_PRINT: Record<string, { bg: string; fg: string }> = {
  PAID: { bg: "#DCFCE7", fg: "#166534" },
  PARTIAL: { bg: "#FEF3C7", fg: "#92400E" },
  ISSUED: { bg: "#DBEAFE", fg: "#1E40AF" },
  OVERDUE: { bg: "#FEE2E2", fg: "#991B1B" },
  VOID: { bg: "#F3F4F6", fg: "#4B5563" },
};

function InvoiceLetterhead({
  invoice, settings, balance, status,
}: { invoice: Invoice; settings: Settings | null; balance: number; status: { text: string } }) {
  const lh = settings?.letterhead;
  const companyName = invoice.supplierName || lh?.brandName || "Maxora";
  const contact = [lh?.phone, lh?.email, lh?.website].filter(Boolean) as string[];
  const pill = STATUS_PRINT[status.text] ?? STATUS_PRINT.ISSUED;
  const isVoid = invoice.status === "VOID";
  const hasPayInfo = !isVoid && balance > 0 && !!(lh?.upiId || lh?.bankDetails);

  const label: React.CSSProperties = { fontSize: 10, letterSpacing: 1.2, textTransform: "uppercase", color: MUTED, fontWeight: 700 };
  const cell: React.CSSProperties = { padding: "10px 12px", fontSize: 13, color: INK, borderBottom: `1px solid ${LINE}` };
  const head: React.CSSProperties = { padding: "9px 12px", fontSize: 11, letterSpacing: 0.8, textTransform: "uppercase", color: "#fff", fontWeight: 700, textAlign: "left" };
  const row = (l: string, v: string) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "6px 12px", fontSize: 13, color: INK }}>
      <span style={{ color: MUTED }}>{l}</span><span>{v}</span>
    </div>
  );

  return (
    <div
      className="invoice-paper"
      style={{
        position: "relative", background: "#fff", color: INK, borderRadius: 10, overflow: "hidden",
        border: `1px solid ${LINE}`, fontFamily: "inherit", display: "flex", flexDirection: "column",
      }}
    >
      <style>{PRINT_CSS}</style>

      {isVoid && (
        <div aria-hidden style={{
          position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center",
          pointerEvents: "none", zIndex: 1,
        }}>
          <span style={{ fontSize: 120, fontWeight: 900, color: "rgba(220,38,38,.12)", transform: "rotate(-28deg)", letterSpacing: 12 }}>VOID</span>
        </div>
      )}

      {/* Header band */}
      <div style={{ background: NAVY, color: "#fff", padding: "22px 28px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 20, flexWrap: "wrap" }}>
        <BrandLogo variant="full" width={150} alt={companyName} />
        <div style={{ textAlign: "right", fontSize: 12, lineHeight: 1.6, maxWidth: 340 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: GOLD, letterSpacing: 0.3 }}>{companyName}</div>
          {invoice.supplierAddress && <div style={{ color: "#CBD5E1", whiteSpace: "pre-line" }}>{invoice.supplierAddress}</div>}
          {contact.length > 0 && <div style={{ color: "#CBD5E1" }}>{contact.join("  ·  ")}</div>}
          {invoice.supplierGstin && <div style={{ color: "#fff", fontWeight: 600 }}>GSTIN: {invoice.supplierGstin}</div>}
        </div>
      </div>
      <div style={{ height: 5, background: `linear-gradient(90deg, ${GOLD}, #F5E7A8 60%, ${GOLD})` }} />

      <div style={{ padding: "26px 28px 20px", flex: 1, position: "relative", zIndex: 2 }}>
        {/* Title + meta */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 24, fontWeight: 800, color: NAVY, letterSpacing: 2 }}>
              {invoice.gstApplied ? "TAX INVOICE" : "BILL OF SUPPLY"}
            </div>
            <span style={{
              display: "inline-block", marginTop: 8, padding: "3px 12px", borderRadius: 999,
              background: pill.bg, color: pill.fg, fontSize: 11, fontWeight: 800, letterSpacing: 1,
            }}>{status.text}</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "auto auto", columnGap: 16, rowGap: 4, fontSize: 13 }}>
            <span style={{ color: MUTED }}>Invoice no.</span><b style={{ color: NAVY }}>{invoice.number}</b>
            <span style={{ color: MUTED }}>Issue date</span><span>{day(invoice.issuedAt)}</span>
            <span style={{ color: MUTED }}>Due date</span><span>{day(invoice.dueAt)}</span>
          </div>
        </div>

        {/* Billed to + period */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, marginTop: 22 }}>
          <div style={{ background: "#F8FAFC", borderLeft: `4px solid ${GOLD}`, borderRadius: 6, padding: "12px 14px" }}>
            <div style={label}>Billed to</div>
            <div style={{ fontSize: 15, fontWeight: 700, color: NAVY, marginTop: 4 }}>{invoice.customerName}</div>
            {invoice.customerGstin && <div style={{ fontSize: 12, marginTop: 2 }}>GSTIN: {invoice.customerGstin}</div>}
          </div>
          <div style={{ background: "#F8FAFC", borderLeft: `4px solid ${NAVY}`, borderRadius: 6, padding: "12px 14px" }}>
            <div style={label}>Subscription period</div>
            <div style={{ fontSize: 14, fontWeight: 600, marginTop: 4 }}>{day(invoice.periodStart)} – {day(invoice.periodEnd)}</div>
            {invoice.planName && <div style={{ fontSize: 12, marginTop: 2, color: MUTED }}>{invoice.planName} plan · billed monthly</div>}
          </div>
        </div>

        {/* Items */}
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 22 }}>
          <thead>
            <tr style={{ background: NAVY }}>
              <th style={{ ...head, width: 36 }}>#</th>
              <th style={head}>Description</th>
              <th style={{ ...head, textAlign: "right" }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={cell}>1</td>
              <td style={cell}>
                <div style={{ fontWeight: 600 }}>Maxora POS subscription{invoice.planName ? ` — ${invoice.planName} plan` : ""}</div>
                <div style={{ fontSize: 12, color: MUTED }}>{day(invoice.periodStart)} to {day(invoice.periodEnd)}</div>
              </td>
              <td style={{ ...cell, textAlign: "right" }}>{inr(invoice.subtotalPaise)}</td>
            </tr>
          </tbody>
        </table>

        {/* Totals */}
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
          <div style={{ width: "min(320px, 100%)" }}>
            {row("Subtotal", inr(invoice.subtotalPaise))}
            {invoice.cgstPaise > 0 && row("CGST 9%", inr(invoice.cgstPaise))}
            {invoice.sgstPaise > 0 && row("SGST 9%", inr(invoice.sgstPaise))}
            {invoice.igstPaise > 0 && row("IGST 18%", inr(invoice.igstPaise))}
            <div style={{
              display: "flex", justifyContent: "space-between", padding: "10px 12px", marginTop: 4,
              background: NAVY, color: "#fff", borderRadius: 6, fontWeight: 800, fontSize: 15,
            }}>
              <span>Total</span><span style={{ color: GOLD }}>{inr(invoice.totalPaise)}</span>
            </div>
            {invoice.paidPaise > 0 && row("Paid", `− ${inr(invoice.paidPaise)}`)}
            {!isVoid && (
              <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 12px", fontWeight: 800, fontSize: 14, color: balance > 0 ? "#B91C1C" : "#166534", borderTop: `2px solid ${LINE}`, marginTop: 4 }}>
                <span>Balance due</span><span>{inr(balance)}</span>
              </div>
            )}
          </div>
        </div>

        {isVoid && (
          <p style={{ fontSize: 13, color: "#991B1B", marginTop: 12 }}>This invoice is void. Reason: {invoice.voidReason}</p>
        )}

        {/* Payments received */}
        {!!invoice.payments?.length && (
          <div style={{ marginTop: 22 }}>
            <div style={label}>Payments received</div>
            <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 6 }}>
              <tbody>
                {invoice.payments.map((p) => (
                  <tr key={p.id}>
                    <td style={{ ...cell, padding: "7px 0" }}>{day(p.receivedAt)}</td>
                    <td style={{ ...cell, padding: "7px 0" }}>{p.method}{p.reference ? ` · ${p.reference}` : ""}</td>
                    <td style={{ ...cell, padding: "7px 0", textAlign: "right" }}>{inr(p.amountPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pay-to + signatory */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 20, flexWrap: "wrap", marginTop: 28 }}>
          <div style={{ fontSize: 12, lineHeight: 1.7, maxWidth: 360 }}>
            {hasPayInfo && (
              <>
                <div style={label}>Payment details</div>
                {lh?.upiId && <div>UPI: <b>{lh.upiId}</b></div>}
                {lh?.bankDetails && <div style={{ whiteSpace: "pre-line" }}>{lh.bankDetails}</div>}
                <div style={{ color: MUTED }}>Please mention <b>{invoice.number}</b> as the reference.</div>
              </>
            )}
          </div>
          <div style={{ textAlign: "center", fontSize: 12, minWidth: 180 }}>
            <div style={{ fontWeight: 700, color: NAVY }}>For {companyName}</div>
            <div style={{ height: 36 }} />
            <div style={{ borderTop: `1px solid ${INK}`, paddingTop: 4, color: MUTED }}>Authorised signatory</div>
          </div>
        </div>
      </div>

      {/* Footer band */}
      <div style={{ borderTop: `3px solid ${GOLD}`, background: NAVY, color: "#CBD5E1", padding: "10px 28px", fontSize: 11, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <span style={{ color: GOLD, fontWeight: 700 }}>Thank you for your business</span>
        <span>This is a computer-generated invoice.</span>
      </div>
    </div>
  );
}
