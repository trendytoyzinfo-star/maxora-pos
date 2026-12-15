"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Store,
  Search,
  Plus,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  X,
} from "lucide-react";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { readJsonSafely } from "@/lib/safe-fetch";

// ── Types ──────────────────────────────────────────────────────────────────

type RestaurantStatus = "TRIAL" | "ACTIVE" | "SUSPENDED" | "DELETED";

interface RestaurantRow {
  id: string;
  name: string;
  status: RestaurantStatus;
  ownerName: string;
  ownerEmail: string;
  branchCount: number;
  staffCount: number;
  createdAt: string;
  lastActivity: string | null;
}

interface RestaurantList {
  data: RestaurantRow[];
  total: number;
  skip: number;
  take: number;
}

// ── Status badge ───────────────────────────────────────────────────────────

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
        padding: "2px 8px",
        borderRadius: 9999,
        fontSize: 11,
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

// ── IST formatter ──────────────────────────────────────────────────────────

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

// ── Add restaurant dialog ──────────────────────────────────────────────────

interface AddFormState {
  restaurantName: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  city: string;
  branchName: string;
}

const EMPTY_FORM: AddFormState = {
  restaurantName: "",
  ownerName: "",
  ownerEmail: "",
  ownerPhone: "",
  city: "",
  branchName: "Main Branch",
};

function AddRestaurantDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [form, setForm] = useState<AddFormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const router = useRouter();

  function set(key: keyof AddFormState, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/platform/restaurants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          restaurantName: form.restaurantName.trim(),
          ownerName: form.ownerName.trim(),
          ownerEmail: form.ownerEmail.trim(),
          ownerPhone: form.ownerPhone.trim() || undefined,
          city: form.city.trim() || undefined,
          branchName: form.branchName.trim() || "Main Branch",
        }),
      });
      // A gateway or crashed server answers with an HTML page, not JSON: never show a parse error for that.
      const { ok, status, data: body } = await readJsonSafely<{
        message?: string;
        temporaryPassword?: string;
        restaurantId?: string;
        id?: string;
      }>(res);
      if (status >= 500 || (ok && !body)) {
        throw new Error(
          `The server did not answer properly (code ${status}). Check the restaurant list before trying again, then wait a minute and retry.`,
        );
      }
      if (!ok || !body) throw new Error(body?.message ?? "Failed to create restaurant");
      const data = body;
      setTempPassword(data.temporaryPassword ?? null);
      // Once password is shown, navigate on close
      const newId = data.restaurantId ?? data.id;
      if (!data.temporaryPassword && newId) {
        onCreated(newId);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function copyPassword() {
    if (!tempPassword) return;
    try {
      await navigator.clipboard.writeText(tempPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  const inputStyle: React.CSSProperties = {
    width: "100%",
    background: "var(--plt-bg)",
    border: "1px solid var(--plt-border)",
    borderRadius: 8,
    padding: "8px 12px",
    color: "var(--plt-text)",
    fontSize: 13,
    outline: "none",
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.6)",
        zIndex: 100,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        style={{
          background: "var(--plt-surface)",
          border: "1px solid var(--plt-border)",
          borderRadius: 16,
          width: "100%",
          maxWidth: 480,
          padding: 24,
        }}
      >
        {tempPassword ? (
          // ── Password reveal ──────────────────────────────────────────────
          <>
            <h2 style={{ margin: "0 0 4px", color: "var(--plt-text)", fontSize: 18, fontWeight: 700 }}>
              Restaurant created!
            </h2>
            <p style={{ color: "var(--plt-muted)", fontSize: 13, margin: "0 0 20px" }}>
              Share this temporary password with the owner. It will{" "}
              <strong>not be shown again.</strong>
            </p>
            <div
              style={{
                background: "var(--plt-bg)",
                border: "1px solid var(--plt-border)",
                borderRadius: 8,
                padding: "10px 14px",
                fontFamily: "monospace",
                fontSize: 15,
                color: "var(--plt-gold)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                marginBottom: 20,
              }}
            >
              <span style={{ wordBreak: "break-all" }}>{tempPassword}</span>
              <button
                onClick={copyPassword}
                title="Copy"
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  color: copied ? "#22c55e" : "var(--plt-muted)",
                  flexShrink: 0,
                  display: "flex",
                }}
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
              </button>
            </div>
            <button
              onClick={() => {
                /* navigate to the new restaurant — we don't have the id here easily,
                   so just close and reload the list */
                onClose();
                router.refresh();
              }}
              style={{
                width: "100%",
                background: "var(--plt-gold)",
                color: "#000",
                border: "none",
                borderRadius: 8,
                padding: "10px 0",
                fontWeight: 700,
                fontSize: 14,
                cursor: "pointer",
              }}
            >
              Done
            </button>
          </>
        ) : (
          // ── Form ──────────────────────────────────────────────────────────
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <h2 style={{ margin: 0, color: "var(--plt-text)", fontSize: 18, fontWeight: 700 }}>
                Add restaurant
              </h2>
              <button
                onClick={onClose}
                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--plt-muted)", display: "flex" }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              {[
                { label: "Restaurant name *", key: "restaurantName" as const, type: "text", required: true },
                { label: "Owner full name *", key: "ownerName" as const, type: "text", required: true },
                { label: "Owner email *", key: "ownerEmail" as const, type: "email", required: true },
                { label: "Owner phone", key: "ownerPhone" as const, type: "tel", required: false },
                { label: "City", key: "city" as const, type: "text", required: false },
                { label: "First branch name", key: "branchName" as const, type: "text", required: false },
              ].map((field) => (
                <div key={field.key} style={{ marginBottom: 14 }}>
                  <label
                    style={{ display: "block", fontSize: 12, color: "var(--plt-muted)", marginBottom: 4, fontWeight: 500 }}
                  >
                    {field.label}
                  </label>
                  <input
                    type={field.type}
                    value={form[field.key]}
                    required={field.required}
                    onChange={(e) => set(field.key, e.target.value)}
                    style={inputStyle}
                  />
                </div>
              ))}

              {error && (
                <div
                  style={{
                    background: "#ef444422",
                    border: "1px solid #ef444444",
                    borderRadius: 8,
                    padding: "8px 12px",
                    color: "#ef4444",
                    fontSize: 13,
                    marginBottom: 14,
                  }}
                >
                  {error}
                </div>
              )}

              <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                <button
                  type="button"
                  onClick={onClose}
                  style={{
                    flex: 1,
                    background: "none",
                    border: "1px solid var(--plt-border)",
                    borderRadius: 8,
                    padding: "9px 0",
                    color: "var(--plt-muted)",
                    fontSize: 13,
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    flex: 1,
                    background: "var(--plt-gold)",
                    color: "#000",
                    border: "none",
                    borderRadius: 8,
                    padding: "9px 0",
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: loading ? "not-allowed" : "pointer",
                    opacity: loading ? 0.6 : 1,
                  }}
                >
                  {loading ? "Creating…" : "Create restaurant"}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────

const STATUS_FILTERS = ["all", "ACTIVE", "TRIAL", "SUSPENDED", "DELETED"] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

const WRITE_ROLES = new Set(["SUPER_ADMIN", "PLATFORM_ADMIN"]);
const TAKE = 50;

export default function RestaurantsPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [skip, setSkip] = useState(0);

  const [data, setData] = useState<RestaurantList | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  // Redirect if not authenticated
  useEffect(() => {
    if (authError) router.replace("/login");
  }, [authError, router]);

  // Debounce search
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDebouncedSearch(search);
      setSkip(0);
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [search]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const params = new URLSearchParams({ skip: String(skip), take: String(TAKE) });
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (statusFilter !== "all") params.set("status", statusFilter);
      const res = await fetch(`/api/platform/restaurants?${params}`);
      if (!res.ok) throw new Error("Failed to load restaurants");
      setData(await res.json());
    } catch (err: any) {
      setFetchError(err.message);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, skip]);

  useEffect(() => {
    if (me) fetchData();
  }, [me, fetchData]);

  const now = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });

  const canWrite = me ? WRITE_ROLES.has(me.role) : false;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / TAKE)) : 1;
  const currentPage = Math.floor(skip / TAKE) + 1;

  const cardStyle: React.CSSProperties = {
    background: "var(--plt-surface)",
    border: "1px solid var(--plt-border)",
    borderRadius: 16,
    overflow: "hidden",
  };

  return (
    <>
      {showAdd && canWrite && (
        <AddRestaurantDialog
          onClose={() => { setShowAdd(false); fetchData(); }}
          onCreated={() => { setShowAdd(false); fetchData(); }}
        />
      )}

      <div style={{ maxWidth: 1200, margin: "0 auto" }}>
        {/* Page header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 24 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "var(--plt-text)" }}>
              Restaurants
            </h1>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--plt-muted)" }}>
              As of {now}
            </p>
          </div>
          {canWrite && (
            <button
              onClick={() => setShowAdd(true)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                background: "var(--plt-gold)",
                color: "#000",
                border: "none",
                borderRadius: 8,
                padding: "9px 16px",
                fontWeight: 700,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              <Plus size={15} />
              Add restaurant
            </button>
          )}
        </div>

        {/* Controls */}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
          {/* Search */}
          <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 320 }}>
            <Search
              size={14}
              style={{
                position: "absolute",
                left: 10,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--plt-muted)",
              }}
            />
            <input
              type="text"
              placeholder="Search restaurants…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: "100%",
                background: "var(--plt-surface)",
                border: "1px solid var(--plt-border)",
                borderRadius: 8,
                padding: "8px 12px 8px 32px",
                color: "var(--plt-text)",
                fontSize: 13,
                outline: "none",
                boxSizing: "border-box",
              }}
            />
          </div>

          {/* Status filter chips */}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {STATUS_FILTERS.map((s) => {
              const active = statusFilter === s;
              return (
                <button
                  key={s}
                  onClick={() => { setStatusFilter(s); setSkip(0); }}
                  style={{
                    border: "1px solid var(--plt-border)",
                    borderRadius: 20,
                    padding: "5px 12px",
                    fontSize: 12,
                    fontWeight: active ? 700 : 400,
                    cursor: "pointer",
                    background: active ? "var(--plt-gold-dim)" : "var(--plt-surface)",
                    color: active ? "var(--plt-gold)" : "var(--plt-muted)",
                    borderColor: active ? "var(--plt-gold)" : "var(--plt-border)",
                  }}
                >
                  {s === "all" ? "All" : s.charAt(0) + s.slice(1).toLowerCase()}
                </button>
              );
            })}
          </div>
        </div>

        {/* Table */}
        <div style={cardStyle}>
          {loading ? (
            // Skeleton
            <div style={{ padding: 0 }}>
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "2fr 2fr 80px 100px 130px 130px",
                    gap: 16,
                    padding: "14px 20px",
                    borderBottom: "1px solid var(--plt-border)",
                    alignItems: "center",
                  }}
                >
                  {[2, 1.5, 0.5, 0.7, 1, 1].map((w, j) => (
                    <div
                      key={j}
                      style={{
                        height: 14,
                        borderRadius: 6,
                        background: "var(--plt-border)",
                        width: `${w * 60}px`,
                        maxWidth: "100%",
                        animation: "pulse 1.5s infinite",
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
          ) : fetchError ? (
            <div style={{ padding: 40, textAlign: "center", color: "#ef4444" }}>{fetchError}</div>
          ) : !data || data.data.length === 0 ? (
            // Empty state
            <div
              style={{
                padding: 60,
                textAlign: "center",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 12,
                color: "var(--plt-muted)",
              }}
            >
              <Store size={40} strokeWidth={1.3} style={{ color: "var(--plt-gold)", opacity: 0.7 }} />
              <div style={{ fontSize: 15, fontWeight: 600, color: "var(--plt-text)" }}>No restaurants found</div>
              <div style={{ fontSize: 13 }}>
                {search || statusFilter !== "all"
                  ? "Try adjusting your search or filters."
                  : "Add your first restaurant to get started."}
              </div>
            </div>
          ) : (
            <>
              {/* Header row */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "2fr 2fr 80px 100px 140px 140px",
                  gap: 16,
                  padding: "10px 20px",
                  borderBottom: "1px solid var(--plt-border)",
                  fontSize: 11,
                  fontWeight: 700,
                  color: "var(--plt-muted)",
                  textTransform: "uppercase",
                  letterSpacing: "0.07em",
                }}
              >
                <span>Restaurant</span>
                <span>Owner</span>
                <span>Branches</span>
                <span>Status</span>
                <span>Created</span>
                <span>Last activity</span>
              </div>

              {/* Data rows */}
              {data.data.map((row) => (
                <div
                  key={row.id}
                  onClick={() => router.push(`/platform/restaurants/${row.id}`)}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "2fr 2fr 80px 100px 140px 140px",
                    gap: 16,
                    padding: "13px 20px",
                    borderBottom: "1px solid var(--plt-border)",
                    alignItems: "center",
                    cursor: "pointer",
                    transition: "background 0.12s",
                  }}
                  onMouseEnter={(e) => ((e.currentTarget as HTMLElement).style.background = "rgba(148,163,184,0.04)")}
                  onMouseLeave={(e) => ((e.currentTarget as HTMLElement).style.background = "transparent")}
                >
                  <span style={{ fontWeight: 600, color: "var(--plt-text)", fontSize: 13 }}>
                    {row.name}
                  </span>
                  <div>
                    <div style={{ fontSize: 13, color: "var(--plt-text)" }}>{row.ownerName}</div>
                    <div style={{ fontSize: 11, color: "var(--plt-muted)" }}>{row.ownerEmail}</div>
                  </div>
                  <span style={{ fontSize: 13, color: "var(--plt-text)" }}>{row.branchCount}</span>
                  <StatusBadge status={row.status} />
                  <span style={{ fontSize: 12, color: "var(--plt-muted)" }}>{toIST(row.createdAt)}</span>
                  <span style={{ fontSize: 12, color: "var(--plt-muted)" }}>{toIST(row.lastActivity)}</span>
                </div>
              ))}
            </>
          )}

          {/* Pagination */}
          {data && data.total > TAKE && (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "12px 20px",
                borderTop: "1px solid var(--plt-border)",
                fontSize: 13,
                color: "var(--plt-muted)",
              }}
            >
              <span>
                Page {currentPage} of {totalPages} · {data.total} total
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  onClick={() => setSkip(Math.max(0, skip - TAKE))}
                  disabled={skip === 0}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "6px 12px",
                    borderRadius: 7,
                    border: "1px solid var(--plt-border)",
                    background: "var(--plt-surface)",
                    color: "var(--plt-muted)",
                    cursor: skip === 0 ? "not-allowed" : "pointer",
                    opacity: skip === 0 ? 0.4 : 1,
                    fontSize: 12,
                  }}
                >
                  <ChevronLeft size={13} /> Previous
                </button>
                <button
                  onClick={() => setSkip(skip + TAKE)}
                  disabled={skip + TAKE >= data.total}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "6px 12px",
                    borderRadius: 7,
                    border: "1px solid var(--plt-border)",
                    background: "var(--plt-surface)",
                    color: "var(--plt-muted)",
                    cursor: skip + TAKE >= data.total ? "not-allowed" : "pointer",
                    opacity: skip + TAKE >= data.total ? 0.4 : 1,
                    fontSize: 12,
                  }}
                >
                  Next <ChevronRight size={13} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Keyframe for pulse animation */}
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
      `}</style>
    </>
  );
}
