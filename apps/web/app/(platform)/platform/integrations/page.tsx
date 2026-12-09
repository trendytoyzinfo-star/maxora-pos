"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";
import { EmptyRow, ErrorBar, Page, Pager, Pill, TableCard, Tabs, Tile, Tiles, ago, muted, qs, td, th, useDebounced, type Tone } from "@/lib/platform-ui";

type Tab = "overview" | "connections" | "webhooks";
type Kind = "INTEGRATION" | "GATEWAY";
type State = "OK" | "ERROR" | "SETUP" | "DISABLED";
interface Overview {
  webhookWindowDays: number; attention: { paymentsToReview: number; refundsToReview: number }; totals: { errors: number; webhookFailures: number };
  data: Array<{ kind: string; name: string; restaurants: number; errors: number; note: string }>;
}
interface Conn {
  kind: Kind; id: string; restaurantId: string; restaurantName: string; provider: string; enabled: boolean; status: string;
  keysSet: boolean; lastError: string | null; lastOkAt: string | null; checkedAt: string | null; state: State;
}
interface ConnResp { counts: Record<State, number>; total: number; skip: number; take: number; data: Conn[] }
interface Fail { id: string; restaurantId: string; restaurantName: string; endpoint: string; event: string; attempts: number; lastStatusCode: number | null; lastError: string | null; createdAt: string }
interface FailResp { windowDays: number; total: number; skip: number; take: number; data: Fail[] }

const TONE: Record<State, Tone> = { OK: "ok", ERROR: "bad", SETUP: "warn", DISABLED: "neutral" };
const LABEL: Record<State, string> = { OK: "Working", ERROR: "Error", SETUP: "Not set up", DISABLED: "Switched off" };
const TAKE = 25;
const rest = (id: string, name: string) => <Link href={`/platform/restaurants/${id}`} style={{ color: "var(--plt-gold)", textDecoration: "none", fontWeight: 600 }}>{name}</Link>;

