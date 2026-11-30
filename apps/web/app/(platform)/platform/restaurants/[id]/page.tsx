"use client";

import React, { useEffect, useState, useCallback } from "react";
import { useRouter, useParams } from "next/navigation";
import {
  Store,
  ArrowLeft,
  Users,
  GitBranch,
  Activity,
  Package,
  Flag,
  AlertTriangle,
  Trash2,
  RefreshCw,
  PauseCircle,
  Loader2,
  Copy,
  Check,
} from "lucide-react";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { RestaurantPlanTab } from "@/components/platform/restaurant-plan-tab";
import { RestaurantFlagsTab } from "@/components/platform/restaurant-flags-tab";

// ── Types ──────────────────────────────────────────────────────────────────

type RestaurantStatus = "TRIAL" | "ACTIVE" | "SUSPENDED" | "DELETED";

interface Branch {
  id: string;
  name: string;
  address: string | null;
  country: string;
  createdAt: string;
}

interface StaffMember {
  id: string;
  name: string;
  email: string | null;
  roleName: string;
}

interface RecentOrder {
  id: string;
  total: number;
  status: string;
  createdAt: string;
}

interface RestaurantDetail {
  id: string;
  name: string;
  status: RestaurantStatus;
  notes: string | null;
  suspendedAt: string | null;
  suspendReason: string | null;
  deletedAt: string | null;
  createdAt: string;
  owner: { id: string; name: string; email: string | null; phone: string | null } | null;
  branches: Branch[];
  staff: StaffMember[];
  staffCount: number;
  branchCount: number;
  recentOrders: RecentOrder[];
}

// ── Helpers ────────────────────────────────────────────────────────────────

const STATUS_COLOR: Record<RestaurantStatus, string> = {
  ACTIVE: "#22c55e",
  TRIAL: "var(--plt-gold)",
  SUSPENDED: "#f59e0b",
  DELETED: "#ef4444",
};

function StatusBadge({ status }: { status: RestaurantStatus }) {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "3px 10px",
        borderRadius: 9999,
        fontSize: 12,
        fontWeight: 600,
        color: STATUS_COLOR[status],
        background: `${STATUS_COLOR[status]}22`,
        border: `1px solid ${STATUS_COLOR[status]}44`,
        textTransform: "uppercase",
        letterSpacing: "0.06em",
      }}
    >
      {status}
    </span>
  );
}

function toIST(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

const cardStyle: React.CSSProperties = {
  background: "var(--plt-surface)",
  border: "1px solid var(--plt-border)",
  borderRadius: 16,
  padding: 24,
  marginBottom: 20,
};

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontSize: 11,
        fontWeight: 700,
        textTransform: "uppercase",
        letterSpacing: "0.09em",
        color: "var(--plt-muted)",
        marginBottom: 14,
      }}
    >
      {children}
    </div>
  );
}

// ── Suspend dialog ─────────────────────────────────────────────────────────

