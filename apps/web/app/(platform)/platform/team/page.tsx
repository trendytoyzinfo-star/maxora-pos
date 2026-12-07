"use client";

import React, { useCallback, useEffect, useState } from "react";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";

interface TeamUser {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  twoFactorEnabled: boolean;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}
interface Me {
  id: string;
  role: string;
}
interface Secret {
  title: string;
  email: string;
  password: string;
}

const ROLES: { value: string; label: string; hint: string }[] = [
  { value: "SUPER_ADMIN", label: "Super Admin", hint: "Everything, including this Team page" },
  { value: "PLATFORM_ADMIN", label: "Platform Admin", hint: "Runs restaurants, plans, flags and catalog" },
  { value: "SUPPORT_AGENT", label: "Support Agent", hint: "Support tickets, support access, restaurants (view)" },
  { value: "BILLING_MANAGER", label: "Billing Manager", hint: "Invoices, payments and plans" },
  { value: "ANALYST", label: "Analyst", hint: "Read-only: orders, GMV, collections, health" },
];
const roleLabel = (r: string) => ROLES.find((x) => x.value === r)?.label ?? r;

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      })
    : "Never";

const th: React.CSSProperties = { textAlign: "left", padding: "8px 10px", fontSize: 12, color: "var(--plt-muted)", fontWeight: 600 };
const td: React.CSSProperties = { padding: "10px", fontSize: 13, borderTop: "1px solid var(--plt-border)", verticalAlign: "middle" };

function badge(status: string, locked: boolean): { text: string; color: string } {
  if (status === "SUSPENDED") return { text: "Suspended", color: "#ef4444" };
  if (status === "LOCKED" || locked) return { text: "Locked", color: "#f59e0b" };
  return { text: "Active", color: "#22c55e" };
}

