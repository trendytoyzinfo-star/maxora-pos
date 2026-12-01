"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  limitText,
  planButton,
  planCard,
  planInput,
  platformRequest,
  type Plan,
} from "@/lib/platform-plans";

interface Subscription {
  plan: Plan | null;
  status: string;
  trialState: "NONE" | "TRIAL" | "GRACE" | "RESTRICTED";
  trialEndsAt: string | null;
  graceDays: number;
  usage: { branches: number; staff: number; tables: number };
}

const STATE_TEXT: Record<Subscription["trialState"], string> = {
  NONE: "Not on a trial",
  TRIAL: "On trial",
  GRACE: "Trial ended (grace period)",
  RESTRICTED: "Restricted: new staff and tables are blocked",
};

interface BillingInvoice {
  id: string;
  number: string;
  totalPaise: number;
  paidPaise: number;
  status: "ISSUED" | "PAID" | "VOID";
  dueAt: string;
}

/** Subscription billing status and invoices. Hidden for roles without billing access. */
function RestaurantBilling({ restaurantId }: { restaurantId: string }) {
  const [data, setData] = useState<{ billingStatus: string; invoices: BillingInvoice[] } | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    platformRequest<{ billingStatus: string; invoices: BillingInvoice[] }>(`billing/restaurants/${restaurantId}`)
      .then(setData)
      .catch(() => setDenied(true));
  }, [restaurantId]);

  if (denied) return null;
  const money = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
  return (
    <div style={planCard}>
      <h3 style={{ margin: "0 0 4px", fontSize: 16, color: "var(--plt-text)" }}>Billing</h3>
      <p style={{ margin: "0 0 12px", fontSize: 13, color: "var(--plt-muted)" }}>
        Payment status: {data ? data.billingStatus : "Loading…"}. Manage invoices in SaaS collections.
      </p>
      {data && data.invoices.length === 0 && (
        <p style={{ fontSize: 13, color: "var(--plt-muted)", margin: 0 }}>No invoices yet.</p>
      )}
      {data?.invoices.map((i) => (
        <div key={i.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--plt-text)", padding: "6px 0", borderTop: "1px solid var(--plt-border)" }}>
          <span>{i.number}</span>
          <span>{money(i.totalPaise)} · {i.status === "ISSUED" && i.paidPaise > 0 ? "PARTIAL" : i.status}</span>
        </div>
      ))}
    </div>
  );
}

export function RestaurantPlanTab({
  restaurantId,
  canWrite,
  onChanged,
}: {
  restaurantId: string;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const [sub, setSub] = useState<Subscription | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [planId, setPlanId] = useState("");
  const [days, setDays] = useState("7");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, p] = await Promise.all([
        platformRequest<Subscription>(`restaurants/${restaurantId}/subscription`),
        platformRequest<Plan[]>("plans"),
      ]);
      setSub(s);
      setPlans(p);
      setPlanId(s.plan?.id ?? "");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [restaurantId]);

  useEffect(() => { void load(); }, [load]);

  async function run(path: string, method: string, body?: unknown) {
    setSaving(true);
    setError(null);
    try {
      await platformRequest(`restaurants/${restaurantId}/${path}`, method, body);
      await load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (!sub) {
    return <div style={{ color: error ? "#ef4444" : "var(--plt-muted)", fontSize: 13 }}>{error ?? "Loading…"}</div>;
  }

  const selected = plans.find((p) => p.id === planId);
  const onTrial = sub.status === "TRIAL" && sub.trialEndsAt !== null;
  const rows = [
    { label: "Branches", used: sub.usage.branches, max: sub.plan?.maxBranches ?? null },
    { label: "Staff", used: sub.usage.staff, max: sub.plan?.maxStaff ?? null },
    { label: "Tables", used: sub.usage.tables, max: sub.plan?.maxTables ?? null },
  ];

  return (
    <>
      {error && <div style={{ color: "#ef4444", fontSize: 13, marginBottom: 12 }}>{error}</div>}

      <div style={{ ...planCard, color: "var(--plt-text)", fontSize: 13 }}>
        <div style={{ fontSize: 16, fontWeight: 700 }}>{sub.plan?.name ?? "No plan (no limits)"}</div>
        <div style={{ color: "var(--plt-muted)", marginTop: 4 }}>
          {STATE_TEXT[sub.trialState]}
          {sub.trialEndsAt &&
            ` · trial end: ${new Date(sub.trialEndsAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" })}`}
          {sub.trialState === "GRACE" && ` · ${sub.graceDays} days grace`}
        </div>
        <div style={{ marginTop: 14 }}>
          {rows.map((r) => (
            <div key={r.label} style={{ marginTop: 4, color: r.max !== null && r.used > r.max ? "#f59e0b" : undefined }}>
              {r.label}: {r.used} of {limitText(r.max)}
              {r.max !== null && r.used > r.max && " (over limit)"}
            </div>
          ))}
        </div>
      </div>

      {canWrite && sub.status !== "DELETED" && (
        <div style={planCard}>
          <select value={planId} onChange={(e) => setPlanId(e.target.value)} style={planInput}>
            <option value="">No plan</option>
            {plans
              .filter((p) => p.active || p.id === sub.plan?.id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (₹{p.monthlyPriceInr.toLocaleString("en-IN")} / month)
                </option>
              ))}
          </select>
          <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <button
              disabled={saving || planId === (sub.plan?.id ?? "")}
              onClick={() => run("plan", "PUT", { planId: planId || null })}
              style={{ ...planButton, color: "var(--plt-gold)" }}
            >
              Save plan
            </button>
            {sub.status === "ACTIVE" && selected && selected.trialDays > 0 && (
              <button
                disabled={saving}
                onClick={() => run("plan", "PUT", { planId: selected.id, startTrial: true })}
                style={planButton}
              >
                Start {selected.trialDays}-day trial
              </button>
            )}
          </div>

          {onTrial && (
            <div style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap", alignItems: "center" }}>
              <input
                type="number"
                min={1}
                max={90}
                value={days}
                onChange={(e) => setDays(e.target.value)}
                aria-label="Days to extend"
                style={{ ...planInput, width: 90 }}
              />
              <button disabled={saving} onClick={() => run("trial/extend", "POST", { days: Number(days) })} style={planButton}>
                Extend trial
              </button>
              <button disabled={saving} onClick={() => run("trial/end", "POST")} style={planButton}>
                End trial and activate
              </button>
            </div>
          )}
        </div>
      )}
      <RestaurantBilling restaurantId={restaurantId} />
    </>
  );
}
