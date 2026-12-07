"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BarChart2,
  CheckCircle,
  TrendingUp,
  CheckSquare,
} from "lucide-react";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";

// ── Types ────────────────────────────────────────────────────────────────────

interface KpiData {
  liveRestaurants: number;
  mrr: number;
  ordersToday: number;
  trials: number;
  graceRestricted: number;
  openTickets: number;
}

interface Alert {
  id: string;
  severity: string;
  message: string;
  createdAt: string;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatIST(date: Date): string {
  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }) + " IST";
}

const CARD_STYLE: React.CSSProperties = {
  background: "var(--plt-surface)",
  border: "1px solid var(--plt-border)",
  borderRadius: 20,
  padding: 24,
};

// ── Skeleton ─────────────────────────────────────────────────────────────────

function SkeletonRow() {
  return (
    <div className="flex gap-3 items-center py-2">
      <div className="animate-pulse bg-[var(--plt-border)] rounded h-4 w-12" />
      <div className="animate-pulse bg-[var(--plt-border)] rounded h-4 flex-1" />
      <div className="animate-pulse bg-[var(--plt-border)] rounded h-4 w-20" />
    </div>
  );
}

// ── KPI card ─────────────────────────────────────────────────────────────────

function KpiCard({ label, value }: { label: string; value: string }) {
  return (
    <div style={CARD_STYLE}>
      <p className="text-xs font-medium mb-2" style={{ color: "var(--plt-muted)" }}>
        {label}
      </p>
      <p className="text-3xl font-bold" style={{ color: "var(--plt-gold)" }}>
        {value}
      </p>
    </div>
  );
}

// ── Severity badge ────────────────────────────────────────────────────────────

function SeverityBadge({ severity }: { severity: string }) {
  let bg = "rgba(59,130,246,0.15)";
  let color = "#60a5fa";
  if (severity === "S1") { bg = "rgba(239,68,68,0.15)"; color = "#f87171"; }
  if (severity === "S2") { bg = "rgba(245,158,11,0.15)"; color = "#fbbf24"; }
  return (
    <span
      className="inline-block rounded px-1.5 py-0.5 text-xs font-mono font-semibold shrink-0"
      style={{ background: bg, color }}
    >
      {severity}
    </span>
  );
}

// ── Extra data (billing chart, attention list, tasks) ────────────────────────

interface Extras {
  billing: { months: { month: string; billed: number; collected: number }[]; totals: { billed: number; collected: number } } | null;
  attention: {
    summary: { total: number; healthy: number; watch: number; atRisk: number };
    items: { id: string; name: string; score: number; band: string; reason: string | null }[];
  } | null;
  tasks: {
    open: number;
    overdue: number;
    items: { id: string; title: string; priority: string; status: string; dueAt: string | null; restaurant: string | null }[];
  } | null;
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
const monthLabel = (ym: string) =>
  new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "2-digit" });

function NotForRole() {
  return (
    <p className="text-sm" style={{ color: "var(--plt-muted)" }}>
      Not available for your role.
    </p>
  );
}