function SuspendDialog({
  restaurantName,
  onClose,
  onConfirm,
}: {
  restaurantName: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handle() {
    if (reason.trim().length < 5) { setError("Reason must be at least 5 characters."); return; }
    setLoading(true);
    setError(null);
    try { await onConfirm(reason.trim()); } catch (e: any) { setError(e.message); setLoading(false); }
  }

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "var(--plt-surface)", border: "1px solid var(--plt-border)", borderRadius: 16, width: "100%", maxWidth: 440, padding: 24 }}>
        <h2 style={{ margin: "0 0 6px", color: "var(--plt-text)", fontSize: 17, fontWeight: 700 }}>
          Suspend "{restaurantName}"?
        </h2>
        <p style={{ color: "var(--plt-muted)", fontSize: 13, margin: "0 0 18px" }}>
          All users will be signed out and cannot log in until reactivated.
        </p>
        <label style={{ display: "block", fontSize: 12, color: "var(--plt-muted)", marginBottom: 6, fontWeight: 500 }}>
          Reason (required) *
        </label>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          placeholder="e.g. Non-payment, policy violation…"
          style={{ width: "100%", background: "var(--plt-bg)", border: "1px solid var(--plt-border)", borderRadius: 8, padding: "8px 12px", color: "var(--plt-text)", fontSize: 13, resize: "vertical", outline: "none", boxSizing: "border-box" }}
        />
        {error && <div style={{ color: "#ef4444", fontSize: 12, marginTop: 6 }}>{error}</div>}
        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          <button onClick={onClose} style={{ flex: 1, background: "none", border: "1px solid var(--plt-border)", borderRadius: 8, padding: "9px 0", color: "var(--plt-muted)", fontSize: 13, cursor: "pointer" }}>Cancel</button>
          <button onClick={handle} disabled={loading} style={{ flex: 1, background: "#f59e0b", color: "#000", border: "none", borderRadius: 8, padding: "9px 0", fontWeight: 700, fontSize: 13, cursor: loading ? "not-allowed" : "pointer", opacity: loading ? 0.6 : 1 }}>
            {loading ? "Suspending…" : "Suspend"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Delete dialog ──────────────────────────────────────────────────────────

function DeleteDialog({
  restaurantName,
  onClose,
  onConfirm,
}: {
  restaurantName: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [typedName, setTypedName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handle() {
    setLoading(true);
    setError(null);
    try { await onConfirm(); } catch (e: any) { setError(e.message); setLoading(false); }
  }

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "var(--plt-surface)", border: "1px solid var(--plt-border)", borderRadius: 16, width: "100%", maxWidth: 440, padding: 24 }}>
        <h2 style={{ margin: "0 0 6px", color: "#ef4444", fontSize: 17, fontWeight: 700 }}>Delete restaurant</h2>
        <p style={{ color: "var(--plt-muted)", fontSize: 13, margin: "0 0 16px" }}>
          This is a soft delete — data can be restored within 30 days. Type the restaurant name to confirm.
        </p>
        <div style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: 8, padding: "8px 12px", fontWeight: 600, color: "var(--plt-text)", fontSize: 13, marginBottom: 12 }}>
          {restaurantName}
        </div>
        <input
          type="text"
          value={typedName}
          onChange={(e) => setTypedName(e.target.value)}
          placeholder="Type restaurant name…"
          style={{ width: "100%", background: "var(--plt-bg)", border: "1px solid var(--plt-border)", borderRadius: 8, padding: "8px 12px", color: "var(--plt-text)", fontSize: 13, outline: "none", boxSizing: "border-box" }}
        />
        {error && <div style={{ color: "#ef4444", fontSize: 12, marginTop: 6 }}>{error}</div>}
        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          <button onClick={onClose} style={{ flex: 1, background: "none", border: "1px solid var(--plt-border)", borderRadius: 8, padding: "9px 0", color: "var(--plt-muted)", fontSize: 13, cursor: "pointer" }}>Cancel</button>
          <button
            onClick={handle}
            disabled={loading || typedName !== restaurantName}
            style={{ flex: 1, background: "#ef4444", color: "#fff", border: "none", borderRadius: 8, padding: "9px 0", fontWeight: 700, fontSize: 13, cursor: (loading || typedName !== restaurantName) ? "not-allowed" : "pointer", opacity: (loading || typedName !== restaurantName) ? 0.5 : 1 }}
          >
            {loading ? "Deleting…" : "Delete permanently"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────

type TabKey = "overview" | "branches" | "staff" | "activity" | "plans" | "flags";

const WRITE_ROLES = new Set(["SUPER_ADMIN", "PLATFORM_ADMIN"]);

export default function RestaurantDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";

  const { data: me, error: authError } = usePlatformCurrentUser();
  const [detail, setDetail] = useState<RestaurantDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("overview");
  const [showSuspend, setShowSuspend] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);

  const fetchDetail = useCallback(async () => {
    if (!id) return;
    setFetchError(null);
    try {
      const res = await fetch(`/api/platform/restaurants/${id}`);
      if (!res.ok) throw new Error("Failed to load restaurant");
      setDetail(await res.json());
    } catch (e: any) {
      setFetchError(e.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { if (me) fetchDetail(); }, [me, fetchDetail]);

  const canWrite = me ? WRITE_ROLES.has(me.role) : false;
  const isSuperAdmin = me?.role === "SUPER_ADMIN";

  async function doSuspend(reason: string) {
    const res = await fetch(`/api/platform/restaurants/${id}/suspend`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.message ?? "Failed to suspend");
    }
    setShowSuspend(false);
    fetchDetail();
  }

  async function doReactivate() {
    setActionLoading(true);
    try {
      const res = await fetch(`/api/platform/restaurants/${id}/reactivate`, { method: "POST" });
      if (!res.ok) throw new Error("Failed to reactivate");
      fetchDetail();
    } finally {
      setActionLoading(false);
    }
  }

  async function doDelete() {
    const res = await fetch(`/api/platform/restaurants/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.message ?? "Failed to delete");
    }
    setShowDelete(false);
    router.push("/platform/restaurants");
  }

  const tabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    { key: "overview", label: "Overview", icon: <Store size={14} /> },
    { key: "branches", label: "Branches", icon: <GitBranch size={14} /> },
    { key: "staff", label: "Staff", icon: <Users size={14} /> },
    { key: "activity", label: "Activity", icon: <Activity size={14} /> },
    { key: "plans", label: "Plan", icon: <Package size={14} /> },
    { key: "flags", label: "Feature flags", icon: <Flag size={14} /> },
  ];

  const comingSoonTabs = new Set<TabKey>([]);

  if (loading) {
    return (
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", height: 200 }}>
        <Loader2 size={28} style={{ color: "var(--plt-gold)", animation: "spin 1s linear infinite" }} />
        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (fetchError || !detail) {
    return (
      <div style={{ color: "#ef4444", padding: 24 }}>
        {fetchError ?? "Restaurant not found."}
      </div>
    );
  }

  return (
    <>
      {showSuspend && (
        <SuspendDialog restaurantName={detail.name} onClose={() => setShowSuspend(false)} onConfirm={doSuspend} />
      )}
      {showDelete && (
        <DeleteDialog restaurantName={detail.name} onClose={() => setShowDelete(false)} onConfirm={doDelete} />
      )}

      <div style={{ maxWidth: 900, margin: "0 auto" }}>
        {/* Back + header */}
        <button
          onClick={() => router.push("/platform/restaurants")}
          style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", color: "var(--plt-muted)", cursor: "pointer", fontSize: 13, marginBottom: 16, padding: 0 }}
        >
          <ArrowLeft size={14} /> Back to restaurants
        </button>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24, flexWrap: "wrap", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "var(--plt-text)" }}>{detail.name}</h1>
            <StatusBadge status={detail.status} />
          </div>

          {canWrite && (
            <div style={{ display: "flex", gap: 8 }}>
              {detail.status === "SUSPENDED" && (
                <button
                  onClick={doReactivate}
                  disabled={actionLoading}
                  style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 8, border: "1px solid #22c55e", background: "rgba(34,197,94,0.1)", color: "#22c55e", cursor: "pointer", fontSize: 13, fontWeight: 600 }}
                >
                  <RefreshCw size={14} />
                  Reactivate
                </button>
              )}
              {(detail.status === "ACTIVE" || detail.status === "TRIAL") && (
                <button
                  onClick={() => setShowSuspend(true)}
                  style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 8, border: "1px solid #f59e0b", background: "rgba(245,158,11,0.1)", color: "#f59e0b", cursor: "pointer", fontSize: 13, fontWeight: 600 }}
                >
                  <PauseCircle size={14} />
                  Suspend
                </button>
              )}
              {isSuperAdmin && detail.status !== "DELETED" && (
                <button
                  onClick={() => setShowDelete(true)}
                  style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 8, border: "1px solid #ef4444", background: "rgba(239,68,68,0.1)", color: "#ef4444", cursor: "pointer", fontSize: 13, fontWeight: 600 }}
                >
                  <Trash2 size={14} />
                  Delete
                </button>
              )}
            </div>
          )}
        </div>

        {/* Tab nav */}
        <div style={{ display: "flex", gap: 2, marginBottom: 20, borderBottom: "1px solid var(--plt-border)", overflowX: "auto" }}>
          {tabs.map((t) => {
            const isActive = tab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "10px 16px",
                  background: "none",
                  border: "none",
                  borderBottom: isActive ? "2px solid var(--plt-gold)" : "2px solid transparent",
                  color: isActive ? "var(--plt-gold)" : "var(--plt-muted)",
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: isActive ? 600 : 400,
                  whiteSpace: "nowrap",
                  marginBottom: -1,
                }}
              >
                {t.icon}
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab content */}
        {comingSoonTabs.has(tab) ? (
          <div style={{ textAlign: "center", padding: 60, color: "var(--plt-muted)" }}>
            <Package size={36} strokeWidth={1.3} style={{ color: "var(--plt-gold)", opacity: 0.6, marginBottom: 12 }} />
            <div style={{ fontSize: 15, fontWeight: 600, color: "var(--plt-text)" }}>Coming soon</div>
            <div style={{ fontSize: 13 }}>This tab is not yet available.</div>
          </div>
        ) : tab === "plans" ? (
          <RestaurantPlanTab restaurantId={id} canWrite={canWrite} onChanged={fetchDetail} />
        ) : tab === "flags" ? (
          <RestaurantFlagsTab restaurantId={id} canWrite={canWrite} />
        ) : tab === "overview" ? (
          <>
            {/* Owner card */}
            <div style={cardStyle}>
              <SectionTitle>Owner</SectionTitle>
              {detail.owner ? (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                  {[
                    { label: "Name", value: detail.owner.name },
                    { label: "Email", value: detail.owner.email ?? "—" },
                    { label: "Phone", value: detail.owner.phone ?? "—" },
                  ].map((f) => (
                    <div key={f.label}>
                      <div style={{ fontSize: 11, color: "var(--plt-muted)", marginBottom: 2 }}>{f.label}</div>
                      <div style={{ fontSize: 14, color: "var(--plt-text)" }}>{f.value}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ color: "var(--plt-muted)", fontSize: 13 }}>No owner found.</div>
              )}
            </div>

            {/* Stats */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16, marginBottom: 20 }}>
              {[
                { label: "Branches", value: detail.branchCount },
                { label: "Staff", value: detail.staffCount },
                { label: "Created", value: toIST(detail.createdAt) },
              ].map((s) => (
                <div key={s.label} style={{ ...cardStyle, marginBottom: 0 }}>
                  <div style={{ fontSize: 11, color: "var(--plt-muted)", marginBottom: 6, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.07em" }}>{s.label}</div>
                  <div style={{ fontSize: 20, fontWeight: 700, color: "var(--plt-gold)" }}>{s.value}</div>
                </div>
              ))}
            </div>

            {/* Notes */}
            <div style={cardStyle}>
              <SectionTitle>Notes</SectionTitle>
              <div style={{ fontSize: 13, color: detail.notes ? "var(--plt-text)" : "var(--plt-muted)" }}>
                {detail.notes ?? "No notes."}
              </div>
            </div>

            {/* Suspend info */}
            {detail.status === "SUSPENDED" && detail.suspendedAt && (
              <div style={{ ...cardStyle, border: "1px solid rgba(245,158,11,0.4)", background: "rgba(245,158,11,0.06)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                  <AlertTriangle size={16} style={{ color: "#f59e0b" }} />
                  <span style={{ fontWeight: 600, color: "#f59e0b", fontSize: 14 }}>Suspended</span>
                </div>
                <div style={{ fontSize: 12, color: "var(--plt-muted)" }}>Since: {toIST(detail.suspendedAt)}</div>
                {detail.suspendReason && (
                  <div style={{ fontSize: 13, color: "var(--plt-text)", marginTop: 6 }}>Reason: {detail.suspendReason}</div>
                )}
              </div>
            )}
          </>
        ) : tab === "branches" ? (
          <div style={cardStyle}>
            <SectionTitle>Branches ({detail.branchCount})</SectionTitle>
            {detail.branches.length === 0 ? (
              <div style={{ color: "var(--plt-muted)", fontSize: 13 }}>No branches found.</div>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr>
                    {["Name", "Address", "Country", "Created"].map((h) => (
                      <th key={h} style={{ textAlign: "left", padding: "0 0 10px", color: "var(--plt-muted)", fontWeight: 600, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.07em" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {detail.branches.map((b) => (
                    <tr key={b.id} style={{ borderTop: "1px solid var(--plt-border)" }}>
                      <td style={{ padding: "10px 0", color: "var(--plt-text)", fontWeight: 500 }}>{b.name}</td>
                      <td style={{ padding: "10px 0", color: "var(--plt-muted)" }}>{b.address ?? "—"}</td>
                      <td style={{ padding: "10px 0", color: "var(--plt-muted)" }}>{b.country}</td>
                      <td style={{ padding: "10px 0", color: "var(--plt-muted)" }}>{toIST(b.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : tab === "staff" ? (
          <div style={cardStyle}>
            <SectionTitle>Staff ({detail.staffCount})</SectionTitle>
            {detail.staff.length === 0 ? (
              <div style={{ color: "var(--plt-muted)", fontSize: 13 }}>No staff found.</div>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr>
                    {["Name", "Email", "Role"].map((h) => (
                      <th key={h} style={{ textAlign: "left", padding: "0 0 10px", color: "var(--plt-muted)", fontWeight: 600, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.07em" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {detail.staff.map((s) => (
                    <tr key={s.id} style={{ borderTop: "1px solid var(--plt-border)" }}>
                      <td style={{ padding: "10px 0", color: "var(--plt-text)", fontWeight: 500 }}>{s.name}</td>
                      <td style={{ padding: "10px 0", color: "var(--plt-muted)" }}>{s.email ?? "—"}</td>
                      <td style={{ padding: "10px 0", color: "var(--plt-muted)" }}>{s.roleName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : tab === "activity" ? (
          <div style={cardStyle}>
            <SectionTitle>Recent orders</SectionTitle>
            {detail.recentOrders.length === 0 ? (
              <div style={{ color: "var(--plt-muted)", fontSize: 13 }}>No recent orders.</div>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr>
                    {["Time", "Status", "Total"].map((h) => (
                      <th key={h} style={{ textAlign: "left", padding: "0 0 10px", color: "var(--plt-muted)", fontWeight: 600, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.07em" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {detail.recentOrders.map((o) => (
                    <tr key={o.id} style={{ borderTop: "1px solid var(--plt-border)" }}>
                      <td style={{ padding: "10px 0", color: "var(--plt-muted)" }}>{toIST(o.createdAt)}</td>
                      <td style={{ padding: "10px 0", color: "var(--plt-text)" }}>{o.status}</td>
                      <td style={{ padding: "10px 0", color: "var(--plt-gold)", fontWeight: 600 }}>₹{o.total.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : null}
      </div>

      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </>
  );
}
