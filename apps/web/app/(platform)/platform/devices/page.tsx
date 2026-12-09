"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { platformRequest } from "@/lib/platform-plans";
import { EmptyRow, ErrorBar, Page, Pager, Pill, TableCard, Tabs, Tile, Tiles, ago, fmtDateTime, muted, qs, td, th, useDebounced, type Tone } from "@/lib/platform-ui";
import { planInput } from "@/lib/platform-plans";

type DStatus = "REVOKED" | "OFFLINE" | "ERRORS" | "BACKLOG" | "OK";
type PStatus = "ERRORS" | "INCOMPLETE" | "OK";
interface Device {
  id: string; restaurantId: string; restaurantName: string; userName: string | null; name: string; platform: string | null;
  appVersion: string | null; lastSeenAt: string; lastSyncAt: string | null; pendingCount: number; failedCount: number;
  lastError: string | null; status: DStatus;
}
interface Printer {
  branchId: string; branchName: string; restaurantId: string; restaurantName: string; connection: string; host: string | null;
  port: number; paperWidthMm: number; columns: number | null; failures24h: number; lastError: string | null; lastErrorAt: string | null; status: PStatus;
}
interface DevResp { summary: { total: number; active: number; offline: number; errors: number; backlog: number; revoked: number; pendingChanges: number }; rules: { staleHours: number; backlogAt: number }; total: number; skip: number; take: number; data: Device[] }
interface PrnResp { summary: { total: number; network: number; usb: number; errors: number; incomplete: number; failedPrints24h: number }; total: number; skip: number; take: number; data: Printer[] }

const D_TONE: Record<DStatus, Tone> = { OK: "ok", BACKLOG: "warn", OFFLINE: "warn", ERRORS: "bad", REVOKED: "neutral" };
const D_LABEL: Record<DStatus, string> = { OK: "Healthy", BACKLOG: "Backlog", OFFLINE: "Offline", ERRORS: "Sync errors", REVOKED: "Revoked" };
const P_TONE: Record<PStatus, Tone> = { OK: "ok", INCOMPLETE: "warn", ERRORS: "bad" };
const P_LABEL: Record<PStatus, string> = { OK: "Working", INCOMPLETE: "No address set", ERRORS: "Print failures" };
const TAKE = 25;

const rest = (id: string, name: string) => (
  <Link href={`/platform/restaurants/${id}`} style={{ color: "var(--plt-gold)", textDecoration: "none", fontWeight: 600 }}>{name}</Link>
);

