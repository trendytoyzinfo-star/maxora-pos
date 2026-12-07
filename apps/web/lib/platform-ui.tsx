"use client";

import React, { useEffect, useState } from "react";
import { planButton, planCard } from "@/lib/platform-plans";

/** Small shared pieces for the platform admin pages. */

export const IST = { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" } as const;
export const IST_TIME = { ...IST, hour: "2-digit", minute: "2-digit" } as const;

export const fmtDay = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", IST) : "–";
export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-IN", IST_TIME) : "–";

export function ago(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs} h ago`;
  return `${Math.round(hrs / 24)} days ago`;
}

/** Builds ?a=1&b=2, leaving out empty values. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export const muted: React.CSSProperties = { color: "var(--plt-muted)", fontSize: 12 };
export const th: React.CSSProperties = {
  textAlign: "left", padding: "10px 12px", fontSize: 11, textTransform: "uppercase",
  letterSpacing: "0.06em", color: "var(--plt-muted)", borderBottom: "1px solid var(--plt-border)", whiteSpace: "nowrap",
};
export const td: React.CSSProperties = {
  padding: "10px 12px", fontSize: 13, color: "var(--plt-text)", borderBottom: "1px solid var(--plt-border)", verticalAlign: "top",
};

export function Page({ title, subtitle, actions, children }: {
  title: string; subtitle?: string; actions?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-start", marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "var(--plt-text)" }}>{title}</h1>
          {subtitle && <div style={{ ...muted, marginTop: 4, maxWidth: 640 }}>{subtitle}</div>}
        </div>
        {actions}
      </div>
      {children}
    </div>
  );
}

export function ErrorBar({ message, onClose }: { message: string | null; onClose?: () => void }) {
  if (!message) return null;
  return (
    <div style={{ color: "#ef4444", fontSize: 13, marginBottom: 12, display: "flex", gap: 8, alignItems: "center" }}>
      <span>{message}</span>
      {onClose && <button onClick={onClose} style={{ ...planButton, padding: "2px 8px", fontSize: 11 }}>Dismiss</button>}
    </div>
  );
}

export function Tile({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div style={{ ...planCard, marginBottom: 0, padding: 16 }}>
      <div style={muted}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color: "var(--plt-text)", marginTop: 2 }}>{value}</div>
      {hint && <div style={{ ...muted, marginTop: 2 }}>{hint}</div>}
    </div>
  );
}

export function Tiles({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginBottom: 20 }}>
      {children}
    </div>
  );
}

const TONES = {
  ok: { bg: "rgba(34,197,94,0.15)", fg: "#4ade80" },
  warn: { bg: "rgba(245,158,11,0.15)", fg: "#fbbf24" },
  bad: { bg: "rgba(239,68,68,0.15)", fg: "#f87171" },
  info: { bg: "rgba(212,175,55,0.15)", fg: "var(--plt-gold)" },
  neutral: { bg: "rgba(148,163,184,0.15)", fg: "var(--plt-muted)" },
} as const;
export type Tone = keyof typeof TONES;

export function Pill({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span style={{ background: TONES[tone].bg, color: TONES[tone].fg, borderRadius: 99, padding: "2px 9px", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: {
  value: T; onChange: (v: T) => void; items: Array<{ key: T; label: string; count?: number }>;
}) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {items.map((i) => (
        <button
          key={i.key}
          onClick={() => onChange(i.key)}
          style={{
            ...planButton,
            color: value === i.key ? "var(--plt-gold)" : "var(--plt-text)",
            borderColor: value === i.key ? "var(--plt-gold)" : "var(--plt-border)",
          }}
        >
          {i.label}{i.count !== undefined ? ` (${i.count})` : ""}
        </button>
      ))}
    </div>
  );
}

export function Pager({ total, skip, take, onChange }: {
  total: number; skip: number; take: number; onChange: (skip: number) => void;
}) {
  if (total <= take) return null;
  const from = skip + 1;
  const to = Math.min(total, skip + take);
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "flex-end", marginTop: 12 }}>
      <span style={muted}>{from}–{to} of {total}</span>
      <button style={planButton} disabled={skip === 0} onClick={() => onChange(Math.max(0, skip - take))}>Previous</button>
      <button style={planButton} disabled={to >= total} onClick={() => onChange(skip + take)}>Next</button>
    </div>
  );
}

export function TableCard({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ ...planCard, padding: 0, overflowX: "auto", marginBottom: 0 }}>
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>{children}</table>
    </div>
  );
}

export function EmptyRow({ cols, text }: { cols: number; text: string }) {
  return (
    <tr><td colSpan={cols} style={{ ...td, color: "var(--plt-muted)", textAlign: "center", padding: 28 }}>{text}</td></tr>
  );
}

export interface RestaurantOption { id: string; name: string; status: string }

export const label: React.CSSProperties = { fontSize: 12, color: "var(--plt-muted)", display: "block" };
