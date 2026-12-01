"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SERVER_ERROR_MESSAGE } from "@/lib/safe-fetch";

async function readError(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const body = JSON.parse(text) as { message?: string | string[] };
    const msg = Array.isArray(body.message) ? body.message[0] : body.message;
    if (msg && res.status < 500) return msg;
  } catch {
    // not JSON: fall through
  }
  return SERVER_ERROR_MESSAGE;
}

/** Super Admin: change my own password. All my sessions end, so I sign in again. */
export default function PlatformChangePasswordPage() {
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!current || !next) return setError("Please fill in every field.");
    if (next.length < 12) return setError("The new password must be at least 12 characters.");
    if (next !== again) return setError("The two new passwords do not match.");
    setPending(true);
    try {
      const res = await fetch("/api/platform/auth/change-password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      if (!res.ok) {
        if (res.status === 401) return router.push("/login");
        return setError(await readError(res));
      }
      router.push("/login");
    } catch {
      setError(SERVER_ERROR_MESSAGE);
    } finally {
      setPending(false);
    }
  };

  const field = "h-10 w-full rounded-md border border-border bg-background px-3 text-sm";

  return (
    <div className="mx-auto w-full max-w-md p-6">
      <h1 className="text-xl font-semibold">Change password</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Use at least 12 characters with 3 of: lowercase, capital letters, numbers, symbols. You will be signed
        out everywhere and sign in again with the new password.
      </p>
      <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-4" noValidate>
        <label className="flex flex-col gap-1 text-sm">
          Current password
          <input
            type="password"
            autoComplete="current-password"
            className={field}
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoFocus
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          New password
          <input
            type="password"
            autoComplete="new-password"
            className={field}
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Repeat new password
          <input
            type="password"
            autoComplete="new-password"
            className={field}
            value={again}
            onChange={(e) => setAgain(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="h-10 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60"
        >
          {pending ? "Saving…" : "Change password"}
        </button>
      </form>
    </div>
  );
}
