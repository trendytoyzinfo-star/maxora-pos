"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { SERVER_ERROR_MESSAGE } from "@/lib/safe-fetch";

/** Reads an error message from a response without ever throwing "Unexpected token". */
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

/**
 * Where a restaurant owner lands after signing in with a temporary password
 * (set by the Super Admin). The backend lets nothing else through until this is done.
 */
export default function ChangePasswordPage() {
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
    if (next.length < 10) return setError("The new password must be at least 10 characters.");
    if (next !== again) return setError("The two new passwords do not match.");
    setPending(true);
    try {
      const res = await fetch("/api/v1/auth/change-password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      if (!res.ok) {
        if (res.status === 401) return router.push("/login");
        return setError(await readError(res));
      }
      router.push("/dashboard");
    } catch {
      setError(SERVER_ERROR_MESSAGE);
    } finally {
      setPending(false);
    }
  };

  const signOut = async () => {
    await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
    router.push("/login");
  };

  return (
    <main className="relative flex flex-1 items-center justify-center overflow-hidden bg-background px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-2 text-center">
          <Image
            src="/brand-lockup-transparent.png"
            alt="Maxora POS"
            width={320}
            height={156}
            priority
            className="h-auto w-full max-w-[320px] object-contain"
          />
          <h1 className="text-lg font-semibold">Choose a new password</h1>
          <p className="text-sm text-muted-foreground">
            You signed in with a temporary password. Set your own to continue.
          </p>
        </div>

        <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
          <div className="flex flex-col gap-2">
            <Label htmlFor="current">Temporary password</Label>
            <PasswordInput
              id="current"
              autoComplete="current-password"
              className="h-11"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoFocus
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="next">New password</Label>
            <PasswordInput
              id="next"
              autoComplete="new-password"
              className="h-11"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">At least 10 characters.</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="again">Repeat new password</Label>
            <PasswordInput
              id="again"
              autoComplete="new-password"
              className="h-11"
              value={again}
              onChange={(e) => setAgain(e.target.value)}
            />
          </div>

          {error && (
            <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
              <AlertCircle className="size-4 shrink-0" aria-hidden />
              {error}
            </p>
          )}

          <Button type="submit" className="h-11 w-full" disabled={pending}>
            {pending ? "Saving…" : "Save password"}
          </Button>
          <button
            type="button"
            onClick={signOut}
            className="text-center text-xs text-muted-foreground hover:text-foreground"
          >
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
