"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { platformRequest } from "@/lib/platform-plans";
import { EmptyRow, ErrorBar, Page, Pill, TableCard, Tabs, Tile, Tiles, fmtDay, muted, td, th } from "@/lib/platform-ui";

interface SignupRow {
  id: string;
  name: string;
  status: string;
  createdAt: string;
  trialEndsAt: string | null;
  trialEndsSoon: boolean;
  planName: string | null;
  ownerName: string | null;
  ownerPhone: string | null;
  menu: boolean;
  tables: boolean;
  staff: boolean;
  firstOrder: boolean;
}
interface Signups {
  days: number;
  funnel: { registered: number; menu: number; tables: number; staff: number; firstOrder: number };
  rows: SignupRow[];
}

const STEPS: Array<{ key: keyof SignupRow & ("menu" | "tables" | "staff" | "firstOrder"); label: string }> = [
  { key: "menu", label: "Menu" },
  { key: "tables", label: "Tables" },
  { key: "staff", label: "Staff" },
  { key: "firstOrder", label: "1st order" },
];

export default function SignupsPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [days, setDays] = useState<"1" | "7" | "30" | "90">("7");
  const [data, setData] = useState<Signups | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);

  const load = useCallback(async () => {
    try {
      setData(await platformRequest<Signups>(`signups?days=${days}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [days]);

  useEffect(() => { if (me) void load(); }, [me, load]);

  if (!me) return null;
  const f = data?.funnel;
  const pct = (n: number) => (f && f.registered ? `${Math.round((n / f.registered) * 100)}% of signups` : "");

  return (
    <Page
      title="Signups"
      subtitle="New restaurants and how far each one has got. Steps are read from the restaurant's own data, so they tick by themselves."
      actions={
        <Tabs
          value={days}
          onChange={setDays}
          items={[{ key: "1", label: "Today" }, { key: "7", label: "7 days" }, { key: "30", label: "30 days" }, { key: "90", label: "90 days" }]}
        />
      }
    >
      <ErrorBar message={error} onClose={() => setError(null)} />
      {f && (
        <Tiles>
          <Tile label="Signed up" value={f.registered} />
          <Tile label="Added a menu" value={f.menu} hint={pct(f.menu)} />
          <Tile label="Added tables" value={f.tables} hint={pct(f.tables)} />
          <Tile label="Added staff" value={f.staff} hint={pct(f.staff)} />
          <Tile label="Took an order" value={f.firstOrder} hint={pct(f.firstOrder)} />
        </Tiles>
      )}
      <TableCard>
        <thead>
          <tr>
            <th style={th}>Restaurant</th><th style={th}>Owner</th><th style={th}>Signed up</th>
            <th style={th}>Plan / trial</th><th style={th}>Progress</th>
          </tr>
        </thead>
        <tbody>
          {!data ? (
            <EmptyRow cols={5} text="Loading…" />
          ) : data.rows.length === 0 ? (
            <EmptyRow cols={5} text="No signups in this period." />
          ) : (
            data.rows.map((r) => (
              <tr key={r.id}>
                <td style={td}>
                  <Link href={`/platform/restaurants/${r.id}`} style={{ color: "var(--plt-gold)", textDecoration: "none", fontWeight: 600 }}>{r.name}</Link>
                </td>
                <td style={td}>
                  <div>{r.ownerName ?? "–"}</div>
                  <div style={muted}>{r.ownerPhone ?? ""}</div>
                </td>
                <td style={td}>{fmtDay(r.createdAt)}</td>
                <td style={td}>
                  <div>{r.planName ?? "No plan"}</div>
                  {r.status === "TRIAL" && (
                    <div style={{ marginTop: 2 }}>
                      <Pill tone={r.trialEndsSoon ? "warn" : "info"}>
                        {r.trialEndsAt ? `Trial ends ${fmtDay(r.trialEndsAt)}` : "Trial"}
                      </Pill>
                    </div>
                  )}
                  {r.status === "SUSPENDED" && <Pill tone="bad">Suspended</Pill>}
                </td>
                <td style={td}>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                    {STEPS.map((s) => (
                      <Pill key={s.key} tone={r[s.key] ? "ok" : "neutral"}>{r[s.key] ? "✓ " : ""}{s.label}</Pill>
                    ))}
                  </div>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </TableCard>
      {data && data.rows.length >= 300 && <div style={{ ...muted, marginTop: 8 }}>Showing the newest 300.</div>}
    </Page>
  );
}
