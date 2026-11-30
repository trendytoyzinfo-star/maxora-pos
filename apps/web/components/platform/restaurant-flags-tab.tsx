"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  planButton,
  planCard,
  platformRequest,
  type RestaurantFlag,
} from "@/lib/platform-plans";

type Choice = "default" | "on" | "off";

const toChoice = (o: boolean | null): Choice => (o === null ? "default" : o ? "on" : "off");
const toValue = (c: Choice): boolean | null => (c === "default" ? null : c === "on");

export function RestaurantFlagsTab({
  restaurantId,
  canWrite,
}: {
  restaurantId: string;
  canWrite: boolean;
}) {
  const [flags, setFlags] = useState<RestaurantFlag[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setFlags(await platformRequest<RestaurantFlag[]>(`restaurants/${restaurantId}/flags`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [restaurantId]);

  useEffect(() => { void load(); }, [load]);

  async function change(key: string, choice: Choice) {
    setBusyKey(key);
    setError(null);
    try {
      await platformRequest(`restaurants/${restaurantId}/flags/${encodeURIComponent(key)}`, "PUT", {
        enabled: toValue(choice),
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyKey(null);
    }
  }

  if (!flags) {
    return <div style={{ color: error ? "#ef4444" : "var(--plt-muted)", fontSize: 13 }}>{error ?? "Loading…"}</div>;
  }

  return (
    <>
      {error && <div style={{ color: "#ef4444", fontSize: 13, marginBottom: 12 }}>{error}</div>}
      {flags.length === 0 ? (
        <div style={{ ...planCard, color: "var(--plt-muted)", fontSize: 13 }}>
          No feature flags yet. Create them in Flags and releases.
        </div>
      ) : (
        flags.map((f) => (
          <div key={f.key} style={{ ...planCard, marginBottom: 12, padding: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--plt-text)" }}>{f.name}</div>
                <div style={{ fontSize: 12, color: "var(--plt-muted)", marginTop: 2 }}>
                  {f.key} · default {f.defaultEnabled ? "on" : "off"} ·{" "}
                  <span style={{ color: f.effective ? "var(--plt-gold)" : "var(--plt-muted)", fontWeight: 600 }}>
                    {f.effective ? "ON for this restaurant" : "OFF for this restaurant"}
                  </span>
                </div>
                {f.description && (
                  <div style={{ fontSize: 12, color: "var(--plt-muted)", marginTop: 4 }}>{f.description}</div>
                )}
              </div>
              {canWrite && (
                <div style={{ display: "flex", gap: 6 }}>
                  {(["default", "on", "off"] as Choice[]).map((c) => {
                    const active = toChoice(f.override) === c;
                    return (
                      <button
                        key={c}
                        disabled={busyKey === f.key || active}
                        onClick={() => change(f.key, c)}
                        style={{
                          ...planButton,
                          padding: "6px 12px",
                          color: active ? "var(--plt-gold)" : "var(--plt-text)",
                          borderColor: active ? "var(--plt-gold)" : "var(--plt-border)",
                        }}
                      >
                        {c === "default" ? "Default" : c === "on" ? "On" : "Off"}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ))
      )}
    </>
  );
}