function BillingChart({ months }: { months: { month: string; billed: number; collected: number }[] }) {
  const max = Math.max(...months.flatMap((m) => [m.billed, m.collected]), 0);
  if (max === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-40 gap-2" style={{ color: "var(--plt-muted)" }}>
        <BarChart2 className="h-8 w-8" />
        <p className="text-sm">Nothing invoiced yet</p>
      </div>
    );
  }
  const bar = (value: number, color: string, title: string) => (
    <div
      title={title}
      style={{ flex: 1, height: `${Math.max((value / max) * 100, value > 0 ? 2 : 0)}%`, background: color, borderRadius: "3px 3px 0 0", opacity: value > 0 ? 1 : 0.15 }}
    />
  );
  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 14, height: 150 }}>
        {months.map((m) => (
          <div key={m.month} style={{ flex: 1, height: "100%", display: "flex", alignItems: "flex-end", gap: 3 }}>
            {bar(m.billed, "var(--plt-gold)", `${monthLabel(m.month)}: invoiced ${rupees(m.billed)}`)}
            {bar(m.collected, "var(--plt-success, #22c55e)", `${monthLabel(m.month)}: collected ${rupees(m.collected)}`)}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 14, marginTop: 6 }}>
        {months.map((m) => (
          <div key={m.month} className="text-xs" style={{ flex: 1, textAlign: "center", color: "var(--plt-muted)" }}>
            {monthLabel(m.month)}
          </div>
        ))}
      </div>
      <div className="flex gap-4 mt-3 text-xs" style={{ color: "var(--plt-muted)" }}>
        <span><span style={{ color: "var(--plt-gold)" }}>■</span> Invoiced</span>
        <span><span style={{ color: "var(--plt-success, #22c55e)" }}>■</span> Collected</span>
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function PlatformDashboardPage() {
  const router = useRouter();
  const { data: user, isLoading, isError, error } = usePlatformCurrentUser();

  // KPI state
  const [kpi, setKpi] = useState<KpiData>({
    liveRestaurants: 0, mrr: 0, ordersToday: 0, trials: 0, graceRestricted: 0, openTickets: 0,
  });

  // Extra cards: billing chart, restaurants needing attention, ops tasks
  const [extras, setExtras] = useState<Extras | null>(null);

  // Alerts state
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [alertsLoading, setAlertsLoading] = useState(true);

  // Timestamp
  const [now] = useState(() => new Date());

  // Auth guard
  useEffect(() => {
    if (!isError) return;
    const err = error as (Error & { status?: number; code?: string }) | null;
    if (err?.code === "MFA_SETUP_REQUIRED" || err?.status === 403) {
      router.replace("/platform/2fa-setup");
      return;
    }
    router.replace("/login");
  }, [isError, error, router]);

  useEffect(() => {
    if (
      user &&
      user.require2fa === true &&
      !user.twoFactorEnabled &&
      (user.role === "SUPER_ADMIN" || user.role === "PLATFORM_ADMIN")
    ) {
      router.replace("/platform/2fa-setup");
    }
  }, [user, router]);

  // Fetch KPI
  useEffect(() => {
    if (!user) return;
    fetch("/api/platform/kpi", { credentials: "include" })
      .then((r) => r.ok ? r.json() : null)
      .then((data) => { if (data) setKpi(data); })
      .catch(() => {/* keep zeros */});
  }, [user]);

  // Fetch alerts
  useEffect(() => {
    if (!user) return;
    setAlertsLoading(true);
    fetch("/api/platform/alerts?resolved=false&limit=20", { credentials: "include" })
      .then((r) => r.ok ? r.json() : [])
      .then((data: Alert[]) => setAlerts(Array.isArray(data) ? data : []))
      .catch(() => setAlerts([]))
      .finally(() => setAlertsLoading(false));
  }, [user]);

  // Fetch the extra cards
  useEffect(() => {
    if (!user) return;
    fetch("/api/platform/dashboard/extras", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: Extras | null) => setExtras(data ?? { billing: null, attention: null, tasks: null }))
      .catch(() => setExtras({ billing: null, attention: null, tasks: null }));
  }, [user]);

  if (isLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <p style={{ color: "var(--plt-muted)" }}>Loading…</p>
      </div>
    );
  }

  if (!user) return null;

  const canOpenControlCentre = ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT_AGENT"].includes(user.role);

  const kpiCards = [
    { label: "Live restaurants", value: String(kpi.liveRestaurants) },
    { label: "MRR", value: `₹${kpi.mrr.toLocaleString("en-IN")}` },
    { label: "Orders today", value: String(kpi.ordersToday) },
    { label: "Trials", value: String(kpi.trials) },
    { label: "Grace / restricted", value: String(kpi.graceRestricted) },
    { label: "Open tickets", value: String(kpi.openTickets) },
  ];

  return (
    <div className="p-8 flex flex-col gap-8">
      {/* Page heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: "var(--plt-text)" }}>
            Ops dashboard
          </h1>
          <p className="text-sm mt-1" style={{ color: "var(--plt-muted)" }}>
            As of {formatIST(now)}
          </p>
        </div>

        {/* Action buttons */}
        <div className="flex items-center gap-3">
          <span title="Coming soon">
            <button
              disabled
              className="rounded-lg px-4 py-2 text-sm font-medium opacity-50 cursor-not-allowed"
              style={{ background: "var(--plt-surface)", color: "var(--plt-text)", border: "1px solid var(--plt-border)" }}
            >
              Weekly digest
            </button>
          </span>
          {canOpenControlCentre ? (
            <Link
              href="/platform/control-centre"
              className="rounded-lg px-4 py-2 text-sm font-medium"
              style={{ background: "var(--plt-gold-dim)", color: "var(--plt-gold)", border: "1px solid var(--plt-border)", textDecoration: "none" }}
            >
              Open control centre
            </Link>
          ) : (
            <span title="Not available for your role">
              <button
                disabled
                className="rounded-lg px-4 py-2 text-sm font-medium opacity-50 cursor-not-allowed"
                style={{ background: "var(--plt-gold-dim)", color: "var(--plt-gold)", border: "1px solid var(--plt-border)" }}
              >
                Open control centre
              </button>
            </span>
          )}
        </div>
      </div>

      {/* KPI grid */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        {kpiCards.map((c) => (
          <KpiCard key={c.label} label={c.label} value={c.value} />
        ))}
      </div>

      {/* MRR chart + Open alerts */}
      <div className="flex flex-col lg:flex-row gap-4">
        {/* Billing chart — 2/3 */}
        <div className="flex-[2]" style={CARD_STYLE}>
          <h2 className="text-base font-semibold mb-1" style={{ color: "var(--plt-text)" }}>
            Billing, last 6 months
          </h2>
          <p className="text-xs mb-4" style={{ color: "var(--plt-muted)" }}>
            Invoiced (with GST) and collected, by month.
          </p>
          {!extras ? (
            <SkeletonRow />
          ) : extras.billing === null ? (
            <NotForRole />
          ) : (
            <BillingChart months={extras.billing.months} />
          )}
        </div>

        {/* Open alerts — 1/3 */}
        <div className="flex-[1]" style={CARD_STYLE}>
          <h2 className="text-base font-semibold mb-4" style={{ color: "var(--plt-text)" }}>
            Open alerts
          </h2>
          {alertsLoading ? (
            <div className="flex flex-col gap-2">
              <SkeletonRow />
              <SkeletonRow />
              <SkeletonRow />
            </div>
          ) : alerts.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-32 gap-2" style={{ color: "var(--plt-muted)" }}>
              <CheckCircle className="h-6 w-6" />
              <p className="text-sm">No open alerts</p>
            </div>
          ) : (
            <ul className="flex flex-col gap-3">
              {alerts.map((a) => (
                <li key={a.id} className="flex items-start gap-2">
                  <SeverityBadge severity={a.severity} />
                  <div className="min-w-0">
                    <p className="text-sm" style={{ color: "var(--plt-text)" }}>{a.message}</p>
                    <p className="text-xs mt-0.5" style={{ color: "var(--plt-muted)" }}>
                      {formatIST(new Date(a.createdAt))}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Restaurants needing attention + Ops tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div style={CARD_STYLE}>
          <h2 className="text-base font-semibold mb-1" style={{ color: "var(--plt-text)" }}>
            Needs attention
          </h2>
          <p className="text-xs mb-4" style={{ color: "var(--plt-muted)" }}>
            Restaurants with the lowest health scores.
          </p>
          {!extras ? (
            <SkeletonRow />
          ) : extras.attention === null ? (
            <NotForRole />
          ) : extras.attention.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-24 gap-2" style={{ color: "var(--plt-muted)" }}>
              <TrendingUp className="h-6 w-6" />
              <p className="text-sm">{extras.attention.summary.total === 0 ? "No restaurants yet" : "Every restaurant is healthy"}</p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {extras.attention.items.map((r) => (
                <li key={r.id} className="flex items-center gap-3 text-sm">
                  <span
                    className="inline-block rounded px-1.5 py-0.5 text-xs font-mono font-semibold shrink-0"
                    style={{
                      background: r.band === "AT_RISK" ? "rgba(239,68,68,0.15)" : "rgba(245,158,11,0.15)",
                      color: r.band === "AT_RISK" ? "#f87171" : "#fbbf24",
                    }}
                  >
                    {r.score}
                  </span>
                  <Link href={`/platform/restaurants/${r.id}`} className="font-medium truncate" style={{ color: "var(--plt-text)", textDecoration: "none" }}>
                    {r.name}
                  </Link>
                  <span className="text-xs truncate" style={{ color: "var(--plt-muted)" }}>{r.reason ?? ""}</span>
                </li>
              ))}
            </ul>
          )}
          {extras?.attention && (
            <Link href="/platform/health-scores" className="text-xs mt-4 inline-block" style={{ color: "var(--plt-gold)", textDecoration: "none" }}>
              All health scores →
            </Link>
          )}
        </div>
        <div style={CARD_STYLE}>
          <h2 className="text-base font-semibold mb-1" style={{ color: "var(--plt-text)" }}>
            Ops tasks
          </h2>
          <p className="text-xs mb-4" style={{ color: "var(--plt-muted)" }}>
            {extras?.tasks ? `${extras.tasks.open} open${extras.tasks.overdue > 0 ? `, ${extras.tasks.overdue} overdue` : ""}` : "Open tasks, urgent first."}
          </p>
          {!extras ? (
            <SkeletonRow />
          ) : extras.tasks === null ? (
            <NotForRole />
          ) : extras.tasks.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-24 gap-2" style={{ color: "var(--plt-muted)" }}>
              <CheckSquare className="h-6 w-6" />
              <p className="text-sm">No pending tasks</p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {extras.tasks.items.map((t) => (
                <li key={t.id} className="flex items-center gap-3 text-sm">
                  <span
                    className="inline-block rounded px-1.5 py-0.5 text-xs font-semibold shrink-0"
                    style={{
                      background: t.priority === "HIGH" ? "rgba(239,68,68,0.15)" : "rgba(59,130,246,0.15)",
                      color: t.priority === "HIGH" ? "#f87171" : "#60a5fa",
                    }}
                  >
                    {t.priority}
                  </span>
                  <span className="font-medium truncate" style={{ color: "var(--plt-text)" }}>{t.title}</span>
                  <span className="text-xs truncate" style={{ color: "var(--plt-muted)" }}>
                    {[t.restaurant, t.dueAt ? `due ${new Date(t.dueAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" })}` : null].filter(Boolean).join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {extras?.tasks && (
            <Link href="/platform/ops-tasks" className="text-xs mt-4 inline-block" style={{ color: "var(--plt-gold)", textDecoration: "none" }}>
              Open ops tasks →
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
