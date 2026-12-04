"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";

interface Summary {
  ordersToday: number;
  gmvToday: number;
  restaurantsToday: number;
  cancelledToday: number;
  orders7d: number;
  gmv7d: number;
  orders30d: number;
  gmv30d: number;
}
interface Daily {
  from: string;
  to: string;
  custom: boolean;
  days: number;
  series: { date: string; orders: number; gmv: number }[];
  totals: { orders: number; gmv: number };
}
interface RestaurantRow {
  id: string;
  name: string;
  status: string;
  orders: number;
  paidOrders: number;
  gmv: number;
  avgOrderValue: number;
  lastOrderAt: string | null;
}

const PAGE = 25;
const PRESETS = [7, 30, 90];
const DAY_MS = 86_400_000;

const inr = (n: number) =>
  `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const num = (n: number) => n.toLocaleString("en-IN");
const shortDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
const fullDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      })
    : "No orders";

const th: React.CSSProperties = { textAlign: "left", padding: "8px 10px", fontSize: 12, color: "var(--plt-muted)", fontWeight: 600 };
const thRight: React.CSSProperties = { ...th, textAlign: "right" };
const td: React.CSSProperties = { padding: "10px", fontSize: 13, borderTop: "1px solid var(--plt-border)" };
const tdRight: React.CSSProperties = { ...td, textAlign: "right" };

const Skeleton = ({ h = 20, w = "100%" }: { h?: number; w?: number | string }) => (
  <div
    aria-hidden
    style={{ height: h, width: w, borderRadius: 6, background: "var(--plt-border)", opacity: 0.5 }}
  />
);

function Card({ label, value, sub }: { label: string; value: string | null; sub?: string }) {
  return (
    <div style={{ ...planCard, marginBottom: 0, flex: "1 1 200px", minWidth: 180 }}>
      <div style={{ fontSize: 12, color: "var(--plt-muted)", marginBottom: 6 }}>{label}</div>
      {value === null ? (
        <Skeleton h={28} w={110} />
      ) : (
        <div style={{ fontSize: 26, fontWeight: 700, color: "var(--plt-text)" }}>{value}</div>
      )}
      {sub && value !== null && <div style={{ fontSize: 12, color: "var(--plt-muted)", marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

/** Bars of GMV per day. Plain CSS, so it follows the platform's dark and light themes. */
function GmvChart({ series }: { series: Daily["series"] }) {
  const max = Math.max(...series.map((p) => p.gmv), 0);
  if (max === 0) {
    return (
      <div style={{ padding: "32px 0", textAlign: "center", color: "var(--plt-muted)", fontSize: 13 }}>
        No paid orders in this range yet.
      </div>
    );
  }
  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: series.length > 45 ? 1 : 3, height: 160 }}>
        {series.map((p) => (
          <div
            key={p.date}
            title={`${shortDay(p.date)}: ${inr(p.gmv)} from ${num(p.orders)} orders`}
            style={{
              flex: 1,
              minWidth: 2,
              height: `${Math.max((p.gmv / max) * 100, p.gmv > 0 ? 2 : 0)}%`,
              background: "var(--plt-gold)",
              borderRadius: "3px 3px 0 0",
              opacity: p.gmv > 0 ? 1 : 0.15,
            }}
          />
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 11, color: "var(--plt-muted)" }}>
        <span>{shortDay(series[0].date)}</span>
        <span>Highest day {inr(max)}</span>
        <span>{shortDay(series[series.length - 1].date)}</span>
      </div>
    </div>
  );
}

export default function OrdersGmvPage() {
  const [preset, setPreset] = useState<number | "custom">(30);
  const todayIst = useMemo(() => new Date(Date.now() + 19_800_000).toISOString().slice(0, 10), []);
  const [fromInput, setFromInput] = useState("");
  const [toInput, setToInput] = useState("");
  const [applied, setApplied] = useState<{ from: string; to: string } | null>(null);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [daily, setDaily] = useState<Daily | null>(null);
  const [rows, setRows] = useState<RestaurantRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // The last 7, 30 or 90 days, or a custom from..to (Indian dates, both days included).
  const rangeQuery =
    preset === "custom" && applied ? `from=${applied.from}&to=${applied.to}` : `days=${preset === "custom" ? 30 : preset}`;

  const choosePreset = (r: number | "custom") => {
    setPage(0);
    setRangeError(null);
    if (r === "custom") {
      const from = new Date(Date.parse(todayIst) - 29 * DAY_MS).toISOString().slice(0, 10);
      setFromInput(from);
      setToInput(todayIst);
      setApplied({ from, to: todayIst });
    }
    setPreset(r);
  };

  const applyCustom = () => {
    setRangeError(null);
    if (!fromInput || !toInput) return setRangeError("Choose both dates.");
    if (fromInput > toInput) return setRangeError("The start date must not be after the end date.");
    if ((Date.parse(toInput) - Date.parse(fromInput)) / DAY_MS + 1 > 366) return setRangeError("Choose at most 366 days.");
    setPage(0);
    setApplied({ from: fromInput, to: toInput });
  };

  const rangeLabel = daily
    ? daily.custom
      ? `${fullDay(daily.from)} to ${fullDay(daily.to)}`
      : `last ${daily.days} days`
    : "…";

  const load = useCallback(async () => {
    setError(null);
    try {
      const qs = new URLSearchParams({ take: String(PAGE), skip: String(page * PAGE) });
      if (query) qs.set("search", query);
      const [s, d, r] = await Promise.all([
        platformRequest<Summary>("orders/summary"),
        platformRequest<Daily>(`orders/daily?${rangeQuery}`),
        platformRequest<{ data: RestaurantRow[]; total: number }>(`orders/restaurants?${rangeQuery}&${qs}`),
      ]);
      setSummary(s);
      setDaily(d);
      setRows(r.data);
      setTotal(r.total);
    } catch (e) {
      setError((e as Error).message);
      setRows([]);
    }
  }, [rangeQuery, page, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const lastPage = Math.max(Math.ceil(total / PAGE) - 1, 0);

  return (
    <div style={{ padding: 24, maxWidth: 1200 }}>
      <h1 style={{ margin: 0, fontSize: 24, color: "var(--plt-text)" }}>Orders and GMV</h1>
      <p style={{ margin: "6px 0 20px", fontSize: 13, color: "var(--plt-muted)" }}>
        GMV is the total of paid orders. Cancelled orders are not counted. Days are Indian Standard Time. Only totals
        are shown here, never what a guest ordered.
      </p>

      {error && (
        <div role="alert" style={{ ...planCard, color: "var(--plt-danger, #ef4444)", marginBottom: 16 }}>
          {error}
        </div>
      )}

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
        <Card
          label="Orders today"
          value={summary ? num(summary.ordersToday) : null}
          sub={summary ? `${num(summary.restaurantsToday)} restaurants · ${num(summary.cancelledToday)} cancelled` : undefined}
        />
        <Card label="GMV today" value={summary ? inr(summary.gmvToday) : null} />
        <Card
          label="GMV last 7 days"
          value={summary ? inr(summary.gmv7d) : null}
          sub={summary ? `${num(summary.orders7d)} orders` : undefined}
        />
        <Card
          label="GMV last 30 days"
          value={summary ? inr(summary.gmv30d) : null}
          sub={summary ? `${num(summary.orders30d)} orders` : undefined}
        />
      </div>

      <div style={{ ...planCard, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, gap: 12, flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontSize: 16, color: "var(--plt-text)" }}>
            GMV per day{daily ? ` · ${rangeLabel} · ${inr(daily.totals.gmv)} from ${num(daily.totals.orders)} orders` : ""}
          </h2>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {PRESETS.map((r) => (
              <button
                key={r}
                onClick={() => choosePreset(r)}
                aria-pressed={preset === r}
                style={{
                  ...planButton,
                  borderColor: preset === r ? "var(--plt-gold)" : "var(--plt-border)",
                  color: preset === r ? "var(--plt-gold)" : "var(--plt-text)",
                }}
              >
                {r} days
              </button>
            ))}
            <button
              onClick={() => choosePreset("custom")}
              aria-pressed={preset === "custom"}
              style={{
                ...planButton,
                borderColor: preset === "custom" ? "var(--plt-gold)" : "var(--plt-border)",
                color: preset === "custom" ? "var(--plt-gold)" : "var(--plt-text)",
              }}
            >
              Custom dates
            </button>
          </div>
        </div>
        {preset === "custom" && (
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap", marginBottom: 14 }}>
            <label style={{ fontSize: 12, color: "var(--plt-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
              From
              <input
                type="date"
                value={fromInput}
                max={todayIst}
                onChange={(e) => setFromInput(e.target.value)}
                style={{ ...planInput, colorScheme: "light dark" }}
              />
            </label>
            <label style={{ fontSize: 12, color: "var(--plt-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
              To
              <input
                type="date"
                value={toInput}
                max={todayIst}
                onChange={(e) => setToInput(e.target.value)}
                style={{ ...planInput, colorScheme: "light dark" }}
              />
            </label>
            <button onClick={applyCustom} style={planButton}>
              Apply
            </button>
            {rangeError && (
              <span role="alert" style={{ fontSize: 12, color: "var(--plt-danger, #ef4444)" }}>
                {rangeError}
              </span>
            )}
          </div>
        )}
        {daily ? <GmvChart series={daily.series} /> : <Skeleton h={160} />}
      </div>

      <div style={planCard}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 16, color: "var(--plt-text)" }}>Restaurants, {rangeLabel}</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(0);
              setQuery(search.trim());
            }}
            style={{ display: "flex", gap: 8 }}
          >
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search restaurant"
              aria-label="Search restaurant"
              style={{ ...planInput, width: 220 }}
            />
            <button type="submit" style={planButton}>
              Search
            </button>
          </form>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
            <thead>
              <tr>
                <th style={th}>Restaurant</th>
                <th style={thRight}>Orders</th>
                <th style={thRight}>Paid</th>
                <th style={thRight}>GMV</th>
                <th style={thRight}>Avg order</th>
                <th style={th}>Last order</th>
              </tr>
            </thead>
            <tbody>
              {rows === null &&
                [0, 1, 2, 3, 4].map((i) => (
                  <tr key={i}>
                    <td style={td} colSpan={6}>
                      <Skeleton />
                    </td>
                  </tr>
                ))}
              {rows !== null && rows.length === 0 && (
                <tr>
                  <td style={{ ...td, textAlign: "center", color: "var(--plt-muted)" }} colSpan={6}>
                    {query ? "No restaurant matches this search." : "No restaurants yet."}
                  </td>
                </tr>
              )}
              {rows?.map((r) => (
                <tr key={r.id}>
                  <td style={td}>
                    <Link href={`/platform/restaurants/${r.id}`} style={{ color: "var(--plt-text)", fontWeight: 600, textDecoration: "none" }}>
                      {r.name}
                    </Link>
                    {r.status !== "ACTIVE" && (
                      <span style={{ marginLeft: 8, fontSize: 11, color: "var(--plt-muted)" }}>{r.status}</span>
                    )}
                  </td>
                  <td style={tdRight}>{num(r.orders)}</td>
                  <td style={tdRight}>{num(r.paidOrders)}</td>
                  <td style={{ ...tdRight, fontWeight: 600 }}>{inr(r.gmv)}</td>
                  <td style={tdRight}>{r.paidOrders > 0 ? inr(r.avgOrderValue) : "–"}</td>
                  <td style={{ ...td, color: "var(--plt-muted)" }}>{when(r.lastOrderAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {total > PAGE && (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, fontSize: 12, color: "var(--plt-muted)" }}>
            <span>
              {page * PAGE + 1}–{Math.min((page + 1) * PAGE, total)} of {num(total)}
            </span>
            <div style={{ display: "flex", gap: 8 }}>
              <button style={planButton} disabled={page === 0} onClick={() => setPage((p) => Math.max(p - 1, 0))}>
                Previous
              </button>
              <button style={planButton} disabled={page >= lastPage} onClick={() => setPage((p) => Math.min(p + 1, lastPage))}>
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
