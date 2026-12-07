"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planInput, platformRequest } from "@/lib/platform-plans";
import { EmptyRow, ErrorBar, Page, Pager, Pill, TableCard, Tabs, fmtDay, muted, qs, td, th, useDebounced } from "@/lib/platform-ui";

interface Row {
  id: string;
  name: string;
  status: string;
  createdAt: string;
  ownerName: string | null;
  ownerPhone: string | null;
  note: string | null;
  menu: boolean;
  tables: boolean;
  staff: boolean;
  firstOrder: boolean;
  done: number;
  totalSteps: number;
  stuck: boolean;
}
interface Result {
  counts: { all: number; stuck: number; incomplete: number; done: number };
  total: number;
  rows: Row[];
}

type Filter = "incomplete" | "stuck" | "done" | "all";
const TAKE = 25;
const STEPS = [
  { key: "menu", label: "Menu" },
  { key: "tables", label: "Tables" },
  { key: "staff", label: "Staff" },
  { key: "firstOrder", label: "1st order" },
] as const;

export default function OnboardingTrackerPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [filter, setFilter] = useState<Filter>("incomplete");
  const [search, setSearch] = useState("");
  const [skip, setSkip] = useState(0);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const q = useDebounced(search);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);
  useEffect(() => { setSkip(0); }, [q, filter]);

  const load = useCallback(async () => {
    try {
      setData(await platformRequest<Result>(`onboarding${qs({ filter, search: q, skip, take: TAKE })}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [filter, q, skip]);

  useEffect(() => { if (me) void load(); }, [me, load]);

  async function saveNote(id: string) {
    setBusy(true);
    setError(null);
    try {
      await platformRequest(`onboarding/${id}/note`, "PUT", { note: draft });
      setEditing(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!me) return null;
  const c = data?.counts;

  return (
    <Page
      title="Onboarding tracker"
      subtitle="Every restaurant's setup: menu, tables, staff and first order. A restaurant is stuck when it signed up more than 3 days ago and has not finished all four steps."
    >
      <ErrorBar message={error} onClose={() => setError(null)} />
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14, alignItems: "center" }}>
        <input placeholder="Search restaurant" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...planInput, maxWidth: 260 }} />
        <Tabs<Filter>
          value={filter}
          onChange={setFilter}
          items={[
            { key: "incomplete", label: "Not finished", count: c?.incomplete },
            { key: "stuck", label: "Stuck", count: c?.stuck },
            { key: "done", label: "Finished", count: c?.done },
            { key: "all", label: "All", count: c?.all },
          ]}
        />
      </div>
      <TableCard>
        <thead>
          <tr><th style={th}>Restaurant</th><th style={th}>Progress</th><th style={th}>Signed up</th><th style={th}>Follow-up note</th></tr>
        </thead>
        <tbody>
          {!data ? (
            <EmptyRow cols={4} text="Loading…" />
          ) : data.rows.length === 0 ? (
            <EmptyRow cols={4} text="Nothing here." />
          ) : (
            data.rows.map((r) => (
              <tr key={r.id}>
                <td style={td}>
                  <Link href={`/platform/restaurants/${r.id}`} style={{ color: "var(--plt-gold)", textDecoration: "none", fontWeight: 600 }}>{r.name}</Link>
                  <div style={muted}>{r.ownerName ?? "–"} {r.ownerPhone ? `· ${r.ownerPhone}` : ""}</div>
                </td>
                <td style={td}>
                  <div style={{ marginBottom: 4 }}>
                    {r.done}/{r.totalSteps} {r.stuck && <Pill tone="warn">Stuck</Pill>}
                  </div>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                    {STEPS.map((s) => <Pill key={s.key} tone={r[s.key] ? "ok" : "neutral"}>{r[s.key] ? "✓ " : ""}{s.label}</Pill>)}
                  </div>
                </td>
                <td style={td}>{fmtDay(r.createdAt)}</td>
                <td style={{ ...td, minWidth: 220 }}>
                  {editing === r.id ? (
                    <div>
                      <textarea
                        autoFocus rows={3} value={draft} onChange={(e) => setDraft(e.target.value)}
                        placeholder="Who did you speak to? What is the next step?"
                        style={{ ...planInput, resize: "vertical" }}
                      />
                      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                        <button style={planButton} disabled={busy} onClick={() => saveNote(r.id)}>Save</button>
                        <button style={planButton} onClick={() => setEditing(null)}>Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      {r.note ? <div style={{ whiteSpace: "pre-wrap" }}>{r.note}</div> : <span style={muted}>No note</span>}
                      <button style={{ ...planButton, marginTop: 6, padding: "3px 10px", fontSize: 12 }} onClick={() => { setEditing(r.id); setDraft(r.note ?? ""); }}>
                        {r.note ? "Edit note" : "Add note"}
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </TableCard>
      {data && <Pager total={data.total} skip={skip} take={TAKE} onChange={setSkip} />}
    </Page>
  );
}