export default function IntegrationsPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [tab, setTab] = useState<Tab>("overview");
  const [kind, setKind] = useState<"all" | Kind>("all");
  const [state, setState] = useState<"all" | State>("all");
  const [search, setSearch] = useState("");
  const [skip, setSkip] = useState(0);
  const [ov, setOv] = useState<Overview | null>(null);
  const [conns, setConns] = useState<ConnResp | null>(null);
  const [fails, setFails] = useState<FailResp | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useDebounced(search);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);
  useEffect(() => { setSkip(0); setToggling(null); }, [tab, kind, state, q]);

  const load = useCallback(async () => {
    try {
      if (tab === "overview") setOv(await platformRequest<Overview>("integrations"));
      else if (tab === "connections") setConns(await platformRequest<ConnResp>(`integrations/connections${qs({ kind: kind === "all" ? "" : kind, state: state === "all" ? "" : state, search: q, skip, take: TAKE })}`));
      else setFails(await platformRequest<FailResp>(`integrations/webhook-failures${qs({ search: q, skip, take: TAKE })}`));
    } catch (e) { setError((e as Error).message); }
  }, [tab, kind, state, q, skip]);
  useEffect(() => { if (me) void load(); }, [me, load]);

  async function toggle(c: Conn, enabled: boolean) {
    setBusy(true); setError(null);
    try {
      await platformRequest(`integrations/connections/${c.kind}/${c.id}/enabled`, "POST", { enabled, reason });
      setToggling(null); setReason(""); await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  if (!me) return null;
  return (
    <Page title="Integrations" subtitle="How delivery platforms, payment gateways, webhooks and API keys are doing across all restaurants. Keys and secrets are never shown here: only whether they are set.">
      <ErrorBar message={error} onClose={() => setError(null)} />
      <Tabs<Tab> value={tab} onChange={setTab} items={[{ key: "overview", label: "Overview" }, { key: "connections", label: "Connections" }, { key: "webhooks", label: "Webhook failures" }]} />
      <div style={{ height: 14 }} />

      {tab === "overview" && (
        <>
          <Tiles>
            <Tile label="Connections with errors" value={ov?.totals.errors ?? "–"} hint="sync, login, test or webhook errors" />
            <Tile label="Webhook failures" value={ov?.totals.webhookFailures ?? "–"} hint={`last ${ov?.webhookWindowDays ?? 7} days`} />
            <Tile label="Gateway payments to review" value={ov?.attention.paymentsToReview ?? "–"} hint="money taken, order not settled" />
            <Tile label="Gateway refunds to review" value={ov?.attention.refundsToReview ?? "–"} hint="a person must decide" />
          </Tiles>
          <TableCard>
            <thead><tr><th style={th}>Integration</th><th style={th}>Type</th><th style={th}>Restaurants using it</th><th style={th}>Errors</th><th style={th}>Detail</th></tr></thead>
            <tbody>
              {ov === null ? <EmptyRow cols={5} text="Loading…" /> : ov.data.map((r) => (
                <tr key={`${r.kind}-${r.name}`}>
                  <td style={td}><strong>{r.name}</strong></td>
                  <td style={td}>{r.kind}</td>
                  <td style={td}>{r.restaurants}</td>
                  <td style={td}>{r.errors > 0 ? <Pill tone="bad">{r.errors}</Pill> : <Pill tone="ok">0</Pill>}</td>
                  <td style={td}><span style={muted}>{r.note}</span></td>
                </tr>
              ))}
            </tbody>
          </TableCard>
        </>
      )}

      {tab === "connections" && (
        <>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14, alignItems: "center" }}>
            <input placeholder="Search restaurant or provider" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...planInput, maxWidth: 280 }} />
            <Tabs<"all" | Kind> value={kind} onChange={setKind} items={[{ key: "all", label: "All" }, { key: "INTEGRATION", label: "Platforms" }, { key: "GATEWAY", label: "Payment gateways" }]} />
            <Tabs<"all" | State> value={state} onChange={setState} items={[{ key: "all", label: "Any status" }, { key: "ERROR", label: `Errors${conns ? ` (${conns.counts.ERROR})` : ""}` }, { key: "SETUP", label: "Not set up" }, { key: "DISABLED", label: "Switched off" }, { key: "OK", label: "Working" }]} />
          </div>
          <TableCard>
            <thead><tr><th style={th}>Restaurant</th><th style={th}>Connection</th><th style={th}>Keys</th><th style={th}>Last check</th><th style={th}>Status</th><th style={th} /></tr></thead>
            <tbody>
              {conns === null ? <EmptyRow cols={6} text="Loading…" /> : conns.data.length === 0 ? <EmptyRow cols={6} text="No connections match." /> : conns.data.map((c) => (
                <tr key={`${c.kind}-${c.id}`}>
                  <td style={td}>{rest(c.restaurantId, c.restaurantName)}</td>
                  <td style={td}>{c.provider}<div style={muted}>{c.kind === "GATEWAY" ? `Payment gateway, ${c.status.toLowerCase()} mode` : "Platform"}</div></td>
                  <td style={td}>{c.keysSet ? "Set" : "Not set"}</td>
                  <td style={td}>{c.checkedAt ? ago(c.checkedAt) : "never"}{c.lastOkAt && <div style={muted}>last ok {ago(c.lastOkAt)}</div>}</td>
                  <td style={td}><Pill tone={TONE[c.state]}>{LABEL[c.state]}</Pill>{c.lastError && <div style={{ ...muted, maxWidth: 240 }}>{c.lastError}</div>}</td>
                  <td style={{ ...td, textAlign: "right", minWidth: 210 }}>
                    {toggling === c.id ? (
                      <div style={{ ...planCard, padding: 8, display: "grid", gap: 6, textAlign: "left" }}>
                        <input style={planInput} placeholder={`Reason for switching ${c.enabled ? "off" : "on"} (kept in the audit log)`} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
                        <div style={{ display: "flex", gap: 6 }}>
                          <button style={planButton} disabled={busy} onClick={() => toggle(c, !c.enabled)}>{c.enabled ? "Switch off" : "Switch on"}</button>
                          <button style={planButton} onClick={() => { setToggling(null); setReason(""); }}>Cancel</button>
                        </div>
                      </div>
                    ) : <button style={planButton} onClick={() => { setToggling(c.id); setReason(""); }}>{c.enabled ? "Switch off" : "Switch on"}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableCard>
          <div style={{ ...muted, marginTop: 8 }}>Switching off only turns the connection off. Keys are not touched, and the restaurant owner can switch it back on from their app.</div>
          {conns && <Pager total={conns.total} skip={conns.skip} take={conns.take} onChange={setSkip} />}
        </>
      )}

      {tab === "webhooks" && (
        <>
          <div style={{ marginBottom: 14 }}>
            <input placeholder="Search restaurant, event or site" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...planInput, maxWidth: 320 }} />
          </div>
          <TableCard>
            <thead><tr><th style={th}>When</th><th style={th}>Restaurant</th><th style={th}>Event</th><th style={th}>Sent to</th><th style={th}>Result</th></tr></thead>
            <tbody>
              {fails === null ? <EmptyRow cols={5} text="Loading…" /> : fails.data.length === 0 ? <EmptyRow cols={5} text={`No failed deliveries in the last ${fails.windowDays} days.`} /> : fails.data.map((f) => (
                <tr key={f.id}>
                  <td style={td}>{ago(f.createdAt)}</td>
                  <td style={td}>{rest(f.restaurantId, f.restaurantName)}</td>
                  <td style={td}>{f.event}</td>
                  <td style={td}>{f.endpoint}</td>
                  <td style={td}><Pill tone="bad">{f.lastStatusCode ? `HTTP ${f.lastStatusCode}` : "No answer"}</Pill><div style={{ ...muted, maxWidth: 260 }}>{f.attempts} tries{f.lastError ? `: ${f.lastError}` : ""}</div></td>
                </tr>
              ))}
            </tbody>
          </TableCard>
          {fails && <Pager total={fails.total} skip={fails.skip} take={fails.take} onChange={setSkip} />}
        </>
      )}
    </Page>
  );
}
