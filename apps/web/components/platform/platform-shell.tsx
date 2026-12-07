"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { PlatformSidebar } from "@/components/platform/platform-sidebar";
import { PlatformHeader } from "@/components/platform/platform-header";
import { usePathname, useRouter } from "next/navigation";
import { ROLE_ALLOWED_ROUTES } from "@/components/platform/platform-nav-config";
import type { PlatformRole } from "@maxora/types";

// ── Context ──────────────────────────────────────────────────────────────────

interface PlatformShellContextValue {
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
  mobileDrawerOpen: boolean;
  setMobileDrawerOpen: (v: boolean) => void;
  theme: "dark" | "light";
  toggleTheme: () => void;
}

const PlatformShellContext = createContext<PlatformShellContextValue | null>(
  null
);

export function usePlatformShell(): PlatformShellContextValue {
  const ctx = useContext(PlatformShellContext);
  if (!ctx) {
    throw new Error(
      "usePlatformShell must be used inside <PlatformShell />"
    );
  }
  return ctx;
}

// ── Shell component ───────────────────────────────────────────────────────────

export function PlatformShell({ children }: { children: React.ReactNode }) {
  const shellRef = useRef<HTMLDivElement>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  // Restore theme from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem("plt-theme");
      if (stored === "light" || stored === "dark") {
        setTheme(stored);
      }
    } catch {
      // SSR / private browsing — ignore
    }
  }, []);

  // Keep data-theme attribute in sync with state
  useEffect(() => {
    if (shellRef.current) {
      if (theme === "light") {
        shellRef.current.setAttribute("data-theme", "light");
      } else {
        shellRef.current.removeAttribute("data-theme");
      }
    }
  }, [theme]);

  // Auto-collapse sidebar on tablet, expand on desktop
  useEffect(() => {
    function handleResize() {
      const w = window.innerWidth;
      if (w >= 768 && w < 1024) {
        setSidebarCollapsed(true);
      } else if (w >= 1024) {
        setSidebarCollapsed(false);
      }
    }
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const router = useRouter();
  const pathname = usePathname();
  const [role, setRole] = useState<PlatformRole | null>(null);

  // Pages that are not in the menu but every signed-in person needs.
  const OPEN_PAGES = ["/platform/change-password", "/platform/2fa-setup"];
  // A page is allowed when the menu allows it, or it is a page inside an allowed section
  // (for example one restaurant under Restaurants).
  const allowed =
    role === null ||
    OPEN_PAGES.includes(pathname) ||
    [...ROLE_ALLOWED_ROUTES[role]].some((href) => pathname === href || pathname.startsWith(href + "/"));

  // Someone with a temporary password has to choose their own first. The server also blocks every other call.
  useEffect(() => {
    if (pathname === "/platform/change-password") return;
    let cancelled = false;
    fetch("/api/platform/me", { credentials: "include" })
      .then((r) => {
        // Signed out (for example suspended or password reset by an admin): go to the sign-in page.
        if (r.status === 401) {
          router.replace("/login");
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((me: { mustChangePassword?: boolean; role?: PlatformRole } | null) => {
        if (cancelled) return;
        if (me?.role) setRole(me.role);
        if (me?.mustChangePassword) router.replace("/platform/change-password");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pathname, router]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("plt-theme", next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  return (
    <PlatformShellContext.Provider
      value={{
        sidebarCollapsed,
        setSidebarCollapsed,
        mobileDrawerOpen,
        setMobileDrawerOpen,
        theme,
        toggleTheme,
      }}
    >
      <div
        ref={shellRef}
        className="platform-shell flex h-screen overflow-hidden"
      >
        <PlatformSidebar />
        <div className="flex flex-col flex-1 overflow-hidden">
          <PlatformHeader />
          <main className="flex-1 overflow-y-auto p-6">
            {allowed ? (
              children
            ) : (
              <div style={{ maxWidth: 480, margin: "80px auto", textAlign: "center", color: "var(--plt-text)" }}>
                <h1 style={{ fontSize: 22, fontWeight: 700 }}>No access</h1>
                <p style={{ fontSize: 14, color: "var(--plt-muted)", marginTop: 8 }}>
                  Your role does not have access to this page.
                </p>
                <button
                  onClick={() => router.replace("/platform/dashboard")}
                  style={{ marginTop: 16, padding: "8px 14px", borderRadius: 8, border: "1px solid var(--plt-border)", color: "var(--plt-text)", cursor: "pointer" }}
                >
                  Go to dashboard
                </button>
              </div>
            )}
          </main>
        </div>
      </div>
    </PlatformShellContext.Provider>
  );
}
