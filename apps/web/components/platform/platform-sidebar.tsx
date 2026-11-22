"use client";

import React, { useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as LucideIcons from "lucide-react";
import { X } from "lucide-react";
import { usePlatformShell } from "@/components/platform/platform-shell";
import {
  NAV_GROUPS,
  ROLE_ALLOWED_ROUTES,
  type PlatformRole,
} from "@/components/platform/platform-nav-config";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";

// ── Icon resolver ─────────────────────────────────────────────────────────────

function NavIcon({ name, size = 18 }: { name: string; size?: number }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Icon = (LucideIcons as Record<string, any>)[name] as
    | React.ComponentType<{ size?: number; strokeWidth?: number }>
    | undefined;
  if (!Icon) return null;
  return <Icon size={size} strokeWidth={1.6} />;
}

// ── Sidebar ───────────────────────────────────────────────────────────────────

export function PlatformSidebar() {
  const { sidebarCollapsed, setSidebarCollapsed, mobileDrawerOpen, setMobileDrawerOpen, theme } =
    usePlatformShell();
  const pathname = usePathname();
  const { data: user } = usePlatformCurrentUser();
  const backdropRef = useRef<HTMLDivElement>(null);

  const role = (user?.role ?? "SUPER_ADMIN") as PlatformRole;
  const allowedRoutes = ROLE_ALLOWED_ROUTES[role] ?? new Set<string>();

  // Close mobile drawer on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (
        mobileDrawerOpen &&
        backdropRef.current &&
        backdropRef.current === e.target
      ) {
        setMobileDrawerOpen(false);
      }
    }
    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, [mobileDrawerOpen, setMobileDrawerOpen]);

  const logoSrc =
    theme === "light" ? "/maxora-logo-full-light.png" : "/maxora-logo-full.png";

  const sidebarContent = (
    <aside
      style={{
        width: sidebarCollapsed ? "var(--plt-sidebar-icon-w)" : "var(--plt-sidebar-w)",
        background: "var(--plt-surface)",
        borderRight: "1px solid var(--plt-border)",
        transition: "width 0.2s ease",
        display: "flex",
        flexDirection: "column",
        flexShrink: 0,
        height: "100%",
        overflowX: "hidden",
        overflowY: "auto",
      }}
    >
      {/* Logo area */}
      <div
        style={{
          padding: sidebarCollapsed ? "16px 0" : "16px 20px",
          display: "flex",
          flexDirection: "column",
          alignItems: sidebarCollapsed ? "center" : "flex-start",
          borderBottom: "1px solid var(--plt-border)",
          gap: 4,
          minHeight: 72,
          justifyContent: "center",
        }}
      >
        {sidebarCollapsed ? (
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              background: "var(--plt-gold-dim)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--plt-gold)",
              fontWeight: 700,
              fontSize: 14,
            }}
          >
            M
          </div>
        ) : (
          <>
            <Image
              src={logoSrc}
              alt="Maxora"
              width={120}
              height={28}
              style={{ objectFit: "contain", objectPosition: "left" }}
            />
            <span
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: "var(--plt-gold)",
                letterSpacing: "0.08em",
                textTransform: "uppercase",
              }}
            >
              Super Admin
            </span>
          </>
        )}
      </div>

      {/* Nav groups */}
      <nav style={{ flex: 1, padding: "12px 0" }}>
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter(
            (item) => item.roles === null || allowedRoutes.has(item.href)
          );
          if (visibleItems.length === 0) return null;

          return (
            <div key={group.key} style={{ marginBottom: 8 }}>
              {!sidebarCollapsed && (
                <div
                  style={{
                    padding: "6px 20px 2px",
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: "0.1em",
                    textTransform: "uppercase",
                    color: "var(--plt-muted)",
                  }}
                >
                  {group.label}
                </div>
              )}

              {visibleItems.map((item) => {
                const isActive =
                  pathname === item.href ||
                  (item.href !== "/platform/dashboard" &&
                    pathname.startsWith(item.href));

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: sidebarCollapsed ? "9px 0" : "9px 20px",
                      justifyContent: sidebarCollapsed ? "center" : "flex-start",
                      textDecoration: "none",
                      color: isActive ? "var(--plt-gold)" : "var(--plt-muted)",
                      background: isActive ? "var(--plt-gold-dim)" : "transparent",
                      borderLeft: isActive
                        ? "3px solid var(--plt-gold)"
                        : "3px solid transparent",
                      fontSize: 13,
                      fontWeight: isActive ? 600 : 400,
                      transition: "background 0.15s, color 0.15s",
                      position: "relative",
                    }}
                    onMouseEnter={(e) => {
                      if (!isActive) {
                        (e.currentTarget as HTMLElement).style.background =
                          "rgba(148,163,184,0.06)";
                        (e.currentTarget as HTMLElement).style.color =
                          "var(--plt-text)";
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isActive) {
                        (e.currentTarget as HTMLElement).style.background =
                          "transparent";
                        (e.currentTarget as HTMLElement).style.color =
                          "var(--plt-muted)";
                      }
                    }}
                    title={sidebarCollapsed ? item.label : undefined}
                  >
                    <NavIcon name={item.icon} />
                    {!sidebarCollapsed && (
                      <span style={{ whiteSpace: "nowrap" }}>{item.label}</span>
                    )}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Collapse toggle (desktop only) */}
      <div
        style={{
          borderTop: "1px solid var(--plt-border)",
          padding: "12px",
          display: "flex",
          justifyContent: sidebarCollapsed ? "center" : "flex-end",
        }}
      >
        <button
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          style={{
            background: "none",
            border: "none",
            cursor: "pointer",
            color: "var(--plt-muted)",
            padding: 4,
            borderRadius: 6,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <NavIcon name={sidebarCollapsed ? "ChevronRight" : "ChevronLeft"} size={16} />
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Mobile drawer overlay */}
      {mobileDrawerOpen && (
        <div
          ref={backdropRef}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.5)",
            zIndex: 40,
            display: "flex",
          }}
        >
          <div style={{ position: "relative", height: "100%", zIndex: 50 }}>
            {sidebarContent}
            <button
              onClick={() => setMobileDrawerOpen(false)}
              style={{
                position: "absolute",
                top: 12,
                right: -40,
                background: "var(--plt-surface)",
                border: "1px solid var(--plt-border)",
                borderRadius: "50%",
                padding: 6,
                cursor: "pointer",
                color: "var(--plt-text)",
                display: "flex",
              }}
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Desktop sidebar — hidden on mobile */}
      <div className="hidden md:flex" style={{ height: "100%" }}>
        {sidebarContent}
      </div>
    </>
  );
}
