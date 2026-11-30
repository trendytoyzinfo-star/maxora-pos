"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ScrollText, ChevronLeft, ChevronRight } from "lucide-react";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";

// ── Types ────────────────────────────────────────────────────────────────────

interface AuditLogRow {
  id: string;
  action: string;
  /** Backend sends `entity` (older code expected `entityType`). */
  entity?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  ip?: string | null;
  createdAt: string;
  /** Backend sends flat actorName / actorEmail from the platform_users join. */
  actorName?: string | null;
  actorEmail?: string | null;
}

interface AuditLogsResponse {
  data: AuditLogRow[];
  total: number;
}

// ── Constants ────────────────────────────────────────────────────────────────

const TAKE = 50;

const ACTION_OPTIONS = [
  { value: "", label: "All" },
  { value: "LOGIN", label: "LOGIN" },
  { value: "LOGOUT", label: "LOGOUT" },
  { value: "2FA_SETUP", label: "2FA_SETUP" },
  { value: "2FA_VERIFY", label: "2FA_VERIFY" },
  { value: "SESSION_REVOKE", label: "SESSION_REVOKE" },
  { value: "LOGOUT_ALL", label: "LOGOUT_ALL" },
];

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatIST(date: Date): string {
  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }) + " IST";
}

// ── Skeleton row ─────────────────────────────────────────────────────────────

function SkeletonRow() {
  return (
    <tr>
      {[120, 160, 100, 100, 100].map((w, i) => (
        <td key={i} className="px-4 py-3">
          <div
            className="animate-pulse bg-[var(--plt-border)] rounded h-4"
            style={{ width: w }}
          />
        </td>
      ))}
    </tr>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function PlatformAuditLogPage() {
  const router = useRouter();
  const { data: user, isLoading, isError, error } = usePlatformCurrentUser();

  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<AuditLogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // Auth guard
  useEffect(() => {
    if (!isError) return;
    const err = error as (Error & { status?: number; code?: string }) | null;
    if (err?.code === "MFA_SETUP_REQUIRED" || err?.status === 403) {
      router.replace("/platform/2fa-setup");
      return;
    }
    router.replace("/login");
  }, [isError, error, router]);

  // Fetch logs
  useEffect(() => {
    if (!user) return;
    setLoading(true);
    const skip = (page - 1) * TAKE;
    const params = new URLSearchParams({ action, skip: String(skip), take: String(TAKE) });
    fetch(`/api/platform/audit-logs?${params}`, { credentials: "include" })
      .then((r) => r.ok ? (r.json() as Promise<AuditLogsResponse>) : { data: [], total: 0 })
      .then((res) => {
        setRows(Array.isArray(res.data) ? res.data : []);
        setTotal(typeof res.total === "number" ? res.total : 0);
      })
      .catch(() => { setRows([]); setTotal(0); })
      .finally(() => setLoading(false));
  }, [user, action, page]);

  // Reset page on filter change
  function handleActionChange(val: string) {
    setAction(val);
    setPage(1);
  }

  if (isLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <p style={{ color: "var(--plt-muted)" }}>Loading…</p>
      </div>
    );
  }

  if (!user) return null;

  const totalPages = Math.max(1, Math.ceil(total / TAKE));

  return (
    <div className="p-8 flex flex-col gap-6">
      {/* Page heading */}
      <div>
        <h1 className="text-2xl font-bold" style={{ color: "var(--plt-text)" }}>
          Audit log
        </h1>
        <p className="text-sm mt-1" style={{ color: "var(--plt-muted)" }}>
          Immutable record of all platform actions
        </p>
      </div>

      {/* Filter row */}
      <div className="flex items-center gap-3">
        <label className="text-sm font-medium shrink-0" style={{ color: "var(--plt-muted)" }}>
          Action
        </label>
        <select
          value={action}
          onChange={(e) => handleActionChange(e.target.value)}
          className="rounded-lg px-3 py-2 text-sm outline-none"
          style={{
            background: "var(--plt-surface)",
            color: "var(--plt-text)",
            border: "1px solid var(--plt-border)",
          }}
        >
          {ACTION_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div
        className="overflow-x-auto rounded-[20px]"
        style={{
          background: "var(--plt-surface)",
          border: "1px solid var(--plt-border)",
        }}
      >
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr style={{ borderBottom: "1px solid var(--plt-border)" }}>
              {["Time (IST)", "Actor", "Action", "Entity", "IP"].map((col) => (
                <th
                  key={col}
                  className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide"
                  style={{ color: "var(--plt-muted)" }}
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <>
                <SkeletonRow />
                <SkeletonRow />
                <SkeletonRow />
                <SkeletonRow />
                <SkeletonRow />
              </>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <div
                    className="flex flex-col items-center justify-center gap-2 py-16"
                    style={{ color: "var(--plt-muted)" }}
                  >
                    <ScrollText className="h-8 w-8" />
                    <p className="text-sm">No audit logs found</p>
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((row, idx) => (
                <tr
                  key={row.id}
                  style={{
                    borderTop: idx > 0 ? "1px solid var(--plt-border)" : undefined,
                  }}
                >
                  <td className="px-4 py-3 whitespace-nowrap" style={{ color: "var(--plt-muted)" }}>
                    {formatIST(new Date(row.createdAt))}
                  </td>
                  <td className="px-4 py-3">
                    {row.actorName || row.actorEmail ? (
                      <div>
                        <p className="font-medium" style={{ color: "var(--plt-text)" }}>
                          {row.actorName ?? row.actorEmail}
                        </p>
                        {row.actorName && row.actorEmail && (
                          <p className="text-xs" style={{ color: "var(--plt-muted)" }}>
                            {row.actorEmail}
                          </p>
                        )}
                      </div>
                    ) : (
                      <span style={{ color: "var(--plt-muted)" }}>—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className="inline-block rounded px-2 py-0.5 text-xs font-mono font-semibold"
                      style={{ background: "var(--plt-gold-dim)", color: "var(--plt-gold)" }}
                    >
                      {row.action}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs" style={{ color: "var(--plt-muted)" }}>
                    {row.entity ?? row.entityType ? (
                      <span>
                        {row.entity ?? row.entityType}
                        {row.entityId ? ` #${row.entityId}` : ""}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs font-mono" style={{ color: "var(--plt-muted)" }}>
                    {row.ip ?? "—"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm" style={{ color: "var(--plt-muted)" }}>
          Page {page} of {totalPages}
          {total > 0 && ` · ${total.toLocaleString("en-IN")} total`}
        </p>
        <div className="flex items-center gap-2">
          <button
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-opacity hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              background: "var(--plt-surface)",
              color: "var(--plt-text)",
              border: "1px solid var(--plt-border)",
            }}
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </button>
          <button
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-opacity hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              background: "var(--plt-surface)",
              color: "var(--plt-text)",
              border: "1px solid var(--plt-border)",
            }}
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
