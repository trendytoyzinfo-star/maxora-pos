"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import {
  limitText,
  planButton,
  planCard,
  planInput,
  platformRequest,
  type Plan,
} from "@/lib/platform-plans";

const EMPTY = {
  name: "",
  monthlyPriceInr: "",
  maxBranches: "",
  maxStaff: "",
  maxTables: "",
  trialDays: "14",
};
type Form = typeof EMPTY;

const FIELDS: { key: keyof Form; label: string }[] = [
  { key: "name", label: "Plan name" },
  { key: "monthlyPriceInr", label: "Price per month (₹)" },
  { key: "maxBranches", label: "Max branches (empty = unlimited)" },
  { key: "maxStaff", label: "Max staff (empty = unlimited)" },
  { key: "maxTables", label: "Max tables (empty = unlimited)" },
  { key: "trialDays", label: "Trial days (0 = no trial)" },
];

export default function PlatformPlansPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);

  const load = useCallback(async () => {
    try {
      setPlans(await platformRequest<Plan[]>("plans"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => { if (me) void load(); }, [me, load]);

  const canWrite = me?.role === "SUPER_ADMIN" || me?.role === "PLATFORM_ADMIN";

  function reset() {
    setForm(EMPTY);
    setEditing(null);
  }

  function edit(p: Plan) {
    setEditing(p.id);
    setError(null);
    setForm({
      name: p.name,
      monthlyPriceInr: String(p.monthlyPriceInr),
      maxBranches: p.maxBranches?.toString() ?? "",
      maxStaff: p.maxStaff?.toString() ?? "",
      maxTables: p.maxTables?.toString() ?? "",
      trialDays: String(p.trialDays),
    });
  }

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
    const limit = (v: string) => (v.trim() === "" ? null : Number(v));
    const body = {
      name: form.name,
      monthlyPriceInr: Number(form.monthlyPriceInr),
      maxBranches: limit(form.maxBranches),
      maxStaff: limit(form.maxStaff),
      maxTables: limit(form.maxTables),
      trialDays: Number(form.trialDays || 0),
    };
    void run(async () => {
      await platformRequest(editing ? `plans/${editing}` : "plans", editing ? "PATCH" : "POST", body);
      reset();
    });
  }

  if (!me) return null;

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: 24 }}>
      <h1 style={{ margin: "0 0 20px", fontSize: 22, fontWeight: 700, color: "var(--plt-text)" }}>
        SaaS plans
      </h1>

      {error && <div style={{ color: "#ef4444", fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {canWrite && (
        <form onSubmit={submit} style={planCard}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
            {FIELDS.map((f) => (
              <label key={f.key} style={{ fontSize: 12, color: "var(--plt-muted)" }}>
                {f.label}
                <input
                  type={f.key === "name" ? "text" : "number"}
                  min={0}
                  required={f.key === "name" || f.key === "monthlyPriceInr"}
                  value={form[f.key]}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                  style={{ ...planInput, marginTop: 4 }}
                />
              </label>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
            <button type="submit" disabled={saving} style={{ ...planButton, color: "var(--plt-gold)" }}>
              {editing ? "Save changes" : "Add plan"}
            </button>
            {editing && (
              <button type="button" onClick={reset} style={planButton}>Cancel</button>
            )}
          </div>
        </form>
      )}

      {plans === null ? (
        <div style={{ color: "var(--plt-muted)", fontSize: 13 }}>Loading…</div>
      ) : plans.length === 0 ? (
        <div style={{ ...planCard, color: "var(--plt-muted)", fontSize: 13 }}>No plans yet.</div>
      ) : (
        plans.map((p) => (
          <div key={p.id} style={{ ...planCard, opacity: p.active ? 1 : 0.6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: "var(--plt-text)" }}>
                  {p.name}{!p.active && " (deactivated)"}
                </div>
                <div style={{ fontSize: 14, color: "var(--plt-gold)", marginTop: 2 }}>
                  ₹{p.monthlyPriceInr.toLocaleString("en-IN")} / month
                </div>
                <div style={{ fontSize: 12, color: "var(--plt-muted)", marginTop: 6 }}>
                  Branches: {limitText(p.maxBranches)} · Staff: {limitText(p.maxStaff)} · Tables: {limitText(p.maxTables)} · Trial: {p.trialDays} days · Restaurants: {p.restaurantCount ?? 0}
                </div>
              </div>
              {canWrite && (
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button onClick={() => edit(p)} style={planButton}>Edit</button>
                  <button
                    onClick={() => run(() => platformRequest(`plans/${p.id}`, "PATCH", { active: !p.active }))}
                    disabled={saving}
                    style={planButton}
                  >
                    {p.active ? "Deactivate" : "Activate"}
                  </button>
                </div>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
