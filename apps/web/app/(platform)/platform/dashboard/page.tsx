"use client";

import { useEffect, useState } from "react";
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

// ── Main page ─────────────────────────────────────────────────────────────────

export default function PlatformDashboardPage() {
  const router = useRouter();
  const { data: user, isLoading, isError, error } = usePlatformCurrentUser();

  // KPI state
  const [kpi, setKpi] = useState<KpiData>({
    liveRestaurants: 0, mrr: 0, ordersToday: 0, trials: 0, graceRestricted: 0, openTickets: 0,
  });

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

  if (isLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <p style={{ color: "var(--plt-muted)" }}>Loading…</p>
      </div>
    );
  }

  if (!user) return null;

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
          <span title="Coming soon">
            <button
              disabled
              className="rounded-lg px-4 py-2 text-sm font-medium opacity-50 cursor-not-allowed"
              style={{ background: "var(--plt-gold-dim)", color: "var(--plt-gold)", border: "1px solid var(--plt-border)" }}
            >
              Open control centre
            </button>
          </span>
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
        {/* MRR chart — 2/3 */}
        <div className="flex-[2]" style={CARD_STYLE}>
          <h2 className="text-base font-semibold mb-4" style={{ color: "var(--plt-text)" }}>
            MRR chart
          </h2>
          <div className="flex flex-col items-center justify-center h-40 gap-2" style={{ color: "var(--plt-muted)" }}>
            <BarChart2 className="h-8 w-8" />
            <p className="text-sm">No data yet</p>
          </div>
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

      {/* Health score movers + Ops tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div style={CARD_STYLE}>
          <h2 className="text-base font-semibold mb-4" style={{ color: "var(--plt-text)" }}>
            Health score movers
          </h2>
          <div className="flex flex-col items-center justify-center h-32 gap-2" style={{ color: "var(--plt-muted)" }}>
            <TrendingUp className="h-6 w-6" />
            <p className="text-sm">No data yet</p>
          </div>
        </div>
        <div style={CARD_STYLE}>
          <h2 className="text-base font-semibold mb-4" style={{ color: "var(--plt-text)" }}>
            Ops tasks
          </h2>
          <div className="flex flex-col items-center justify-center h-32 gap-2" style={{ color: "var(--plt-muted)" }}>
            <CheckSquare className="h-6 w-6" />
            <p className="text-sm">No pending tasks</p>
          </div>
        </div>
      </div>
    </div>
  );
}
