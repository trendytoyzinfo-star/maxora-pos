"use client";

import { COMPLIMENTARY_REASONS, type ComplimentaryReason } from "@maxora/types";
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
import {
  useComplimentaryApprovers,
  useMarkComplimentary,
  type CheckoutResult,
} from "@/hooks/use-orders";
import type { DiscountOfferState } from "@/components/pos/discount-dialog";
import { ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

export function ComplimentaryDialog({
  branchId,
  orderId,
  orderNumber,
  totalDue,
  customerId,
  tipAmount,
  offers,
  open,
  onOpenChange,
  onConfirmed,
}: {
  branchId: string | null;
  orderId: string;
  orderNumber: string;
  totalDue: number;
  customerId?: string;
  tipAmount: number;
  offers: DiscountOfferState;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirmed: (result: CheckoutResult) => void;
}) {
  const approversQuery = useComplimentaryApprovers(branchId, open);
  const markComplimentary = useMarkComplimentary(branchId);

  const [reason, setReason] = useState<ComplimentaryReason>("Guest of owner");
  const [note, setNote] = useState("");
  const [approverId, setApproverId] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  const approvers = approversQuery.data ?? [];
  const ready =
    note.trim().length >= 1 &&
    approverId !== "" &&
    /^\d{4,8}$/.test(pin) &&
    !markComplimentary.isPending;

  const resetForm = () => {
    setReason("Guest of owner");
    setNote("");
    setApproverId("");
    setPin("");
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setError(null);
      setPin("");
    }
    onOpenChange(next);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    markComplimentary.mutate(
      {
        orderId,
        dto: {
          reason,
          note: note.trim(),
          approverId,
          pin,
          customerId,
          ...(offers.discountMode === "PERCENT"
            ? { discountPercent: Math.min(Number(offers.discountValue) || 0, 100) }
            : { discountFlat: Number(offers.discountValue) || 0 }),
          ...(Number(offers.discountValue) > 0 && offers.discountReason.trim()
            ? { discountReason: offers.discountReason.trim() }
            : {}),
          tipAmount: tipAmount || 0,
          loyaltyPointsToRedeem: Math.max(0, Math.floor(Number(offers.pointsToRedeem) || 0)),
          couponCode: offers.appliedCoupon || undefined,
        },
      },
      {
        onSuccess: (result) => {
          resetForm();
          onOpenChange(false);
          onConfirmed(result);
        },
        onError: (err) => {
          setPin("");
          setError(err instanceof ApiError ? err.message : "Could not mark bill as complimentary");
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Mark as complimentary</DialogTitle>
            <DialogDescription>
              Bill #{orderNumber} · {formatCurrency(totalDue)} will be set to {formatCurrency(0)}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2">
            <Label>Reason</Label>
            <div className="flex flex-wrap gap-1.5">
              {COMPLIMENTARY_REASONS.map((r) => {
                const selected = reason === r;
                return (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setReason(r)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-muted-foreground hover:bg-secondary hover:text-foreground",
                    )}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="comp-note">Note (required)</Label>
            <Input
              id="comp-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              required
              placeholder="Why is this bill complimentary?"
            />
          </div>

          <div className="flex flex-col gap-3 rounded-lg border border-border bg-secondary/40 p-3">
            {approversQuery.isLoading ? (
              <p className="text-xs text-muted-foreground">Loading owner and manager approvers…</p>
            ) : approvers.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No owner or manager at this branch has a PIN set yet. Set a PIN under Team first.
              </p>
            ) : (
              <>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="comp-approver">Who is giving it</Label>
                  <select
                    id="comp-approver"
                    value={approverId}
                    onChange={(e) => setApproverId(e.target.value)}
                    className="h-11 rounded-md border border-input bg-background px-3 text-sm"
                    required
                  >
                    <option value="">Choose owner or manager</option>
                    {approvers.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.roleName.replace(/_/g, " ").toLowerCase()})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="comp-pin">Their PIN</Label>
                  <Input
                    id="comp-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={8}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                    placeholder="••••"
                    required
                  />
                </div>
              </>
            )}
          </div>

          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" className="h-11" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="h-11" disabled={!ready || approvers.length === 0}>
              {markComplimentary.isPending ? "Confirming…" : "Confirm"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
