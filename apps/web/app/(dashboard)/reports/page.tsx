"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, EyeOff, Printer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  getCategoryCounts,
  getCategoryReports,
  REPORT_CATEGORIES,
  REPORTS_CATALOG,
  type ReportCategoryId,
} from "@/components/reports/reports-catalog";
import { SchedulesPanel } from "@/components/reports/schedules-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { hasPermission, useCurrentUser } from "@/hooks/use-auth";
import { useBranch } from "@/hooks/use-branch";
import { api, ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

interface CatalogEntry {
  key: string;
  title: string;
  group: string;
}

interface ReportResult {
  key: string;
  title: string;
  columns: string[];
  rows: (string | number | null)[][];
  rowLinks?: (string | null)[];
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

const localIso = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export default function ReportsPage() {
  const router = useRouter();
  const { t } = useI18n();
  const { branchId } = useBranch();
  const { data: me } = useCurrentUser();
  const canExport = hasPermission(me?.user, "data.export");
  const [openCategory, setOpenCategory] = useState<ReportCategoryId | null>("sales");
  const [key, setKey] = useState("sales-daily");
  const [range, setRange] = useState(() => ({
    from: iso(new Date(Date.now() - 29 * 86_400_000)),
    to: iso(new Date()),
  }));
  const [creditSearch, setCreditSearch] = useState("");
  const [onlyOwing, setOnlyOwing] = useState(false);

  const { data: catalog } = useQuery({
    queryKey: ["reports", "catalog"],
    queryFn: () => api.get<CatalogEntry[]>("/reports"),
  });

  const isCreditLedger = key === "credit-ledger";
  const params = new URLSearchParams({
    branchId: branchId ?? "",
    from: range.from,
    to: range.to,
  });
  if (isCreditLedger) {
    if (creditSearch.trim()) params.set("search", creditSearch.trim());
    if (onlyOwing) params.set("onlyOwing", "true");
  }
  const qs = params.toString();

  const { data, isLoading, error } = useQuery({
    queryKey: [
      "reports",
      key,
      branchId,
      range.from,
      range.to,
      isCreditLedger ? creditSearch.trim() : "",
      isCreditLedger ? onlyOwing : false,
    ],
    queryFn: () => api.get<ReportResult>(`/reports/${key}?${qs}`),
    enabled: !!branchId && range.from <= range.to,
    retry: false,
  });

  const canViewSalesSummary = useMemo(
    () =>
      catalog
        ? catalog.some((c) => c.key === "sales-daily")
        : hasPermission(me?.user, "dashboard.sales.view"),
    [catalog, me?.user],
  );
  const summaryQs = `branchId=${branchId}&from=${range.from}&to=${range.to}`;
  const validRange = !!branchId && range.from <= range.to;

  const { data: dailySummary, isLoading: dailyLoading } = useQuery({
    queryKey: ["reports", "sales-daily", branchId, range.from, range.to],
    queryFn: () => api.get<ReportResult>(`/reports/sales-daily?${summaryQs}`),
    enabled: validRange && canViewSalesSummary,
    retry: false,
  });

  const { data: paymentsSummary, isLoading: paymentsLoading } = useQuery({
    queryKey: ["reports", "payment-methods", branchId, range.from, range.to],
    queryFn: () => api.get<ReportResult>(`/reports/payment-methods?${summaryQs}`),
    enabled: validRange && canViewSalesSummary,
    retry: false,
  });

  const { data: popularSummary, isLoading: popularLoading } = useQuery({
    queryKey: ["reports", "popular-items", branchId, range.from, range.to],
    queryFn: () => api.get<ReportResult>(`/reports/popular-items?${summaryQs}`),
    enabled: validRange && canViewSalesSummary,
    retry: false,
  });

  const serverTitles = useMemo(
    () => Object.fromEntries((catalog ?? []).map((c) => [c.key, c.title])),
    [catalog],
  );

  const allReportTitles = useMemo(() => {
    const fallback = Object.fromEntries(
      REPORTS_CATALOG.filter((r) => r.status === "live").map((r) => [r.id, r.label]),
    );
    return { ...fallback, ...serverTitles };
  }, [serverTitles]);

  const kpis = useMemo(() => {
    let totalSales = 0;
    let totalOrders = 0;
    for (const row of dailySummary?.rows ?? []) {
      totalOrders += Number(row[1] ?? 0);
      totalSales += Number(row[2] ?? 0);
    }
    const aov = totalOrders > 0 ? totalSales / totalOrders : 0;
    return { totalSales, totalOrders, aov };
  }, [dailySummary]);

  const catLabel = (labelKey: string, fallback: string) => {
    const translated = t(labelKey);
    return translated === labelKey ? fallback : translated;
  };

  const todayDate = localIso(0);
  const yesterdayDate = localIso(-1);
  const isTodayActive = range.from === todayDate && range.to === todayDate;
  const isYesterdayActive = range.from === yesterdayDate && range.to === yesterdayDate;

  const activeCategoryMeta = openCategory
    ? REPORT_CATEGORIES.find((c) => c.id === openCategory) ?? null
    : null;
  const activeCategoryReports = openCategory ? getCategoryReports(openCategory) : [];

  return (
    <div className="flex flex-col gap-6">
      {/* 1. Header: back button, title, subtitle, Today / Yesterday / date-range, Print / Download */}
      <div className="flex flex-col gap-4 print:hidden">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={t("reports.back")}
              onClick={() => {
                if (typeof window !== "undefined" && window.history.length > 1) {
                  router.back();
                } else {
                  router.push("/dashboard");
                }
              }}
              className="mt-1 shrink-0"
            >
              <ArrowLeft className="me-1.5 h-4 w-4 rtl:rotate-180" />
              <span>{t("reports.back")}</span>
            </Button>
            <div>
              <h1 className="text-[32px] font-semibold tracking-tight text-foreground">
                {t("reports.title")}
              </h1>
              <p className="text-sm text-muted-foreground">{t("reports.subtitle")}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={isTodayActive ? "default" : "outline"}
              size="sm"
              onClick={() => setRange({ from: todayDate, to: todayDate })}
            >
              {t("reports.today")}
            </Button>
            <Button
              type="button"
              variant={isYesterdayActive ? "default" : "outline"}
              size="sm"
              onClick={() => setRange({ from: yesterdayDate, to: yesterdayDate })}
            >
              {t("reports.yesterday")}
            </Button>
            <Input
              type="date"
              className="w-40"
              value={range.from}
              onChange={(e) => setRange({ ...range, from: e.target.value })}
            />
            <Input
              type="date"
              className="w-40"
              value={range.to}
              onChange={(e) => setRange({ ...range, to: e.target.value })}
            />
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="me-2 h-4 w-4" />
              <span>{t("reports.print")}</span>
            </Button>
            {canExport &&
              (["xlsx", "pdf", "csv"] as const).map((f) => (
                <a
                  key={f}
                  href={`/api/v1/reports/${key}/export?${qs}&format=${f}`}
                  className="inline-flex h-8 items-center rounded-lg border border-border px-3 text-sm hover:bg-secondary"
                >
                  <Download className="me-2 h-4 w-4" />
                  <span>{f === "xlsx" ? t("reports.excel") : f.toUpperCase()}</span>
                </a>
              ))}
          </div>
        </div>
      </div>

      {/* 2. 10 category cards in a grid (6 per row on desktop, compact square tiles) */}
      <section aria-label={t("reports.title")} className="flex max-w-4xl flex-col gap-3 print:hidden">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {REPORT_CATEGORIES.map((cat) => {
            const isOpen = openCategory === cat.id;
            const counts = getCategoryCounts(cat.id);
            const label = catLabel(cat.labelKey, cat.label);
            const countsText = t("reports.counts", { live: counts.live, upcoming: counts.upcoming });
            return (
              <button
                key={cat.id}
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenCategory(isOpen ? null : cat.id)}
                className={cn(
                  "flex aspect-[7/6] flex-col items-center justify-center gap-1.5 rounded-xl border p-2.5 text-center transition-colors",
                  isOpen
                    ? "border-2 border-primary bg-primary/10 text-foreground shadow-sm"
                    : "border-border bg-card text-foreground hover:bg-secondary/60",
                )}
              >
                <span className="text-2xl leading-none" aria-hidden="true">
                  {cat.icon}
                </span>
                <span className="line-clamp-2 text-xs font-medium leading-tight text-foreground">
                  {label}
                </span>
                <span className="text-[10px] leading-tight text-muted-foreground">
                  {countsText === "reports.counts"
                    ? `${counts.live} live · ${counts.upcoming} upcoming`
                    : countsText}
                </span>
              </button>
            );
          })}
        </div>

        {/* 3 & 4. Expandable category panel with 6-col compact grid (LIVE first, then UPCOMING) */}
        {activeCategoryMeta && (
          <Card className="flex flex-col gap-3 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
              <div className="flex items-center gap-2">
                <span className="text-lg leading-none" aria-hidden="true">
                  {activeCategoryMeta.icon}
                </span>
                <h2 className="text-sm font-semibold text-foreground">
                  {catLabel(activeCategoryMeta.labelKey, activeCategoryMeta.label)}
                </h2>
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {(() => {
                    const c = getCategoryCounts(activeCategoryMeta.id);
                    const txt = t("reports.counts", c);
                    return txt === "reports.counts" ? `${c.live} live · ${c.upcoming} upcoming` : txt;
                  })()}
                </Badge>
              </div>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setOpenCategory(null)}
              >
                <EyeOff className="me-1 h-3 w-3" />
                <span>{t("reports.hide") === "reports.hide" ? "Hide" : t("reports.hide")}</span>
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              {activeCategoryReports.map((item) => {
                if (item.status === "live") {
                  const title = serverTitles[item.id] ?? item.label;
                  const active = key === item.id;
                  const liveLabel = t("reports.live") === "reports.live" ? "Live" : t("reports.live");
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setKey(item.id)}
                      className={cn(
                        "relative flex aspect-[7/6] flex-col items-center justify-center gap-1.5 rounded-xl border p-2.5 text-center transition-colors",
                        active
                          ? "border-2 border-primary bg-primary/10 text-foreground shadow-sm"
                          : "border-border bg-card text-foreground hover:bg-secondary/60",
                      )}
                    >
                      <Badge
                        variant={active ? "default" : "secondary"}
                        className="absolute end-1.5 top-1.5 px-1.5 py-0 text-[9px] font-normal"
                      >
                        {liveLabel}
                      </Badge>
                      <span className="mt-2 text-xl leading-none" aria-hidden="true">
                        {item.icon}
                      </span>
                      <span className="line-clamp-2 text-[11px] font-medium leading-tight">
                        {title}
                      </span>
                    </button>
                  );
                }

                const upcomingLabel =
                  t("reports.upcoming") === "reports.upcoming" ? "Upcoming" : t("reports.upcoming");
                const comingSoonLabel =
                  t("reports.comingSoon") === "reports.comingSoon"
                    ? "Coming soon"
                    : t("reports.comingSoon");
                return (
                  <div
                    key={item.id}
                    aria-disabled="true"
                    title={comingSoonLabel}
                    className="relative flex aspect-[7/6] cursor-not-allowed flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border bg-card/50 p-2.5 text-center opacity-55 select-none"
                  >
                    <Badge
                      variant="outline"
                      className="absolute end-1.5 top-1.5 px-1.5 py-0 text-[9px] font-normal text-muted-foreground"
                    >
                      {upcomingLabel}
                    </Badge>
                    <span className="mt-2 text-xl leading-none" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="line-clamp-2 text-[11px] font-medium leading-tight text-muted-foreground">
                      {item.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>
        )}
      </section>

      {/* Active live report view (unchanged data fetching, filters, exports, and schedule) */}
      <div className="flex min-w-0 flex-col gap-4">
        {isCreditLedger && (
          <div className="flex flex-wrap items-center gap-3 print:hidden">
            <Input
              placeholder={t("reports.searchCustomerPh")}
              className="w-60"
              value={creditSearch}
              onChange={(e) => setCreditSearch(e.target.value)}
            />
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm text-foreground">
              <Checkbox
                checked={onlyOwing}
                onCheckedChange={(checked) => setOnlyOwing(Boolean(checked))}
              />
              <span>{t("reports.onlyOwing")}</span>
            </label>
          </div>
        )}

        <Card className="overflow-x-auto p-4">
          <h2 className="mb-3 text-lg font-semibold text-foreground">
            {data?.title ?? allReportTitles[key] ?? key}
          </h2>
          <p className="mb-3 hidden text-xs text-muted-foreground print:block">
            {range.from} to {range.to}
          </p>
          {isLoading ? (
            <Skeleton className="h-32" />
          ) : error ? (
            <p className="text-sm text-destructive">
              {error instanceof ApiError ? error.message : t("reports.loadError")}
            </p>
          ) : data && data.rows.length > 0 ? (
            <table className="w-full text-sm">
              <thead className="text-start text-xs text-muted-foreground">
                <tr>
                  {data.columns.map((c) => (
                    <th key={c} className="py-1 pe-4 text-start font-medium">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r, i) => {
                  const customerId = data.rowLinks?.[i] ?? null;
                  const isTotalRow = isCreditLedger && customerId === null && r[0] === "Total";
                  return (
                    <tr
                      key={i}
                      onClick={customerId ? () => router.push(`/customers/${customerId}`) : undefined}
                      className={cn(
                        "border-t border-border",
                        customerId && "cursor-pointer transition-colors hover:bg-secondary/60",
                        isTotalRow && "bg-secondary/30 font-semibold",
                      )}
                    >
                      {r.map((cell, j) => (
                        <td key={j} className="py-1.5 pe-4 text-start tabular-nums">
                          {cell ?? "—"}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t("reports.noData")}
            </p>
          )}
        </Card>

        {canExport && (
          <SchedulesPanel
            branchId={branchId}
            reportKey={key}
            titles={allReportTitles}
          />
        )}
      </div>

      {/* 5. Total Sales / Total Orders / AOV cards, Payment Methods block and Top Selling Items below */}
      {canViewSalesSummary && (
        <section aria-label={t("reports.overview")} className="flex flex-col gap-4 print:hidden">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="flex flex-col gap-1 p-4">
              <span className="text-xs font-medium text-muted-foreground">
                {t("reports.totalSales")}
              </span>
              {dailyLoading ? (
                <Skeleton className="mt-1 h-7 w-28" />
              ) : (
                <span className="text-2xl font-semibold tabular-nums text-foreground">
                  {formatCurrency(kpis.totalSales)}
                </span>
              )}
            </Card>
            <Card className="flex flex-col gap-1 p-4">
              <span className="text-xs font-medium text-muted-foreground">
                {t("reports.totalOrders")}
              </span>
              {dailyLoading ? (
                <Skeleton className="mt-1 h-7 w-20" />
              ) : (
                <span className="text-2xl font-semibold tabular-nums text-foreground">
                  {kpis.totalOrders}
                </span>
              )}
            </Card>
            <Card className="flex flex-col gap-1 p-4">
              <span className="text-xs font-medium text-muted-foreground">
                {t("reports.aov")}
              </span>
              {dailyLoading ? (
                <Skeleton className="mt-1 h-7 w-24" />
              ) : (
                <span className="text-2xl font-semibold tabular-nums text-foreground">
                  {formatCurrency(kpis.aov)}
                </span>
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="flex flex-col gap-3 p-4">
              <h3 className="text-base font-semibold text-foreground">
                {t("reports.paymentMethods")}
              </h3>
              {paymentsLoading ? (
                <Skeleton className="h-28" />
              ) : paymentsSummary && paymentsSummary.rows.length > 0 ? (
                <div className="flex flex-col divide-y divide-border text-sm">
                  {paymentsSummary.rows.map((row, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-3 py-2">
                      <span className="text-foreground">{String(row[0] ?? "—")}</span>
                      <div className="flex items-center gap-4 tabular-nums">
                        <span className="text-xs text-muted-foreground">{row[1] ?? 0}</span>
                        <span className="font-medium text-foreground">
                          {formatCurrency(Number(row[2] ?? 0))}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-4 text-sm text-muted-foreground">{t("reports.noData")}</p>
              )}
            </Card>

            <Card className="flex flex-col gap-3 p-4">
              <h3 className="text-base font-semibold text-foreground">
                {t("reports.topSellingItems")}
              </h3>
              {popularLoading ? (
                <Skeleton className="h-28" />
              ) : popularSummary && popularSummary.rows.length > 0 ? (
                <div className="flex flex-col divide-y divide-border text-sm">
                  {popularSummary.rows.slice(0, 8).map((row, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-3 py-2">
                      <span className="truncate text-foreground">{String(row[0] ?? "—")}</span>
                      <div className="flex items-center gap-4 tabular-nums">
                        <span className="text-xs text-muted-foreground">×{row[1] ?? 0}</span>
                        <span className="font-medium text-foreground">
                          {formatCurrency(Number(row[2] ?? 0))}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-4 text-sm text-muted-foreground">{t("reports.noData")}</p>
              )}
            </Card>
          </div>
        </section>
      )}
    </div>
  );
}
