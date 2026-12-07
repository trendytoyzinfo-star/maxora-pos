"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePlatformCurrentUser } from "@/hooks/use-platform-auth";
import { planButton, planCard, planInput, platformRequest } from "@/lib/platform-plans";
import { ErrorBar, Page, Tabs, fmtDateTime, label, muted } from "@/lib/platform-ui";

type Values = Record<string, string | number>;
interface All {
  company: Values; defaults: Values; email: Values;
  updatedAt: Record<string, string>;
}
type Group = "company" | "defaults" | "email";

const FIELDS: Record<Group, Array<{ key: string; label: string; type?: "number" | "textarea"; hint?: string }>> = {
  company: [
    { key: "name", label: "Company name" },
    { key: "legalName", label: "Legal name (as on invoices)" },
    { key: "gstin", label: "GSTIN", hint: "15 characters, like 27ABCDE1234F1Z5. Leave empty if you have none." },
    { key: "address", label: "Address", type: "textarea" },
    { key: "phone", label: "Phone", hint: "Shown to restaurants as the urgent support number." },
    { key: "email", label: "Company email", hint: "Shown to restaurants as the urgent support email." },
  ],
  defaults: [
    { key: "trialDays", label: "Default trial days", type: "number", hint: "0 to 90." },
    { key: "currency", label: "Currency code", hint: "Three letters, like INR." },
    { key: "taxRatePercent", label: "Tax rate (%)", type: "number", hint: "0 to 40." },
  ],
  email: [
    { key: "fromName", label: "Sender name" },
    { key: "fromEmail", label: "Sender email" },
    { key: "replyTo", label: "Reply-to email" },
  ],
};

export default function SettingsPage() {
  const router = useRouter();
  const { data: me, error: authError } = usePlatformCurrentUser();
  const [all, setAll] = useState<All | null>(null);
  const [group, setGroup] = useState<Group>("company");
  const [form, setForm] = useState<Values>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (authError) router.replace("/login"); }, [authError, router]);

  const load = useCallback(async () => {
    try { setAll(await platformRequest<All>("settings")); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { if (me) void load(); }, [me, load]);
  useEffect(() => { if (all) { setForm({ ...all[group] }); setSaved(false); setError(null); } }, [all, group]);

  const canEdit = me?.role === "SUPER_ADMIN";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setSaved(false);
    try {
      await platformRequest(`settings/${group}`, "PUT", form);
      await load();
      setSaved(true);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  if (!me) return null;

  return (
    <Page
      title="Settings"
      subtitle={canEdit ? "Company details, defaults and the email sender." : "Only a Super Admin can change these. You can read them."}
    >
      <ErrorBar message={error} onClose={() => setError(null)} />
      <div style={{ marginBottom: 14 }}>
        <Tabs<Group>
          value={group}
          onChange={setGroup}
          items={[{ key: "company", label: "Company" }, { key: "defaults", label: "Defaults" }, { key: "email", label: "Email sender" }]}
        />
      </div>
      {!all ? <div style={muted}>Loading…</div> : (
        <form onSubmit={save} style={{ ...planCard, maxWidth: 640 }}>
          <div style={{ display: "grid", gap: 14 }}>
            {FIELDS[group].map((f) => (
              <label key={f.key} style={label}>
                {f.label}
                {f.type === "textarea" ? (
                  <textarea rows={3} disabled={!canEdit} value={String(form[f.key] ?? "")} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} style={{ ...planInput, marginTop: 4, resize: "vertical" }} />
                ) : (
                  <input
                    type={f.type === "number" ? "number" : "text"} disabled={!canEdit}
                    value={String(form[f.key] ?? "")}
                    onChange={(e) => setForm({ ...form, [f.key]: f.type === "number" ? e.target.value : e.target.value })}
                    style={{ ...planInput, marginTop: 4 }}
                  />
                )}
                {f.hint && <span style={{ ...muted, display: "block", marginTop: 2 }}>{f.hint}</span>}
              </label>
            ))}
          </div>
          {canEdit && (
            <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 16 }}>
              <button type="submit" disabled={busy} style={{ ...planButton, color: "var(--plt-gold)" }}>{busy ? "Saving…" : "Save changes"}</button>
              {saved && <span style={{ color: "#4ade80", fontSize: 13 }}>Saved.</span>}
              {all.updatedAt[group] && <span style={muted}>Last saved {fmtDateTime(all.updatedAt[group])}</span>}
            </div>
          )}
        </form>
      )}
    </Page>
  );
}