export default function PlatformTeamPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [users, setUsers] = useState<TeamUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [secret, setSecret] = useState<Secret | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState<{ id: string; kind: "suspend" | "reset" | "delete" } | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", role: "SUPPORT_AGENT" });

  const canWrite = me?.role === "SUPER_ADMIN";

  const load = useCallback(async () => {
    try {
      const [m, list] = await Promise.all([platformRequest<Me>("me"), platformRequest<TeamUser[]>("team")]);
      setMe(m);
      setUsers(list);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the team.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  };

  const addMember = (e: React.FormEvent) => {
    e.preventDefault();
    void run("add", async () => {
      const out = await platformRequest<{ email: string; temporaryPassword: string }>("team", "POST", form);
      setSecret({ title: "New team member created", email: out.email, password: out.temporaryPassword });
      setCopied(false);
      setForm({ name: "", email: "", role: "SUPPORT_AGENT" });
      setAdding(false);
    });
  };

  const copy = async () => {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret.password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div style={{ color: "var(--plt-text)", maxWidth: 1100 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700 }}>Team</h1>
          <p style={{ fontSize: 13, color: "var(--plt-muted)", marginTop: 4 }}>
            People who sign in to this Super Admin panel. New members get a temporary password and must choose their own at
            the first sign-in.
          </p>
        </div>
        {canWrite && (
          <button style={planButton} onClick={() => setAdding((v) => !v)}>
            {adding ? "Cancel" : "Add team member"}
          </button>
        )}
      </div>

      {error && (
        <div role="alert" style={{ ...planCard, color: "var(--plt-danger, #ef4444)", marginBottom: 16 }}>
          {error}
        </div>
      )}
      {notice && <div style={{ ...planCard, marginBottom: 16 }}>{notice}</div>}

      {secret && (
        <div style={{ ...planCard, marginBottom: 16, borderColor: "var(--plt-gold)" }}>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>{secret.title}</div>
          <div style={{ fontSize: 13, color: "var(--plt-muted)", marginBottom: 10 }}>
            Send this temporary password to <b style={{ color: "var(--plt-text)" }}>{secret.email}</b> privately. It is shown
            only now and cannot be looked up again. If it is lost, use Reset password.
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <code
              style={{
                padding: "8px 12px",
                borderRadius: 6,
                border: "1px solid var(--plt-border)",
                background: "var(--plt-surface)",
                fontSize: 15,
                letterSpacing: 0.5,
              }}
            >
              {secret.password}
            </code>
            <button style={planButton} onClick={copy}>
              {copied ? "Copied" : "Copy"}
            </button>
            <button style={planButton} onClick={() => setSecret(null)}>
              I have saved it
            </button>
          </div>
        </div>
      )}

      {adding && canWrite && (
        <form onSubmit={addMember} style={{ ...planCard, marginBottom: 16 }}>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
            <label style={{ fontSize: 12, color: "var(--plt-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
              Name
              <input
                style={{ ...planInput, width: 220 }}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                autoFocus
              />
            </label>
            <label style={{ fontSize: 12, color: "var(--plt-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
              Email
              <input
                type="email"
                style={{ ...planInput, width: 260 }}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </label>
            <label style={{ fontSize: 12, color: "var(--plt-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
              Role
              <select
                style={{ ...planInput, width: 190 }}
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" style={planButton} disabled={busy === "add" || !form.name.trim() || !form.email.trim()}>
              {busy === "add" ? "Creating…" : "Create"}
            </button>
          </div>
          <div style={{ fontSize: 12, color: "var(--plt-muted)", marginTop: 8 }}>
            {ROLES.find((r) => r.value === form.role)?.hint}.
            {form.role === "SUPER_ADMIN" && " A Super Admin can add and remove other Super Admins, so give this role to very few people."}
          </div>
        </form>
      )}

      <div style={{ ...planCard, padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
          <thead>
            <tr>
              <th style={th}>Person</th>
              <th style={th}>Role</th>
              <th style={th}>Status</th>
              <th style={th}>2FA</th>
              <th style={th}>Last sign-in</th>
              {canWrite && <th style={th}>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {users === null &&
              [0, 1, 2].map((i) => (
                <tr key={i}>
                  <td style={td} colSpan={canWrite ? 6 : 5}>
                    <div aria-hidden style={{ height: 18, borderRadius: 6, background: "var(--plt-border)", opacity: 0.5 }} />
                  </td>
                </tr>
              ))}
            {users?.length === 0 && (
              <tr>
                <td style={{ ...td, color: "var(--plt-muted)" }} colSpan={canWrite ? 6 : 5}>
                  No team members yet.
                </td>
              </tr>
            )}
            {users?.map((u) => {
              const isMe = u.id === me?.id;
              const st = badge(u.status, !!u.lockedUntil && new Date(u.lockedUntil) > new Date());
              const asking = confirm?.id === u.id ? confirm.kind : null;
              return (
                <tr key={u.id}>
                  <td style={td}>
                    <div style={{ fontWeight: 600 }}>
                      {u.name}
                      {isMe && <span style={{ color: "var(--plt-muted)", fontWeight: 400 }}> (you)</span>}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--plt-muted)" }}>{u.email}</div>
                    {u.mustChangePassword && (
                      <div style={{ fontSize: 11, color: "#f59e0b", marginTop: 2 }}>Has not chosen a password yet</div>
                    )}
                  </td>
                  <td style={td}>
                    {canWrite && !isMe ? (
                      <select
                        aria-label={`Role of ${u.name}`}
                        style={{ ...planInput, width: 170 }}
                        value={u.role}
                        disabled={busy === `role:${u.id}`}
                        onChange={(e) =>
                          void run(`role:${u.id}`, async () => {
                            await platformRequest(`team/${u.id}/role`, "PATCH", { role: e.target.value });
                            setNotice(`${u.name} is now ${roleLabel(e.target.value)}.`);
                          })
                        }
                      >
                        {ROLES.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      roleLabel(u.role)
                    )}
                  </td>
                  <td style={td}>
                    <span style={{ color: st.color, fontWeight: 600 }}>{st.text}</span>
                  </td>
                  <td style={td}>{u.twoFactorEnabled ? "On" : "Off"}</td>
                  <td style={td}>{when(u.lastLoginAt)}</td>
                  {canWrite && (
                    <td style={td}>
                      {isMe ? (
                        <span style={{ color: "var(--plt-muted)", fontSize: 12 }}>Use Security to change your password</span>
                      ) : asking ? (
                        <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                          <span style={{ fontSize: 12 }}>
                            {asking === "suspend"
                              ? "Sign them out and block sign-in? (No new password is made.)"
                              : asking === "delete"
                                ? "Delete this account for good? This cannot be undone."
                                : "Their current password will STOP working. Make a new temporary password?"}
                          </span>
                          <button
                            style={planButton}
                            disabled={busy !== null}
                            onClick={() =>
                              void run(`${asking}:${u.id}`, async () => {
                                if (asking === "suspend") {
                                  await platformRequest(`team/${u.id}/suspend`, "POST");
                                  setNotice(`${u.name} is suspended and signed out.`);
                                } else if (asking === "delete") {
                                  await platformRequest(`team/${u.id}`, "DELETE");
                                  setNotice(`${u.name} was deleted.`);
                                } else {
                                  const out = await platformRequest<{ temporaryPassword: string; status: string }>(`team/${u.id}/reset-password`, "POST");
                                  setSecret({ title: `New temporary password for ${u.name}`, email: u.email, password: out.temporaryPassword });
                                  if (out.status === "SUSPENDED") {
                                    setNotice(`${u.name} is still suspended. Press Reactivate, or the new password will not work.`);
                                  }
                                  setCopied(false);
                                }
                              })
                            }
                          >
                            Yes
                          </button>
                          <button style={planButton} onClick={() => setConfirm(null)}>
                            No
                          </button>
                        </span>
                      ) : (
                        <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                          {u.status === "ACTIVE" ? (
                            <button style={planButton} onClick={() => setConfirm({ id: u.id, kind: "suspend" })}>
                              Suspend
                            </button>
                          ) : (
                            <button
                              style={planButton}
                              disabled={busy !== null}
                              onClick={() =>
                                void run(`react:${u.id}`, async () => {
                                  await platformRequest(`team/${u.id}/reactivate`, "POST");
                                  setNotice(`${u.name} can sign in again.`);
                                })
                              }
                            >
                              {u.status === "LOCKED" ? "Unlock" : "Reactivate"}
                            </button>
                          )}
                          <button style={planButton} onClick={() => setConfirm({ id: u.id, kind: "reset" })}>
                            Reset password
                          </button>
                          <button style={{ ...planButton, color: "#ef4444" }} onClick={() => setConfirm({ id: u.id, kind: "delete" })}>
                            Delete
                          </button>
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {me && !canWrite && (
        <p style={{ fontSize: 12, color: "var(--plt-muted)", marginTop: 10 }}>Only a Super Admin can add or change team members.</p>
      )}
    </div>
  );
}
