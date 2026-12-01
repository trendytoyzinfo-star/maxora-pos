"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Menu,
  X,
  Bell,
  Sun,
  Moon,
  ChevronDown,
  LogOut,
  Lock,
  KeyRound,
} from "lucide-react";
import { usePlatformShell } from "@/components/platform/platform-shell";
import {
  usePlatformCurrentUser,
  usePlatformLogout,
} from "@/hooks/use-platform-auth";

// ── Types ─────────────────────────────────────────────────────────────────────

interface PlatformAlert {
  id: string;
  severity: "S1" | "S2" | "S3";
  type: string;
  message: string;
  resolvedAt: string | null;
  createdAt: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function severityColor(severity: string): string {
  if (severity === "S1") return "#ef4444"; // red
  if (severity === "S2") return "#f59e0b"; // amber
  return "#3b82f6"; // blue (S3)
}

function formatIST(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function userInitials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

// ── Header ────────────────────────────────────────────────────────────────────

export function PlatformHeader() {
  const { sidebarCollapsed, setSidebarCollapsed, mobileDrawerOpen, setMobileDrawerOpen, theme, toggleTheme } =
    usePlatformShell();
  const router = useRouter();
  const { data: user } = usePlatformCurrentUser();
  const logout = usePlatformLogout();

  // Alerts
  const [alerts, setAlerts] = useState<PlatformAlert[]>([]);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const alertsRef = useRef<HTMLDivElement>(null);

  // User menu
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  // Fetch alerts
  useEffect(() => {
    fetch("/api/platform/alerts?limit=5&resolved=false", {
      credentials: "include",
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((data: PlatformAlert[]) => setAlerts(data))
      .catch(() => {/* ignore */});
  }, []);

  // Close dropdowns on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (alertsRef.current && !alertsRef.current.contains(e.target as Node)) {
        setAlertsOpen(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const unreadCount = alerts.filter((a) => !a.resolvedAt).length;

  return (
    <header
      style={{
        height: 56,
        display: "flex",
        alignItems: "center",
        padding: "0 20px",
        borderBottom: "1px solid var(--plt-border)",
        background: "var(--plt-surface)",
        gap: 12,
        flexShrink: 0,
        position: "relative",
        zIndex: 30,
      }}
    >
      {/* Sidebar / drawer toggle */}
      <button
        onClick={() => {
          if (window.innerWidth < 768) {
            setMobileDrawerOpen(!mobileDrawerOpen);
          } else {
            setSidebarCollapsed(!sidebarCollapsed);
          }
        }}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          color: "var(--plt-muted)",
          padding: 6,
          borderRadius: 6,
          display: "flex",
          alignItems: "center",
        }}
        title="Toggle sidebar"
      >
        {mobileDrawerOpen ? <X size={20} /> : <Menu size={20} />}
      </button>

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Right cluster */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {/* Notification bell */}
        <div ref={alertsRef} style={{ position: "relative" }}>
          <button
            onClick={() => setAlertsOpen((o) => !o)}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "var(--plt-muted)",
              padding: 6,
              borderRadius: 6,
              position: "relative",
              display: "flex",
              alignItems: "center",
            }}
            title="Notifications"
          >
            <Bell size={20} />
            {unreadCount > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: 2,
                  right: 2,
                  width: 16,
                  height: 16,
                  borderRadius: "50%",
                  background: "#ef4444",
                  color: "#fff",
                  fontSize: 10,
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  lineHeight: 1,
                }}
              >
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>

          {alertsOpen && (
            <div
              style={{
                position: "absolute",
                right: 0,
                top: "calc(100% + 8px)",
                width: 320,
                background: "var(--plt-surface)",
                border: "1px solid var(--plt-border)",
                borderRadius: 10,
                boxShadow: "0 8px 24px rgba(0,0,0,0.3)",
                zIndex: 50,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  padding: "12px 16px",
                  borderBottom: "1px solid var(--plt-border)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 600, color: "var(--plt-text)" }}>
                  Alerts
                </span>
                <button
                  onClick={() => setAlertsOpen(false)}
                  style={{ background: "none", border: "none", cursor: "pointer", color: "var(--plt-muted)", padding: 2, display: "flex" }}
                >
                  <X size={14} />
                </button>
              </div>

              {alerts.length === 0 ? (
                <div style={{ padding: "24px 16px", textAlign: "center", color: "var(--plt-muted)", fontSize: 13 }}>
                  No active alerts
                </div>
              ) : (
                alerts.slice(0, 5).map((alert) => (
                  <div
                    key={alert.id}
                    style={{
                      padding: "10px 16px",
                      borderBottom: "1px solid var(--plt-border)",
                      display: "flex",
                      gap: 10,
                      alignItems: "flex-start",
                    }}
                  >
                    <span
                      style={{
                        flexShrink: 0,
                        marginTop: 2,
                        padding: "1px 6px",
                        borderRadius: 4,
                        fontSize: 10,
                        fontWeight: 700,
                        background: `${severityColor(alert.severity)}22`,
                        color: severityColor(alert.severity),
                        border: `1px solid ${severityColor(alert.severity)}44`,
                      }}
                    >
                      {alert.severity}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ margin: 0, fontSize: 12, color: "var(--plt-text)", wordBreak: "break-word" }}>
                        {alert.message}
                      </p>
                      <p style={{ margin: "2px 0 0", fontSize: 11, color: "var(--plt-muted)" }}>
                        {formatIST(alert.createdAt)}
                      </p>
                    </div>
                  </div>
                ))
              )}

              <div style={{ padding: "10px 16px" }}>
                <Link
                  href="/platform/audit-log"
                  onClick={() => setAlertsOpen(false)}
                  style={{ fontSize: 12, color: "var(--plt-gold)", textDecoration: "none" }}
                >
                  View all →
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Theme toggle */}
        <button
          onClick={toggleTheme}
          style={{
            background: "none",
            border: "none",
            cursor: "pointer",
            color: "var(--plt-muted)",
            padding: 6,
            borderRadius: 6,
            display: "flex",
            alignItems: "center",
          }}
          title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
        >
          {theme === "dark" ? <Sun size={20} /> : <Moon size={20} />}
        </button>

        {/* User menu */}
        {user && (
          <div ref={userMenuRef} style={{ position: "relative" }}>
            <button
              onClick={() => setUserMenuOpen((o) => !o)}
              style={{
                background: "var(--plt-gold-dim)",
                border: "1px solid var(--plt-border)",
                cursor: "pointer",
                color: "var(--plt-text)",
                padding: "5px 10px",
                borderRadius: 8,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  background: "var(--plt-gold)",
                  color: "#0b1220",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 11,
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                {userInitials(user.name)}
              </span>
              <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                <span style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.2 }}>{user.name}</span>
                <span style={{ fontSize: 10, color: "var(--plt-muted)", lineHeight: 1.2 }}>{user.role}</span>
              </span>
              <ChevronDown size={14} style={{ color: "var(--plt-muted)" }} />
            </button>

            {userMenuOpen && (
              <div
                style={{
                  position: "absolute",
                  right: 0,
                  top: "calc(100% + 8px)",
                  width: 200,
                  background: "var(--plt-surface)",
                  border: "1px solid var(--plt-border)",
                  borderRadius: 10,
                  boxShadow: "0 8px 24px rgba(0,0,0,0.3)",
                  zIndex: 50,
                  overflow: "hidden",
                }}
              >
                <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--plt-border)" }}>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "var(--plt-text)" }}>{user.name}</p>
                  <p style={{ margin: "2px 0 0", fontSize: 11, color: "var(--plt-muted)" }}>{user.email}</p>
                </div>

                <Link
                  href="/platform/security"
                  onClick={() => setUserMenuOpen(false)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 16px",
                    color: "var(--plt-muted)",
                    textDecoration: "none",
                    fontSize: 13,
                    borderBottom: "1px solid var(--plt-border)",
                  }}
                >
                  <Lock size={14} />
                  Security
                </Link>

                <Link
                  href="/platform/change-password"
                  onClick={() => setUserMenuOpen(false)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 16px",
                    color: "var(--plt-muted)",
                    textDecoration: "none",
                    fontSize: 13,
                    borderBottom: "1px solid var(--plt-border)",
                  }}
                >
                  <KeyRound size={14} />
                  Change password
                </Link>

                <button
                  onClick={() => {
                    setUserMenuOpen(false);
                    logout.mutate(undefined, {
                      onSuccess: () => router.replace("/login"),
                    });
                  }}
                  disabled={logout.isPending}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 16px",
                    color: "#ef4444",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    fontSize: 13,
                    width: "100%",
                    textAlign: "left",
                    opacity: logout.isPending ? 0.5 : 1,
                  }}
                >
                  <LogOut size={14} />
                  {logout.isPending ? "Signing out…" : "Sign out"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