export default function DevicesPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [tab, setTab] = useState<"devices" | "printers">("devices");
  const [dFilter, setDFilter] = useState<"all" | DStatus>("all");
  const [pFilter, setPFilter] = useState<"all" | PStatus>("all");
  const [search, setSearch] = useState("");
  const [skip, setSkip] = useState(0);
  const [dev, setDev] = useState<DevResp | null>(null);
  const [prn, setPrn] = useState<PrnResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const q = useDebounced(search);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);
  useEffect(() => { setSkip(0); }, [tab, dFilter, pFilter, q]);

  const load = useCallback(async () => {
    try {
      if (tab === "devices") setDev(await platformRequest<DevResp>(`devices${qs({ status: dFilter === "all" ? "" : dFilter, search: q, skip, take: TAKE })}`));
      else setPrn(await platformRequest<PrnResp>(`printers${qs({ status: pFilter === "all" ? "" : pFilter, search: q, skip, take: TAKE })}`));
    } catch (e) { setError((e as Error).message); }
  }, [tab, dFilter, pFilter, q, skip]);
  useEffect(() => { if (me) void load(); }, [me, load]);

  if (!me) return null;
  const ds = dev?.summary;
  const ps = prn?.summary;

  return (
    <Page title="Devices and printers" subtitle="Every POS phone or tablet and every branch printer, live. Ones with problems come first, so you can call the restaurant before they call you.">
      <ErrorBar message={error} onClose={() => setError(null)} />
      <Tabs<"devices" | "printers"> value={tab} onChange={setTab} items={[{ key: "devices", label: "Devices" }, { key: "printers", label: "Printers" }]} />
      <div style={{ height: 14 }} />
      {tab === "devices" ? (
        <Tiles>
          <Tile label="Active devices" value={ds?.active ?? "–"} hint={ds ? `${ds.revoked} revoked` : undefined} />
          <Tile label="Offline" value={ds?.offline ?? "–"} hint={`not seen for ${dev?.rules.staleHours ?? 24} hours`} />
          <Tile label="Sync errors" value={ds?.errors ?? "–"} hint="failed or error message" />
          <Tile label="Unsynced changes" value={ds?.pendingChanges ?? "–"} hint={ds ? `${ds.backlog} device${ds.backlog === 1 ? "" : "s"} with a big backlog` : undefined} />
        </Tiles>
      ) : (
        <Tiles>
          <Tile label="Branch printers" value={ps?.total ?? "–"} hint={ps ? `${ps.network} network, ${ps.usb} USB` : undefined} />
          <Tile label="With print failures" value={ps?.errors ?? "–"} hint="kitchen tickets that never printed (24 hours)" />
          <Tile label="Failed prints" value={ps?.failedPrints24h ?? "–"} hint="last 24 hours" />
          <Tile label="No address set" value={ps?.incomplete ?? "–"} hint="network printer without an IP" />
        </Tiles>
      )}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14, alignItems: "center" }}>
        <input placeholder={tab === "devices" ? "Search restaurant, device, person, version" : "Search restaurant, branch, IP"} value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...planInput, maxWidth: 320 }} />
        {tab === "devices" ? (
          <Tabs<"all" | DStatus> value={dFilter} onChange={setDFilter}
            items={[{ key: "all", label: "All" }, { key: "ERRORS", label: "Sync errors" }, { key: "OFFLINE", label: "Offline" }, { key: "BACKLOG", label: "Backlog" }, { key: "OK", label: "Healthy" }, { key: "REVOKED", label: "Revoked" }]} />
        ) : (
          <Tabs<"all" | PStatus> value={pFilter} onChange={setPFilter}
            items={[{ key: "all", label: "All" }, { key: "ERRORS", label: "Print failures" }, { key: "INCOMPLETE", label: "No address" }, { key: "OK", label: "Working" }]} />
        )}
      </div>

      {tab === "devices" ? (
        <>
          <TableCard>
            <thead><tr><th style={th}>Restaurant</th><th style={th}>Device</th><th style={th}>App</th><th style={th}>Last seen</th><th style={th}>Unsynced</th><th style={th}>Status</th></tr></thead>
            <tbody>
              {dev === null ? <EmptyRow cols={6} text="Loading…" /> : dev.data.length === 0 ? <EmptyRow cols={6} text="No devices match." /> : dev.data.map((d) => (
                <tr key={d.id}>
                  <td style={td}>{rest(d.restaurantId, d.restaurantName)}<div style={muted}>{d.userName ?? "Unknown user"}</div></td>
                  <td style={td}>{d.name}<div style={muted}>{d.platform ?? "–"}</div></td>
                  <td style={td}>{d.appVersion ?? "–"}</td>
                  <td style={td}>{ago(d.lastSeenAt)}<div style={muted} title={fmtDateTime(d.lastSeenAt)}>{d.lastSyncAt ? `synced ${ago(d.lastSyncAt)}` : "never synced"}</div></td>
                  <td style={td}>{d.pendingCount}{d.failedCount > 0 && <div style={{ ...muted, color: "#f87171" }}>{d.failedCount} failed</div>}</td>
                  <td style={td}><Pill tone={D_TONE[d.status]}>{D_LABEL[d.status]}</Pill>{d.lastError && <div style={{ ...muted, maxWidth: 260 }}>{d.lastError}</div>}</td>
                </tr>
              ))}
            </tbody>
          </TableCard>
          {dev && <Pager total={dev.total} skip={dev.skip} take={dev.take} onChange={setSkip} />}
        </>
      ) : (
        <>
          <TableCard>
            <thead><tr><th style={th}>Restaurant</th><th style={th}>Branch</th><th style={th}>Connection</th><th style={th}>Paper</th><th style={th}>Failed (24h)</th><th style={th}>Status</th></tr></thead>
            <tbody>
              {prn === null ? <EmptyRow cols={6} text="Loading…" /> : prn.data.length === 0 ? <EmptyRow cols={6} text="No printers match." /> : prn.data.map((p) => (
                <tr key={p.branchId}>
                  <td style={td}>{rest(p.restaurantId, p.restaurantName)}</td>
                  <td style={td}>{p.branchName}</td>
                  <td style={td}>{p.connection === "NETWORK" ? "Network" : "USB"}<div style={muted}>{p.connection === "NETWORK" ? (p.host ? `${p.host}:${p.port}` : "no IP set") : "on the POS computer"}</div></td>
                  <td style={td}>{p.paperWidthMm} mm<div style={muted}>{p.columns ? `${p.columns} columns` : "auto columns"}</div></td>
                  <td style={td}>{p.failures24h}</td>
                  <td style={td}><Pill tone={P_TONE[p.status]}>{P_LABEL[p.status]}</Pill>{p.lastError && <div style={{ ...muted, maxWidth: 260 }}>{p.lastError}{p.lastErrorAt ? ` (${ago(p.lastErrorAt)})` : ""}</div>}</td>
                </tr>
              ))}
            </tbody>
          </TableCard>
          {prn && <Pager total={prn.total} skip={prn.skip} take={prn.take} onChange={setSkip} />}
        </>
      )}
    </Page>
  );
}
