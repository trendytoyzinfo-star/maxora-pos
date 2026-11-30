"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import {
  planButton,
  planCard,
  planInput,
  platformRequest,
  type FeatureFlag,
} from "@/lib/platform-plans";

const EMPTY = { key: "", name: "", description: "", defaultEnabled: false };

export default function PlatformFlagsPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [flags, setFlags] = useState<FeatureFlag[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);

  const load = useCallback(async () => {
    try {
      setFlags(await platformRequest<FeatureFlag[]>("flags"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => { if (me) void load(); }, [me, load]);

  const canWrite = me?.role === "SUPER_ADMIN" || me?.role === "PLATFORM_ADMIN";

  async function run(action: () => Promise<unknown>) {
    setSaving(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    void run(async () => {
      await platformRequest("flags", "POST", form);
      setForm(EMPTY);
    });
  }

  if (!me) return null;

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: 24 }}>
      <h1 style={{ margin: "0 0 6px", fontSize: 22, fontWeight: 700, color: "var(--plt-text)" }}>
        Flags and releases
      </h1>
      <p style={{ margin: "0 0 20px", fontSize: 13, color: "var(--plt-muted)" }}>
        A flag is on or off for all restaurants by default. Change it for one restaurant from its Feature flags tab.
      </p>

      {error && <div style={{ color: "#ef4444", fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {canWrite && (
        <form onSubmit={submit} style={planCard}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
            <label style={{ fontSize: 12, color: "var(--plt-muted)" }}>
              Key (cannot be changed later)
              <input
                required
                value={form.key}
                placeholder="online-ordering"
                onChange={(e) => setForm({ ...form, key: e.target.value })}
                style={{ ...planInput, marginTop: 4 }}
              />
            </label>
            <label style={{ fontSize: 12, color: "var(--plt-muted)" }}>
              Name
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                style={{ ...planInput, marginTop: 4 }}
              />
            </label>
            <label style={{ fontSize: 12, color: "var(--plt-muted)", gridColumn: "1 / -1" }}>
              Description (optional)
              <input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                style={{ ...planInput, marginTop: 4 }}
              />
            </label>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12, fontSize: 13, color: "var(--plt-text)" }}>
            <input
              type="checkbox"
              checked={form.defaultEnabled}
              onChange={(e) => setForm({ ...form, defaultEnabled: e.target.checked })}
            />
            On by default for all restaurants
          </label>
          <button type="submit" disabled={saving} style={{ ...planButton, color: "var(--plt-gold)", marginTop: 16 }}>
            Add flag
          </button>
        </form>
      )}

      {flags === null ? (
        <div style={{ color: "var(--plt-muted)", fontSize: 13 }}>Loading…</div>
      ) : flags.length === 0 ? (
        <div style={{ ...planCard, color: "var(--plt-muted)", fontSize: 13 }}>No flags yet.</div>
      ) : (
        flags.map((f) => (
          <div key={f.key} style={planCard}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: "var(--plt-text)" }}>{f.name}</div>
                <div style={{ fontSize: 12, color: "var(--plt-muted)", marginTop: 2 }}>
                  {f.key} · {f.overrideCount ?? 0} restaurant override{f.overrideCount === 1 ? "" : "s"}
                </div>
                {f.description && (
                  <div style={{ fontSize: 13, color: "var(--plt-muted)", marginTop: 6 }}>{f.description}</div>
                )}
              </div>
              {canWrite ? (
                <button
                  disabled={saving}
                  onClick={() => run(() => platformRequest(`flags/${encodeURIComponent(f.key)}`, "PATCH", { defaultEnabled: !f.defaultEnabled }))}
                  style={{ ...planButton, color: f.defaultEnabled ? "var(--plt-gold)" : "var(--plt-text)" }}
                >
                  Default: {f.defaultEnabled ? "ON" : "OFF"}
                </button>
              ) : (
                <div style={{ fontSize: 13, color: "var(--plt-muted)" }}>Default: {f.defaultEnabled ? "ON" : "OFF"}</div>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
