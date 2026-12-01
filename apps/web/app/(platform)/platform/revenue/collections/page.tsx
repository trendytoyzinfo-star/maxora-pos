"use client";

import React, { useCallback, useEffect, useState } from "react";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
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
  invoice, canWrite, onClose, onChanged,
}: { invoice: Invoice; canWrite: boolean; onClose: () => void; onChanged: (i: Invoice) => void }) {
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

  const line = (l: string, v: string, bold = false) => (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", fontWeight: bold ? 700 : 400, color: "var(--plt-text)", fontSize: 14 }}>
      <span>{l}</span><span>{v}</span>
    </div>
  );

  return (
    <Modal title={invoice.number} onClose={onClose}>
      <style>{`@media print { body * { visibility: hidden !important; } .invoice-print, .invoice-print * { visibility: visible !important; } .invoice-print { position: absolute; left: 0; top: 0; width: 100%; color: #000 !important; background: #fff !important; padding: 24px; } .no-print { display: none !important; } }`}</style>

      <div className="invoice-print">
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <div style={{ color: "var(--plt-text)", fontSize: 13 }}>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{invoice.gstApplied ? "Tax Invoice" : "Bill of Supply"}</div>
            <div>{invoice.supplierName ?? ""}</div>
            <div style={{ color: "var(--plt-muted)" }}>{invoice.supplierAddress ?? ""}</div>
            {invoice.supplierGstin && <div>GSTIN: {invoice.supplierGstin}</div>}
          </div>
          <div style={{ color: "var(--plt-text)", fontSize: 13, textAlign: "right" }}>
            <div>No: <b>{invoice.number}</b></div>
            <div>Issued: {day(invoice.issuedAt)}</div>
            <div>Due: {day(invoice.dueAt)}</div>
            <div className="no-print" style={{ marginTop: 6 }}><Badge {...st} /></div>
          </div>
        </div>

        <div style={{ margin: "16px 0", color: "var(--plt-text)", fontSize: 13 }}>
          <div style={{ color: "var(--plt-muted)" }}>Billed to</div>
          <div style={{ fontWeight: 600 }}>{invoice.customerName}</div>
          {invoice.customerGstin && <div>GSTIN: {invoice.customerGstin}</div>}
          <div style={{ marginTop: 6 }}>
            {invoice.planName ? `${invoice.planName} plan, ` : ""}{day(invoice.periodStart)} to {day(invoice.periodEnd)}
          </div>
        </div>

        <div style={{ borderTop: "1px solid var(--plt-border)", paddingTop: 8 }}>
          {line("Amount", inr(invoice.subtotalPaise))}
          {invoice.cgstPaise > 0 && line("CGST 9%", inr(invoice.cgstPaise))}
          {invoice.sgstPaise > 0 && line("SGST 9%", inr(invoice.sgstPaise))}
          {invoice.igstPaise > 0 && line("IGST 18%", inr(invoice.igstPaise))}
          {line("Total", inr(invoice.totalPaise), true)}
          {invoice.paidPaise > 0 && line("Paid", inr(invoice.paidPaise))}
          {invoice.status !== "VOID" && line("Balance due", inr(balance), true)}
        </div>
        {invoice.status === "VOID" && (
          <p style={{ color: "var(--plt-muted)", fontSize: 13 }}>Void. Reason: {invoice.voidReason}</p>
        )}
      </div>

      {!!invoice.payments?.length && (
        <div className="no-print" style={{ marginTop: 16 }}>
          <div style={{ fontSize: 12, color: "var(--plt-muted)", marginBottom: 6 }}>Payments</div>
          {invoice.payments.map((p) => (
            <div key={p.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--plt-text)", padding: "4px 0" }}>
              <span>{day(p.receivedAt)} · {p.method}{p.reference ? ` · ${p.reference}` : ""}</span>
              <span>{inr(p.amountPaise)}</span>
            </div>
          ))}
        </div>
      )}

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
