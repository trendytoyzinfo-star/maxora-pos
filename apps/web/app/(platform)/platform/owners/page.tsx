"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planInput, platformRequest } from "@/lib/platform-plans";
import {
  EmptyRow, ErrorBar, Page, Pager, Pill, TableCard, Tabs, fmtDay, muted, qs, td, th, useDebounced,
} from "@/lib/platform-ui";

interface Owner {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  restaurantId: string;
  restaurantName: string;
  restaurantStatus: string;
  restaurantCount: number;
}

const TAKE = 25;
type Filter = "all" | "active" | "blocked";

export default function OwnersPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [rows, setRows] = useState<Owner[] | null>(null);
  const [total, setTotal] = useState(0);
  const [skip, setSkip] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState<string | null>(null);
  const [blocking, setBlocking] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const q = useDebounced(search);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);
  useEffect(() => { setSkip(0); }, [q, filter]);

  const load = useCallback(async () => {
    try {
      const r = await platformRequest<{ total: number; rows: Owner[] }>(
        `owners${qs({ search: q, status: filter === "all" ? "" : filter, skip, take: TAKE })}`,
      );
      setRows(r.rows);
      setTotal(r.total);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [q, filter, skip]);

  useEffect(() => { if (me) void load(); }, [me, load]);

  const canBlock = me?.role === "SUPER_ADMIN" || me?.role === "PLATFORM_ADMIN";

  async function setBlocked(o: Owner, blocked: boolean) {
    setBusy(true);
    setError(null);
    try {
      await platformRequest(`owners/${o.id}/block`, "PATCH", { blocked, reason });
      setBlocking(null);
      setReason("");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!me) return null;

  return (
    <Page
      title="Owners"
      subtitle="The owner account of each restaurant. Blocking an owner signs them out and stops them logging in. It does not delete anything."
    >
      <ErrorBar message={error} onClose={() => setError(null)} />
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14, alignItems: "center" }}>
        <input
          placeholder="Search name, phone, email or restaurant"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ ...planInput, maxWidth: 340 }}
        />
        <Tabs<Filter>
          value={filter}
          onChange={setFilter}
          items={[{ key: "all", label: "All" }, { key: "active", label: "Active" }, { key: "blocked", label: "Blocked" }]}
        />
      </div>
      <TableCard>
        <thead>
          <tr>
            <th style={th}>Owner</th><th style={th}>Contact</th><th style={th}>Restaurant</th>
            <th style={th}>Status</th><th style={th}>Joined</th>{canBlock && <th style={th} />}
          </tr>
        </thead>
        <tbody>
          {rows === null ? (
            <EmptyRow cols={6} text="Loading…" />
          ) : rows.length === 0 ? (
            <EmptyRow cols={6} text="No owners match." />
          ) : (
            rows.map((o) => (
              <React.Fragment key={o.id}>
                <tr>
                  <td style={td}>
                    <div style={{ fontWeight: 600 }}>{o.name}</div>
                    {o.restaurantCount > 1 && <div style={muted}>{o.restaurantCount} restaurants with this phone</div>}
                  </td>
                  <td style={td}>
                    <div>{o.phone ?? "–"}</div>
                    <div style={muted}>{o.email ?? ""}</div>
                  </td>
                  <td style={td}>
                    <Link href={`/platform/restaurants/${o.restaurantId}`} style={{ color: "var(--plt-gold)", textDecoration: "none" }}>
                      {o.restaurantName}
                    </Link>
                    <div style={muted}>{o.restaurantStatus.toLowerCase()}</div>
                  </td>
                  <td style={td}>{o.isActive ? <Pill tone="ok">Active</Pill> : <Pill tone="bad">Blocked</Pill>}</td>
                  <td style={td}>{fmtDay(o.createdAt)}</td>
                  {canBlock && (
                    <td style={{ ...td, textAlign: "right" }}>
                      {o.isActive ? (
                        <button style={planButton} onClick={() => { setBlocking(o.id); setReason(""); }}>Block</button>
                      ) : (
                        <button style={planButton} disabled={busy} onClick={() => setBlocked(o, false)}>Unblock</button>
                      )}
                    </td>
                  )}
                </tr>
                {blocking === o.id && (
                  <tr>
                    <td colSpan={6} style={{ ...td, background: "var(--plt-bg)" }}>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                        <input
                          autoFocus
                          placeholder="Why are you blocking this owner?"
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          style={{ ...planInput, maxWidth: 380 }}
                        />
                        <button style={{ ...planButton, color: "#ef4444" }} disabled={busy || reason.trim().length < 3} onClick={() => setBlocked(o, true)}>
                          Block owner
                        </button>
                        <button style={planButton} onClick={() => setBlocking(null)}>Cancel</button>
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))
          )}
        </tbody>
      </TableCard>
      <Pager total={total} skip={skip} take={TAKE} onChange={setSkip} />
    </Page>
  );
}
