"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useReopenInfo, useReopenOrder } from "@/hooks/use-orders";
import { ApiError } from "@/lib/api";

const REASONS = ["Wrong item billed", "Wrong payment method", "Guest changed the order", "Discount missed"];

// Takes a paid bill back to OPEN on the same trading day. A manager or owner does it from their own login; anyone else
// picks a manager or owner and that person types their own PIN at the counter.
export function ReopenBillDialog({
  branchId,
  orderId,
  orderNumber,
  open,
  onOpenChange,
  onReopened,
}: {
  branchId: string | null;
  orderId: string;
  orderNumber: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReopened?: () => void;
}) {
  const info = useReopenInfo(branchId, orderId, open);
  const reopen = useReopenOrder(branchId);
  const [reason, setReason] = useState("");
  const [approverId, setApproverId] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  const data = info.data;
  const needsApprover = !!data && data.allowed && !data.canReopenDirectly;
  const ready =
    reason.trim().length >= 5 && (!needsApprover || (approverId !== "" && /^\d{4,8}$/.test(pin)));

  const close = (next: boolean) => {
    if (!next) {
      setError(null);
      setPin("");
    }
    onOpenChange(next);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    reopen.mutate(
      {
        orderId,
        dto: {
          reason: reason.trim(),
          ...(needsApprover ? { approverId, pin } : {}),
        },
      },
      {
        onSuccess: () => {
          setReason("");
          setApproverId("");
          setPin("");
          onOpenChange(false);
          onReopened?.();
        },
        onError: (err) => {
          setPin("");
          setError(err instanceof ApiError ? err.message : "Could not reopen the bill. Try again.");
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Reopen bill #{orderNumber}?</DialogTitle>
            <DialogDescription>
              The bill goes back to Open so it can be edited, cancelled or paid again. The payment, stock, loyalty
              points and gift-card money from this sale are reversed, and it is all kept in the audit log with your
              reason. This works only on the same trading day.
            </DialogDescription>
          </DialogHeader>

          {info.isLoading && <p className="text-sm text-muted-foreground">Checking this bill…</p>}
          {info.isError && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              Could not check this bill. Close this and try again.
            </p>
          )}
          {data && !data.allowed && (
            <p role="alert" className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">
              {data.blockedReason}
            </p>
          )}

          {data?.allowed && (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="reopen-reason">Reason</Label>
                <Input
                  id="reopen-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={300}
                  required
                  autoFocus
                  placeholder="Why does this paid bill need to change?"
                />
                <div className="flex flex-wrap gap-1.5">
                  {REASONS.map((r) => (
                    <Button
                      key={r}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => setReason(r)}
                    >
                      {r}
                    </Button>
                  ))}
                </div>
              </div>

              {needsApprover && (
                <div className="flex flex-col gap-3 rounded-lg border border-border bg-secondary/40 p-3">
                  <p className="text-sm font-medium">Manager approval</p>
                  {data.approvers.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No manager or owner has a PIN set yet. Ask the owner to set a PIN for a manager (Staff), or ask
                      a manager to reopen this bill from their own login.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="reopen-approver">Who is approving?</Label>
                        <select
                          id="reopen-approver"
                          value={approverId}
                          onChange={(e) => setApproverId(e.target.value)}
                          className="h-11 rounded-md border border-input bg-background px-3 text-sm"
                          required
                        >
                          <option value="">Choose a manager or owner</option>
                          {data.approvers.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({a.roleName.replace(/_/g, " ").toLowerCase()})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="reopen-pin">Their own PIN</Label>
                        <Input
                          id="reopen-pin"
                          type="password"
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={8}
                          value={pin}
                          onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                          placeholder="••••"
                          required
                        />
                        <p className="text-xs text-muted-foreground">
                          The approver types it themselves. Their name is saved with this change.
                        </p>
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11" onClick={() => close(false)}>
              Keep it paid
            </Button>
            <Button
              type="submit"
              className="h-11"
              disabled={!data?.allowed || reopen.isPending || !ready || (needsApprover && data.approvers.length === 0)}
            >
              {reopen.isPending ? "Reopening…" : "Reopen bill"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
