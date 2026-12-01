"use client";

import React, { useEffect, useState } from "react";

interface SupportInfo {
  id: string;
  restaurant: string;
  expiresAt: string;
}

const COOKIE = "maxora_support";

function readCookie(): SupportInfo | null {
  try {
    const part = document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE}=`));
    if (!part) return null;
    // The browser hands the cookie back URL-encoded; decode until it is JSON.
    let raw = part.slice(COOKIE.length + 1);
    for (let i = 0; i < 3; i++) {
      try {
        const info = JSON.parse(raw);
        return typeof info?.id === "string" && typeof info?.expiresAt === "string" ? info : null;
      } catch {
        raw = decodeURIComponent(raw);
      }
    }
    return null;
  } catch {
    return null;
  }
}

/** Close this tab if the Super Admin page opened it; otherwise go back to that page. */
function leaveSupport() {
  window.close();
  setTimeout(() => {
    window.location.href = "/platform/support-access";
  }, 400);
}

/**
 * Shown only while a platform admin is in read-only support mode (the
 * backend sets the maxora_support cookie). Renders nothing for normal users.
 */
export function SupportBanner() {
  const [info, setInfo] = useState<SupportInfo | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    setInfo(readCookie());
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const msLeft = info ? new Date(info.expiresAt).getTime() - now : 0;

  useEffect(() => {
    if (info && msLeft <= 0) leaveSupport();
  }, [info, msLeft]);

  if (!info) return null;

  async function exit() {
    setLeaving(true);
    try {
      await fetch("/api/v1/support/exit", { method: "POST", credentials: "include" });
    } finally {
      leaveSupport();
    }
  }

  const minutes = Math.max(1, Math.ceil(msLeft / 60_000));
  return (
    <div
      role="status"
      style={{
        position: "fixed",
        top: 8,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "6px 14px",
        borderRadius: 999,
        background: "#B45309",
        color: "#fff",
        fontSize: 12,
        fontWeight: 600,
        boxShadow: "0 2px 10px rgba(0,0,0,0.35)",
      }}
    >
      <span>
        Support mode · {info.restaurant} · read-only · {minutes} min left
      </span>
      <button
        onClick={exit}
        disabled={leaving}
        style={{
          background: "#fff",
          color: "#B45309",
          border: "none",
          borderRadius: 999,
          padding: "3px 10px",
          fontSize: 12,
          fontWeight: 700,
          cursor: "pointer",
        }}
      >
        {leaving ? "Exiting…" : "Exit"}
      </button>
    </div>
  );
}
