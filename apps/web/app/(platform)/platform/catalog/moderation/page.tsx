"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";
import { EmptyRow, ErrorBar, Page, Pager, Pill, TableCard, Tabs, Tile, Tiles, ago, muted, qs, td, th, useDebounced } from "@/lib/platform-ui";

type Status = "PENDING" | "APPROVED" | "REJECTED";
interface Row {
  menuItemId: string; id?: string; itemName: string; description?: string | null; imageUrl: string; branchName?: string;
  restaurantId: string; restaurantName: string; addedAt?: string; reviewedAt?: string; reviewedByName?: string | null; reason?: string | null;
}
interface Resp { status: Status; counts: Record<Status, number>; total: number; skip: number; take: number; data: Row[] }
const TAKE = 12;

function Photo({ url }: { url: string }) {
  const [bad, setBad] = useState(false);
  if (bad) return <a href={url} target="_blank" rel="noreferrer" style={{ color: "var(--plt-gold)", fontSize: 12 }}>Open photo</a>;
  // eslint-disable-next-line @next/next/no-img-element
  return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Menu photo" onError={() => setBad(true)} style={{ width: 96, height: 96, objectFit: "cover", borderRadius: 8, display: "block" }} /></a>;
}

export default function ModerationPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [tab, setTab] = useState<Status>("PENDING");
  const [search, setSearch] = useState("");
  const [skip, setSkip] = useState(0);
  const [resp, setResp] = useState<Resp | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const q = useDebounced(search);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);
  useEffect(() => { setSkip(0); setRejecting(null); }, [tab, q]);
  const load = useCallback(async () => {
    try { setResp(await platformRequest<Resp>(`moderation${qs({ status: tab, search: q, skip, take: TAKE })}`)); }
    catch (e) { setError((e as Error).message); }
  }, [tab, q, skip]);
  useEffect(() => { if (me) void load(); }, [me, load]);

  async function decide(r: Row, decision: "APPROVE" | "REJECT") {
    setBusy(r.menuItemId); setError(null);
    try {
      await platformRequest(`moderation/items/${r.menuItemId}/decide`, "POST", { decision, imageUrl: r.imageUrl, reason: decision === "REJECT" ? reason : undefined });
      setRejecting(null); setReason(""); await load();
    } catch (e) { setError((e as Error).message); await load(); } finally { setBusy(null); }
  }
  async function restore(r: Row) {
    if (!r.id) return;
    setBusy(r.menuItemId); setError(null);
    try { await platformRequest(`moderation/reviews/${r.id}/restore`, "POST", {}); await load(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  if (!me) return null;
  const c = resp?.counts;
  return (
    <Page title="Moderation" subtitle="Menu photos restaurants add or change, from now on. Approve, or reject with a reason: the photo is taken off the menu and the owner sees why.">
      <ErrorBar message={error} onClose={() => setError(null)} />
      <Tiles>
        <Tile label="Waiting for review" value={c?.PENDING ?? "–"} hint="oldest first" />
        <Tile label="Approved" value={c?.APPROVED ?? "–"} />
        <Tile label="Rejected" value={c?.REJECTED ?? "–"} hint="owner has been told" />
      </Tiles>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14, alignItems: "center" }}>
        <input placeholder="Search item or restaurant" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...planInput, maxWidth: 280 }} />
        <Tabs<Status> value={tab} onChange={setTab} items={[{ key: "PENDING", label: `Pending${c ? ` (${c.PENDING})` : ""}` }, { key: "APPROVED", label: "Approved" }, { key: "REJECTED", label: "Rejected" }]} />
      </div>
      <TableCard>
        <thead><tr><th style={th}>Photo</th><th style={th}>Item</th><th style={th}>Restaurant</th><th style={th}>{tab === "PENDING" ? "Added" : "Decision"}</th><th style={th} /></tr></thead>
        <tbody>
          {resp === null ? <EmptyRow cols={5} text="Loading…" /> : resp.data.length === 0 ? <EmptyRow cols={5} text={tab === "PENDING" ? "Nothing waiting. All photos are reviewed." : "Nothing here."} /> : resp.data.map((r) => (
            <tr key={`${r.menuItemId}-${r.imageUrl}`}>
              <td style={td}><Photo url={r.imageUrl} /></td>
              <td style={td}><strong>{r.itemName}</strong><div style={muted}>{r.description ?? ""}</div></td>
              <td style={td}>
                <Link href={`/platform/restaurants/${r.restaurantId}`} style={{ color: "var(--plt-gold)", textDecoration: "none", fontWeight: 600 }}>{r.restaurantName}</Link>
                {r.branchName && <div style={muted}>{r.branchName}</div>}
              </td>
              <td style={td}>
                {tab === "PENDING" ? (r.addedAt ? ago(r.addedAt) : "") : (
                  <>
                    <Pill tone={tab === "APPROVED" ? "ok" : "bad"}>{tab === "APPROVED" ? "Approved" : "Rejected"}</Pill>
                    <div style={muted}>{r.reviewedByName ?? ""} {r.reviewedAt ? ago(r.reviewedAt) : ""}</div>
                    {r.reason && <div style={{ ...muted, maxWidth: 240 }}>{r.reason}</div>}
                  </>
                )}
              </td>
              <td style={{ ...td, textAlign: "right", minWidth: 220 }}>
                {rejecting === r.menuItemId ? (
                  <div style={{ ...planCard, padding: 8, display: "grid", gap: 6, textAlign: "left" }}>
                    <textarea style={{ ...planInput, minHeight: 60 }} placeholder="Reason the owner will read (min 5 characters)" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
                    <div style={{ display: "flex", gap: 6 }}>
                      <button style={planButton} disabled={busy === r.menuItemId} onClick={() => decide(r, "REJECT")}>Reject photo</button>
                      <button style={planButton} onClick={() => { setRejecting(null); setReason(""); }}>Cancel</button>
                    </div>
                  </div>
                ) : tab === "REJECTED" ? (
                  <button style={planButton} disabled={busy === r.menuItemId} onClick={() => restore(r)}>Restore photo</button>
                ) : (
                  <>
                    {tab === "PENDING" && <button style={planButton} disabled={busy === r.menuItemId} onClick={() => decide(r, "APPROVE")}>Approve</button>}{" "}
                    <button style={planButton} onClick={() => { setRejecting(r.menuItemId); setReason(""); }}>Reject</button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </TableCard>
      {resp && <Pager total={resp.total} skip={resp.skip} take={resp.take} onChange={setSkip} />}
    </Page>
  );
}
