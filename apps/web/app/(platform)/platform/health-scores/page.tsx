"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";
import { EmptyRow, ErrorBar, Page, Pill, TableCard, Tabs, Tile, Tiles, muted, qs, td, th, useDebounced } from "@/lib/platform-ui";

type Band = "HEALTHY" | "WATCH" | "AT_RISK";
interface Row {
  id: string;
  name: string;
  status: string;
  orders7: number;
  ordersPrev7: number;
  openTickets: number;
  score: number;
  band: Band;
  reasons: { label: string; points: number }[];
}
interface Resp {
  summary: { total: number; healthy: number; watch: number; atRisk: number };
  formula: string[];
  data: Row[];
}
type Filter = "all" | Band;

const TONE = { HEALTHY: "ok", WATCH: "warn", AT_RISK: "bad" } as const;
const LABEL = { HEALTHY: "Healthy", WATCH: "Watch", AT_RISK: "At risk" } as const;

export default function HealthScoresPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [resp, setResp] = useState<Resp | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const q = useDebounced(search);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);

  const load = useCallback(async () => {
    try {
      setResp(await platformRequest<Resp>(`health-scores${qs({ band: filter === "all" ? "" : filter, search: q })}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [filter, q]);
  useEffect(() => { if (me) void load(); }, [me, load]);

  const canTask = me?.role === "SUPER_ADMIN" || me?.role === "PLATFORM_ADMIN";

  async function makeTask(r: Row) {
    setBusy(r.id);
    setError(null);
    try {
      const t = await platformRequest<{ duplicate?: boolean }>(`ops-tasks/from-health/${r.id}`, "POST", {});
      setNote(t.duplicate ? `There is already an open task for ${r.name}. See Ops tasks.` : `Task created for ${r.name}. See Ops tasks.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (!me) return null;
  const s = resp?.summary;

  return (
    <Page title="Health scores" subtitle="A 0 to 100 score for every restaurant from its last 7 days. Lowest scores come first, so the ones that need a call are at the top.">
      <ErrorBar message={error} onClose={() => setError(null)} />
      {note && (
        <div style={{ ...planCard, padding: 10, marginBottom: 12, fontSize: 13 }}>
          {note} <button style={{ ...planButton, marginLeft: 8 }} onClick={() => setNote(null)}>Close</button>
        </div>
      )}
      <Tiles>
        <Tile label="Restaurants" value={s?.total ?? "–"} />
        <Tile label="Healthy" value={s?.healthy ?? "–"} hint="75 and above" />
        <Tile label="Watch" value={s?.watch ?? "–"} hint="50 to 74" />
        <Tile label="At risk" value={s?.atRisk ?? "–"} hint="below 50" />
      </Tiles>
      <details style={{ ...planCard, padding: 12, marginBottom: 14 }}>
        <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 600 }}>How the score is made</summary>
        <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
          {(resp?.formula ?? []).map((f) => <li key={f}>{f}</li>)}
        </ul>
      </details>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14, alignItems: "center" }}>
        <input placeholder="Search restaurant" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...planInput, maxWidth: 280 }} />
        <Tabs<Filter>
          value={filter}
          onChange={setFilter}
          items={[{ key: "all", label: "All" }, { key: "AT_RISK", label: "At risk" }, { key: "WATCH", label: "Watch" }, { key: "HEALTHY", label: "Healthy" }]}
        />
      </div>
      <TableCard>
        <thead>
          <tr>
            <th style={th}>Restaurant</th><th style={th}>Score</th><th style={th}>Orders (7 days)</th>
            <th style={th}>Open tickets</th><th style={th}>Why</th>{canTask && <th style={th} />}
          </tr>
        </thead>
        <tbody>
          {resp === null ? (
            <EmptyRow cols={6} text="Loading…" />
          ) : resp.data.length === 0 ? (
            <EmptyRow cols={6} text="No restaurants match." />
          ) : (
            resp.data.map((r) => (
              <tr key={r.id}>
                <td style={td}>
                  <Link href={`/platform/restaurants/${r.id}`} style={{ color: "var(--plt-gold)", textDecoration: "none", fontWeight: 600 }}>{r.name}</Link>
                  <div style={muted}>{r.status.toLowerCase()}</div>
                </td>
                <td style={td}>
                  <div style={{ fontSize: 18, fontWeight: 700 }}>{r.score}</div>
                  <Pill tone={TONE[r.band]}>{LABEL[r.band]}</Pill>
                </td>
                <td style={td}>{r.orders7}<div style={muted}>before: {r.ordersPrev7}</div></td>
                <td style={td}>{r.openTickets}</td>
                <td style={td}>
                  {r.reasons.length === 0 ? <span style={muted}>Nothing wrong</span> : r.reasons.map((x) => (
                    <div key={x.label} style={{ fontSize: 12 }}>{x.label} <span style={muted}>({x.points})</span></div>
                  ))}
                </td>
                {canTask && (
                  <td style={{ ...td, textAlign: "right" }}>
                    {r.band !== "HEALTHY" && (
                      <button style={planButton} disabled={busy === r.id} onClick={() => makeTask(r)}>Create task</button>
                    )}
                  </td>
                )}
              </tr>
            ))
          )}
        </tbody>
      </TableCard>
    </Page>
  );
}
