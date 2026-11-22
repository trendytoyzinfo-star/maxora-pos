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
          <main className="flex-1 overflow-y-auto p-6">{children}</main>
        </div>
      </div>
    </PlatformShellContext.Provider>
  );
}
