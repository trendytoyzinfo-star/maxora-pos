"use client";

import { Clock, ClipboardList, Plus, ReceiptText, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useOpenOrders, type OpenOrder } from "@/hooks/use-orders";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

type HoldFilter = "ALL" | "DINE_IN" | "TAKEAWAY" | "DELIVERY";

const FILTERS: { key: HoldFilter; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "DINE_IN", label: "Table" },
  { key: "TAKEAWAY", label: "Takeaway" },
  { key: "DELIVERY", label: "Delivery" },
];

function timeSince(iso?: string): string {
  if (!iso) return "";
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function paidAmountOf(order: OpenOrder): number {
  return (order.payments ?? []).reduce((sum, p) => sum + Number(p.amount), 0);
}

function statusOf(order: OpenOrder): { label: string; tone: "warning" | "info" | "muted" } {
  const paid = paidAmountOf(order);
  if (paid > 0) return { label: "Part paid", tone: "warning" };
  const inKitchen = !!order.sentToKitchenAt || (order.kots?.length ?? 0) > 0;
  if (inKitchen) return { label: "In kitchen", tone: "info" };
  return { label: "Held", tone: "muted" };
}

function typeLabelOf(order: OpenOrder): string {
  if (order.type === "DINE_IN") {
    if (order.table) {
      return order.table.name ?? `Table ${order.table.number}`;
    }
    return "Dine-in";
  }
  if (order.type === "DELIVERY") return "Delivery";
  if (order.type === "TAKEAWAY") return "Takeaway";
  return order.type.replace(/_/g, " ");
}

export function HoldOrdersButton({
  branchId,
  activeOrderId,
  onAddItems,
  onBillAndPay,
}: {
  branchId: string | null;
  activeOrderId: string | null;
  onAddItems: (order: OpenOrder) => void;
  onBillAndPay: (order: OpenOrder) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<HoldFilter>("ALL");
  const { data: orders } = useOpenOrders(branchId);

  // Every OPEN/BILLED, not-fully-paid order except the one being billed right now.
  const holdOrders = useMemo(() => {
    const list = (orders ?? []).filter((o) => {
      if (o.id === activeOrderId) return false;
      const total = Number(o.totalAmount);
      const paid = paidAmountOf(o);
      if (o.status === "PAID" || (total > 0 && paid >= total)) return false;
      return true;
    });
    return list;
  }, [orders, activeOrderId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return holdOrders.filter((o) => {
      if (filter === "DINE_IN" && o.type !== "DINE_IN") return false;
      if (filter === "TAKEAWAY" && o.type !== "TAKEAWAY") return false;
      if (filter === "DELIVERY" && o.type !== "DELIVERY") return false;
      if (!q) return true;
      const haystack = [
        o.orderNumber,
        typeLabelOf(o),
        o.customer?.name ?? "",
        o.customer?.phone ?? "",
        o.guestName ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [holdOrders, filter, search]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
      >
        <ClipboardList className="h-3.5 w-3.5" aria-hidden />
        <span>Hold orders</span>
        <span
          className={cn(
            "inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
            holdOrders.length > 0 ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground",
          )}
        >
          {holdOrders.length}
        </span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50"
          role="dialog"
          aria-modal="true"
          aria-label="Hold orders"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="flex h-full w-full max-w-md flex-col border-s border-border bg-card shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-3.5">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  Hold orders ({holdOrders.length})
                </h2>
                <p className="text-xs text-muted-foreground">
                  Open bills, tables, kitchen rounds and part-paid orders
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close hold orders"
                onClick={() => setOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex flex-col gap-3 border-b border-border p-4">
              <div className="relative">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search bill #, table, customer…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="ps-9"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {FILTERS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setFilter(f.key)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                      filter === f.key
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-muted-foreground hover:bg-secondary",
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {filtered.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-1.5 py-12 text-center">
                  <ClipboardList className="h-8 w-8 text-muted-foreground/40" />
                  <p className="text-sm font-medium text-foreground">No hold orders</p>
                  <p className="text-xs text-muted-foreground">
                    {search || filter !== "ALL"
                      ? "Try clearing your search or filter."
                      : "Bills sent to kitchen, held or part-paid appear here."}
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {filtered.map((order) => {
                    const total = Number(order.totalAmount);
                    const paid = paidAmountOf(order);
                    const balance = Math.max(total - paid, 0);
                    const itemCount = (order.items ?? []).reduce((s, i) => s + i.quantity, 0);
                    const status = statusOf(order);
                    const customerLabel = order.customer?.name ?? order.guestName ?? null;
                    const hasPayments = paid > 0;

                    return (
                      <div
                        key={order.id}
                        className="flex flex-col gap-3 rounded-xl border border-border bg-background/60 p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-foreground">
                                Bill #{order.orderNumber}
                              </span>
                              <Badge variant="secondary" className="text-[11px]">
                                {typeLabelOf(order)}
                              </Badge>
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-[11px] font-medium",
                                  status.tone === "warning" && "bg-warning/15 text-warning",
                                  status.tone === "info" && "bg-primary/15 text-primary",
                                  status.tone === "muted" && "bg-secondary text-muted-foreground",
                                )}
                              >
                                {status.label}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              {customerLabel && <span className="text-foreground">{customerLabel}</span>}
                              <span>{itemCount} {itemCount === 1 ? "item" : "items"}</span>
                              {order.createdAt && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="h-3 w-3" />
                                  {timeSince(order.createdAt)}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="text-end tabular-nums">
                            <div className="text-sm font-semibold text-foreground">
                              {formatCurrency(total)}
                            </div>
                            {paid > 0 && (
                              <div className="text-[11px] text-muted-foreground">
                                Paid {formatCurrency(paid)} · Due{" "}
                                <span className="font-medium text-foreground">
                                  {formatCurrency(balance)}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-9"
                            disabled={hasPayments}
                            title={
                              hasPayments
                                ? "Cannot add items once a payment is recorded"
                                : "Add more items to this order"
                            }
                            onClick={() => {
                              setOpen(false);
                              onAddItems(order);
                            }}
                          >
                            <Plus className="me-1 h-3.5 w-3.5" />
                            Add items
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            className="h-9"
                            onClick={() => {
                              setOpen(false);
                              onBillAndPay(order);
                            }}
                          >
                            <ReceiptText className="me-1 h-3.5 w-3.5" />
                            Bill and pay
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
