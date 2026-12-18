"use client";

import { Banknote, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useCustomerCredit,
  useReceiveCredit,
  useSetCreditLimit,
} from "@/hooks/use-customers";
import { ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

const RECEIPT_METHODS = [
  { key: "CASH", label: "Cash" },
  { key: "CARD", label: "Card" },
  { key: "UPI", label: "UPI" },
  { key: "BANK_TRANSFER", label: "Bank transfer" },
  { key: "OTHER", label: "Other" },
] as const;

type ReceiptMethod = (typeof RECEIPT_METHODS)[number]["key"];

const ENTRY_TYPE_LABEL: Record<string, string> = {
  CHARGE: "Credit given",
  RECEIPT: "Payment received",
  ADJUSTMENT: "Adjustment",
};

export function CustomerCreditCard({
  branchId,
  customerId,
}: {
  branchId: string | null;
  customerId: string;
}) {
  const [page, setPage] = useState(1);
  const { data: ledger, isLoading } = useCustomerCredit(branchId, customerId, page, 20);
  const receiveCredit = useReceiveCredit(branchId, customerId);
  const setCreditLimit = useSetCreditLimit(branchId, customerId);

  const [limitText, setLimitText] = useState("");
  const [editingLimit, setEditingLimit] = useState(false);

  const [receiveOpen, setReceiveOpen] = useState(false);
  const [amountText, setAmountText] = useState("");
  const [method, setMethod] = useState<ReceiptMethod>("CASH");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!editingLimit && ledger) {
      setLimitText(ledger.creditLimit === null ? "" : String(ledger.creditLimit));
    }
  }, [ledger, editingLimit]);

  const openReceiveDialog = () => {
    const bal = ledger?.creditBalance ?? 0;
    setAmountText(bal > 0 ? String(bal) : "");
    setMethod("CASH");
    setReference("");
    setNote("");
    setReceiveOpen(true);
  };

  const handleSaveLimit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = limitText.trim();
    const nextLimit = trimmed === "" ? null : Number(trimmed);
    if (nextLimit !== null && (!Number.isFinite(nextLimit) || nextLimit < 0)) {
      toast.error("Enter a valid non-negative credit limit or leave empty for no limit");
      return;
    }
    setCreditLimit.mutate(nextLimit, {
      onSuccess: () => {
        setEditingLimit(false);
        toast.success(
          nextLimit === null
            ? "Credit limit cleared (no limit)"
            : `Credit limit set to ${formatCurrency(nextLimit)}`,
        );
      },
      onError: (err) =>
        toast.error(err instanceof ApiError ? err.message : "Could not update credit limit"),
    });
  };

  const handleReceivePayment = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(amountText);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Enter a positive payment amount");
      return;
    }
    receiveCredit.mutate(
      {
        amount,
        method,
        reference: reference.trim() || undefined,
        note: note.trim() || undefined,
        receivedAt: new Date().toISOString(),
      },
      {
        onSuccess: () => {
          setReceiveOpen(false);
          toast.success(`Received ${formatCurrency(amount)} towards credit balance`);
        },
        onError: (err) =>
          toast.error(err instanceof ApiError ? err.message : "Could not record payment"),
      },
    );
  };

  if (isLoading && !ledger) {
    return <Skeleton className="h-48 rounded-2xl" />;
  }

  const balance = ledger?.creditBalance ?? 0;
  const limit = ledger?.creditLimit ?? null;
  const entries = ledger?.entries ?? [];

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Banknote className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-[18px] font-medium text-foreground">Credit (udhaar)</h2>
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-3">
            <span
              className={cn(
                "text-3xl font-bold tabular-nums",
                balance > 0 ? "text-destructive" : "text-foreground",
              )}
            >
              {formatCurrency(balance)}
            </span>
            <span className="text-xs text-muted-foreground">amount owed</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={balance <= 0}
            onClick={openReceiveDialog}
          >
            Receive payment
          </Button>
        </div>
      </div>

      {/* Editable Credit Limit */}
      <form
        onSubmit={handleSaveLimit}
        className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-secondary/20 px-4 py-3"
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="customer-credit-limit" className="text-xs text-muted-foreground">
            Credit limit (leave empty for no limit)
          </Label>
          <div className="flex items-center gap-2">
            <Input
              id="customer-credit-limit"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              placeholder="No limit"
              value={limitText}
              onFocus={() => setEditingLimit(true)}
              onChange={(e) => {
                setEditingLimit(true);
                setLimitText(e.target.value);
              }}
              className="h-9 w-44 tabular-nums"
            />
            {editingLimit ? (
              <>
                <Button type="submit" size="sm" disabled={setCreditLimit.isPending}>
                  {setCreditLimit.isPending ? "Saving…" : "Save limit"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setEditingLimit(false);
                    setLimitText(limit === null ? "" : String(limit));
                  }}
                >
                  Cancel
                </Button>
              </>
            ) : (
              <span className="text-xs text-muted-foreground">
                Current: <strong className="text-foreground">{limit === null ? "No limit" : formatCurrency(limit)}</strong>
              </span>
            )}
          </div>
        </div>
      </form>

      {/* Credit ledger table */}
      {entries.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="py-2 pe-3 text-start font-medium">Date</th>
                <th className="py-2 px-3 text-start font-medium">Type</th>
                <th className="py-2 px-3 text-start font-medium">Order</th>
                <th className="py-2 px-3 text-start font-medium">Method</th>
                <th className="py-2 px-3 text-end font-medium">Amount</th>
                <th className="py-2 ps-3 text-end font-medium">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td className="py-2.5 pe-3 text-xs text-muted-foreground whitespace-nowrap">
                    {new Date(entry.date).toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3">
                    <Badge
                      variant={
                        entry.type === "CHARGE"
                          ? "destructive"
                          : entry.type === "RECEIPT"
                            ? "secondary"
                            : "outline"
                      }
                      className="text-[11px] font-normal"
                    >
                      {ENTRY_TYPE_LABEL[entry.type] ?? entry.type}
                    </Badge>
                    {entry.note && (
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{entry.note}</p>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-xs">
                    {entry.orderNumber ? (
                      <Link
                        href={`/orders?search=${encodeURIComponent(entry.orderNumber)}`}
                        className="font-medium text-primary hover:underline"
                      >
                        #{entry.orderNumber}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-xs text-muted-foreground">
                    {entry.method ?? "—"}
                    {entry.reference ? ` (${entry.reference})` : ""}
                  </td>
                  <td
                    className={cn(
                      "py-2.5 px-3 text-end font-medium tabular-nums",
                      entry.type === "CHARGE" ? "text-destructive" : "text-success",
                    )}
                  >
                    {entry.type === "CHARGE" ? "+" : "−"}
                    {formatCurrency(entry.amount)}
                  </td>
                  <td className="py-2.5 ps-3 text-end font-semibold tabular-nums text-foreground">
                    {formatCurrency(entry.balanceAfter)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {ledger && ledger.totalPages > 1 && (
            <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
              <span>
                Page {ledger.page} of {ledger.totalPages} ({ledger.total} entries)
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={page >= ledger.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <p className="py-4 text-sm text-muted-foreground">No credit ledger entries yet.</p>
      )}

      <Dialog open={receiveOpen} onOpenChange={setReceiveOpen}>
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={handleReceivePayment} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Receive credit payment</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="credit-receive-amount">Amount received</Label>
              <Input
                id="credit-receive-amount"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                max={balance > 0 ? balance : undefined}
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                required
                autoFocus
              />
              <p className="text-[11px] text-muted-foreground">
                Outstanding balance: {formatCurrency(balance)}
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="credit-receive-method">Payment method</Label>
              <select
                id="credit-receive-method"
                value={method}
                onChange={(e) => setMethod(e.target.value as ReceiptMethod)}
                className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              >
                {RECEIPT_METHODS.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="credit-receive-ref">Reference (optional)</Label>
              <Input
                id="credit-receive-ref"
                placeholder="UTR / card / receipt #"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="credit-receive-note">Note (optional)</Label>
              <Input
                id="credit-receive-note"
                placeholder="Collected at counter"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReceiveOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={receiveCredit.isPending}>
                {receiveCredit.isPending ? (
                  <>
                    <Loader2 className="me-1.5 h-4 w-4 animate-spin" />
                    Saving…
                  </>
                ) : (
                  "Record receipt"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
