"use client";

import { kitchenProgress, type PaymentMethodDto } from "@maxora/types";
import { CheckCircle2, ChefHat, Pencil, Printer } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { StatusNote, useNoteToast } from "@/components/ui/status-note";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QueryError } from "@/components/ui/query-error";
import { OnlinePayment } from "@/components/pos/online-payment";
import { PaymentMethodButtons } from "@/components/pos/payment-method-buttons";
import { CustomerPicker } from "@/components/pos/customer-picker";
import { DiscountDialog, type DiscountOfferState } from "@/components/pos/discount-dialog";
import type { Customer } from "@/hooks/use-customers";
import { CancelOrderDialog, useCanCancelOrders } from "@/components/orders/cancel-order-dialog";
import { EditBillDialog } from "@/components/orders/edit-bill-dialog";
import { hasPermission, useCurrentUser } from "@/hooks/use-auth";
import {
  useBillPreview,
  useCheckoutOrder,
  useOrder,
  type BillPreview,
  type CheckoutResult,
  type CreatedOrder,
} from "@/hooks/use-orders";
import { usePrintOrderUsb } from "@/hooks/use-print";
import { useDisplaySettings } from "@/hooks/use-settings";
import { ApiError } from "@/lib/api";
import { discountSummary, parseMoney, planPayment } from "@/lib/bill";
import { formatCurrency } from "@/lib/format";
import { publishDisplay } from "@/lib/customer-display";
import { playPaymentReceived } from "@/lib/celebrate";
import { buildUpiUri } from "@/lib/upi";
import { QRCodeSVG } from "qrcode.react";
import { openReceiptPrint } from "@/lib/print";
import { round2 } from "@/lib/pricing-preview";

const METHODS: PaymentMethodDto[] = ["CASH", "CARD", "UPI", "OTHER"];

const KITCHEN_LABEL: Record<string, string> = {
  NEW: "Waiting for the kitchen",
  ACCEPTED: "Kitchen accepted",
  PREPARING: "Being prepared",
  READY: "Ready to serve",
  SERVED: "Served",
};

/** Re-evaluates a value after the user has stopped changing it for `ms`. */
function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

export function CheckoutPanel({
  order: orderSnapshot,
  branchId,
  orderType,
  kotPrintStatus = null,
  offers,
  onOffersChange,
  initialCustomer = null,
  onAddMore,
  onDone,
}: {
  order: CreatedOrder;
  branchId: string | null;
  orderType: string;
  kotPrintStatus?: "printed" | "failed" | null;
  offers: DiscountOfferState;
  onOffersChange: (update: (current: DiscountOfferState) => DiscountOfferState) => void;
  initialCustomer?: Customer | null;
  onAddMore: () => void;
  onDone: () => void;
}) {
  // The order passed in is a snapshot from when it was sent; the live copy
  // carries edits (removed lines, new totals), payments already taken, the
  // kitchen's progress, and a cancel/pay by someone else.
  const { data: live } = useOrder(branchId, orderSnapshot.id);
  const order: CreatedOrder = live
    ? {
        ...orderSnapshot,
        subtotal: live.subtotal,
        taxAmount: live.taxAmount,
        totalAmount: live.totalAmount,
        status: live.status,
      }
    : orderSnapshot;
  const [method, setMethod] = useState<PaymentMethodDto>("CASH");
  const [amountText, setAmountText] = useState("");
  const [tipAmount, setTipAmount] = useState("0");
  const [splitCount, setSplitCount] = useState("1");
  const [customer, setCustomer] = useState<Customer | null>(initialCustomer);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const checkout = useCheckoutOrder(branchId);
  const { note, clear: clearNote, toast } = useNoteToast();
  const canCancelRole = useCanCancelOrders();
  const { data: me } = useCurrentUser();
  const canEditRole = hasPermission(me?.user, "orders.edit");
  const canDiscount = hasPermission(me?.user, "discounts.apply");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const printUsb = usePrintOrderUsb(branchId);
  const [completed, setCompleted] = useState<CheckoutResult | null>(null);
  const [billPrinted, setBillPrinted] = useState(false);
  const { data: settings } = useDisplaySettings(branchId);

  // What the guest has typed in, as numbers. Once a payment has been taken the
  // server locks the figures, so these stop mattering (and are not sent).
  const adjustments = useMemo(
    () => ({
      ...(offers.discountMode === "PERCENT"
        ? { discountPercent: Math.min(Number(offers.discountValue) || 0, 100) }
        : { discountFlat: Number(offers.discountValue) || 0 }),
      tipAmount: Number(tipAmount) || 0,
      loyaltyPointsToRedeem: Math.max(0, Math.floor(Number(offers.pointsToRedeem) || 0)),
      couponCode: offers.appliedCoupon || undefined,
    }),
    [offers.discountMode, offers.discountValue, offers.pointsToRedeem, offers.appliedCoupon, tipAmount],
  );
  const settled = useDebounced(adjustments);
  // Once any payment is on the bill the server fixes its figures and refuses
  // further adjustments, so none are sent from then on.
  const hasPayments = (live?.payments.length ?? 0) > 0;

  // The server prices the bill: this is the single source for the figures on
  // screen, on the printed bill, and at checkout.
  const billQuery = useBillPreview(
    branchId,
    order.id,
    hasPayments ? {} : settled,
    order.status === "OPEN",
  );
  const bill: BillPreview | undefined = billQuery.data;
  const locked = (bill?.locked ?? false) || hasPayments;
  const repricing = adjustments !== settled;

  const balance = bill?.balanceDue ?? 0;
  const giftCardApplied = offers.giftCardBalance !== null ? round2(Math.min(offers.giftCardBalance, balance)) : 0;
  const remainingDue = round2(balance - giftCardApplied);
  const entered = parseMoney(amountText);
  const plan = planPayment({ remaining: remainingDue, entered, method });
  const split = Math.max(1, Math.floor(Number(splitCount) || 1));

  // What the QR asks the guest to pay: the amount being recorded now.
  const upiAmount = plan.valid ? plan.applied : remainingDue;
  const upiVpa = settings?.restaurant.upiVpa;
  const upiName = settings?.restaurant.upiPayeeName || settings?.restaurant.name;
  const upiUri =
    method !== "UPI" || !upiVpa || !(upiAmount > 0)
      ? null
      : buildUpiUri({
          vpa: upiVpa,
          name: upiName,
          amount: upiAmount,
          note: `Order ${order.id.slice(-6).toUpperCase()}`,
          ref: order.id,
        });

  // Mirror the QR to the customer-facing screen while UPI is selected, and
  // clear it again if the cashier switches method.
  useEffect(() => {
    if (completed) return;
    if (upiUri) {
      publishDisplay({ kind: "upi", total: upiAmount, uri: upiUri, payee: upiName || "" });
    }
  }, [upiUri, upiAmount, upiName, completed]);

  // One id per distinct attempt: a retry after a dropped connection (same
  // payload) reuses it, so the server records the payment once.
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const billPrintStarted = useRef(false);
  const requestIdFor = (payload: unknown) => {
    const key = JSON.stringify(payload);
    if (attempt.current?.key !== key) {
      attempt.current = { key, id: crypto.randomUUID() };
    }
    return attempt.current.id;
  };

  const handleCheckout = () => {
    if (!bill || repricing) return;
    const payments =
      plan.applied > 0
        ? [
            {
              method,
              amount: plan.applied,
              ...(plan.tendered ? { tendered: plan.tendered } : {}),
            },
          ]
        : [];
    const dto = {
      customerId: customer?.id,
      ...(locked ? {} : settled),
      ...(!locked && Number(offers.discountValue) > 0 && offers.discountReason.trim()
        ? { discountReason: offers.discountReason.trim() }
        : {}),
      giftCardCode: offers.giftCardBalance !== null ? offers.giftCardCode : undefined,
      payments,
      allowPartial: plan.partial || undefined,
    };
    checkout.mutate(
      { orderId: order.id, dto: { ...dto, requestId: requestIdFor(dto) } },
      {
        onSuccess: (result) => {
          attempt.current = null;
          setAmountText("");
          if (result.settlement.fullyPaid) {
            setCompleted(result);
            void printCompletedBill(result);
            publishDisplay({ kind: "paid", total: Number(result.totalAmount), method });
            playPaymentReceived(formatCurrency(result.totalAmount));
            toast.success("Payment recorded");
          } else {
            toast.success(
              `Part payment of ${formatCurrency(result.settlement.amountPaid)} recorded — ${formatCurrency(result.settlement.balanceDue)} still due`,
            );
          }
        },
        onError: (err) =>
          toast.error(err instanceof ApiError ? err.message : "Checkout failed"),
      },
    );
  };

  const printReceipt = (orderId: string) =>
    branchId ? openReceiptPrint(orderId, branchId) : Promise.resolve(false);
  const printBill = async (paidOrder: CheckoutResult) => printReceipt(paidOrder.id);
  const printBillThermal = async (paidOrder: CheckoutResult) => {
    try {
      await printUsb.mutateAsync({
        orderId: paidOrder.id,
        drawer: paidOrder.payments?.some((payment) => payment.method === "CASH"),
      });
      return true;
    } catch {
      return false;
    }
  };
  const printCompletedBill = async (paidOrder: CheckoutResult) => {
    if (!paidOrder.settlement.fullyPaid || billPrintStarted.current) return;
    billPrintStarted.current = true;
    const printed = (await printBillThermal(paidOrder)) || (await printBill(paidOrder));
    setBillPrinted(printed);
    if (!printed) {
      toast.error("Payment recorded, but the bill could not be printed. Reprint from Orders.");
    }
  };

  if (completed) {
    const paymentMethods = completed.payments?.map((payment) => payment.method).join(", ") || method;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <StatusNote note={note} onClear={clearNote} className="w-full text-left" />
        <CheckCircle2 className="h-10 w-10 text-success" />
        <p className="text-lg font-semibold text-foreground">Payment recorded</p>
        <p className="text-sm text-muted-foreground">
          Order #{order.orderNumber} · {formatCurrency(completed.totalAmount)} · {paymentMethods}
        </p>
        {billPrinted && (
          <span className="rounded-full bg-success/10 px-3 py-1 text-xs font-medium text-success">
            Bill sent to the printer
          </span>
        )}
        <Button className="mt-4 h-11" onClick={onDone}>New order</Button>
        <p className="text-xs text-muted-foreground">Need another copy? Reprint from Orders.</p>
      </div>
    );
  }

  // Someone else (another terminal) already closed this bill.
  if (order.status === "CANCELLED" || (order.status === "PAID" && !completed)) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <StatusNote note={note} onClear={clearNote} className="w-full text-left" />
        <p className="text-sm font-medium text-foreground">
          Order #{order.orderNumber} was {order.status === "CANCELLED" ? "cancelled" : "already paid"}
        </p>
        <p className="text-xs text-muted-foreground">
          {order.status === "CANCELLED"
            ? "The kitchen tickets were withdrawn and the table is free again. The order stays in History."
            : "Nothing more to do here."}
        </p>
        <Button className="h-11" onClick={onDone}>Done</Button>
      </div>
    );
  }

  const kitchen = live ? kitchenProgress(live.kots.map((k) => k.status)) : null;
  const paidSoFar = live?.payments ?? [];
  const partialLabel = `Record partial payment · ${formatCurrency(plan.applied)}`;

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto">
      <StatusNote note={note} onClear={clearNote} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap justify-end gap-2">
          {canEditRole && !locked && (
            <Button type="button" variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4" />
              Edit bill
            </Button>
          )}
          {canCancelRole && !locked && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => setCancelOpen(true)}
            >
              Cancel order
            </Button>
          )}
        </div>
        <CancelOrderDialog
          branchId={branchId}
          orderId={order.id}
          orderNumber={order.orderNumber}
          open={cancelOpen}
          onOpenChange={setCancelOpen}
        />
        <EditBillDialog branchId={branchId} orderId={order.id} open={editOpen} onOpenChange={setEditOpen} />
      </div>

      {!paymentOpen ? (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
          <div className={`rounded-lg px-3 py-2 text-sm font-medium ${kotPrintStatus === "failed" ? "bg-warning/10 text-warning" : "bg-success/10 text-success"}`}>
            {kotPrintStatus === "printed"
              ? "Sent to kitchen. KOT printed."
              : kotPrintStatus === "failed"
                ? "Sent to kitchen, but the KOT could not be printed."
                : "Order is already with the kitchen."}
          </div>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-lg font-semibold text-foreground">Order #{order.orderNumber}</p>
              <p className="text-sm text-muted-foreground">
                {orderType === "DINE_IN" ? "Dine-in" : orderType === "DELIVERY" ? "Delivery" : "Takeaway"}
              </p>
            </div>
            {kitchen && (
              <span className="shrink-0 rounded-full bg-secondary px-3 py-1 text-xs font-medium text-foreground">
                {KITCHEN_LABEL[kitchen]}
              </span>
            )}
          </div>

          <div className="rounded-xl border border-border p-4">
            <ul className="flex flex-col gap-3">
              {(live?.items ?? []).map((item) => (
                <li key={item.id} className="flex justify-between gap-3 text-sm">
                  <span className="min-w-0 text-foreground">
                    <span className="font-medium">{item.quantity} × </span>
                    {item.nameSnapshot}
                  </span>
                  <span className="shrink-0 tabular-nums text-foreground">
                    {formatCurrency(Number(item.lineTotal))}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex justify-between border-t border-border pt-3 font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{formatCurrency(order.totalAmount)}</span>
            </div>
          </div>

          <Button className="h-12 w-full text-base" onClick={() => setPaymentOpen(true)}>
            Take payment
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={onAddMore}>Add more items</Button>
            <Button type="button" variant="outline" className="h-11" onClick={onDone}>New order</Button>
          </div>
          <p className="text-center text-xs text-muted-foreground">
            Pay now or later, from here or from the Tables page.
          </p>
        </div>
      ) : (
      <>
      <Button type="button" variant="ghost" size="sm" onClick={() => setPaymentOpen(false)}>
          ← Order summary
      </Button>
      {paidSoFar.length > 0 && (
        <div className="rounded-xl border border-border px-3 py-2">
          <p className="text-xs font-medium text-muted-foreground">Payments so far</p>
          <ul className="mt-1 flex flex-col gap-0.5 text-sm">
            {paidSoFar.map((p) => (
              <li key={p.id} className="flex justify-between tabular-nums">
                <span>{p.method}</span>
                <span>{formatCurrency(p.amount)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted-foreground">
            Discount, tip and points are locked until this bill is settled.
          </p>
        </div>
      )}

      <CustomerPicker branchId={branchId} customer={customer} onSelect={setCustomer} />

      <div className="flex flex-col gap-2">
          <Label htmlFor="tip">Tip</Label>
          <Input
            id="tip"
            type="number"
            min="0"
            className="h-11"
            value={tipAmount}
            disabled={locked}
            onChange={(e) => setTipAmount(e.target.value)}
          />
      </div>

      {billQuery.isError && !bill ? (
        <QueryError
          error={billQuery.error}
          what="the bill"
          onRetry={() => void billQuery.refetch()}
          retrying={billQuery.isFetching}
        />
      ) : (
        <>
          {remainingDue > 0 && (
            <div className="flex flex-col gap-2">
              <DiscountDialog
                paymentPanel
                offers={offers}
                onOffersChange={onOffersChange}
                branchId={branchId}
                orderId={order.id}
                customer={customer}
                billTotalNow={bill?.subtotal ?? Number(order.subtotal)}
                discountAmount={bill?.discountAmount}
                loyaltyDiscountAmount={bill?.loyaltyDiscountAmount ?? 0}
                canDiscount={canDiscount}
                locked={locked}
                requireDiscountReason={settings?.restaurant.requireDiscountReason ?? false}
              />
              <Label>Payment method</Label>
              <PaymentMethodButtons methods={METHODS} value={method} onChange={setMethod} />
            </div>
          )}

          {remainingDue > 0 && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="amount">{method === "CASH" ? "Cash received" : "Amount to pay now"}</Label>
              <Input
                id="amount"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                className="h-12 text-lg tabular-nums"
                value={amountText}
                placeholder={String(remainingDue)}
                onChange={(e) => setAmountText(e.target.value)}
              />
              {plan.valid && plan.change > 0 && (
                <p className="rounded-lg bg-success/10 px-3 py-2 text-base font-semibold tabular-nums text-success" role="status">
                  Change due {formatCurrency(plan.change)}
                </p>
              )}
              {plan.valid && plan.partial && (
                <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning" role="status">
                  Part payment — {formatCurrency(plan.balanceAfter)} will stay due and the table stays open.
                </p>
              )}
              {plan.clamped && (
                <p className="text-xs text-muted-foreground" role="status">
                  {method} can only pay the balance ({formatCurrency(remainingDue)}); only that will be charged.
                </p>
              )}
            </div>
          )}

          {method === "UPI" && remainingDue > 0 && (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-white p-4">
              {upiUri ? (
                <>
                  <QRCodeSVG value={upiUri} size={176} level="M" marginSize={1} />
                  <p className="text-xs font-medium text-[#17251d]">
                    Scan with any UPI app · {formatCurrency(upiAmount)} pre-filled
                  </p>
                  <p className="text-[11px] text-neutral-500">Also shown on the customer display</p>
                </>
              ) : (
                <p className="text-center text-xs text-neutral-600">
                  No UPI id set yet. <Link href="/settings" className="font-medium underline">Add your UPI id in Settings → Restaurant</Link> to show a payment QR here.
                </p>
              )}
            </div>
          )}

          {remainingDue > 0 && <OnlinePayment orderId={order.id} branchId={branchId} />}

          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
            <Label htmlFor="split" className="text-xs text-muted-foreground">
              Split between
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id="split"
                type="number"
                min="1"
                value={splitCount}
                onChange={(e) => setSplitCount(e.target.value)}
                className="h-8 w-16 text-center"
              />
              <span className="text-xs text-muted-foreground">guests</span>
            </div>
          </div>
          {split > 1 && bill && (
            <p className="-mt-2 text-center text-xs text-muted-foreground">
              {formatCurrency(round2(balance / split))} each — enter each guest&apos;s share as a part
              payment, or collect separately and complete payment once for the whole table.
            </p>
          )}
        </>
      )}

      <div className="mt-auto flex flex-col gap-3 border-t border-border pt-4">
        <BillSummary bill={bill} giftCardApplied={giftCardApplied} pending={repricing || billQuery.isFetching} />
      </div>

      {/* Pinned to the bottom of the scrolling panel on phones, so billing is always one tap away. */}
      <div className="sticky bottom-0 z-10 -mx-1 bg-card px-1 pb-1 pt-2 max-lg:border-t max-lg:border-border max-lg:shadow-[0_-8px_12px_-10px_rgba(0,0,0,0.25)]">
        <Button
          className="h-12 w-full text-base"
          disabled={checkout.isPending || !bill || repricing || !plan.valid}
          onClick={handleCheckout}
        >
          {checkout.isPending
            ? "Processing…"
            : plan.partial
              ? partialLabel
              : plan.change > 0
                ? `Complete payment · change ${formatCurrency(plan.change)}`
                : bill
                  ? `Complete payment · ${formatCurrency(bill.totalDue)}`
                  : "Complete payment"}
        </Button>
        <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <Printer className="h-3.5 w-3.5" aria-hidden />
          The bill prints automatically when payment is complete
        </p>
      </div>
      </>)}
    </div>
  );
}

// The settlement summary: every figure on the printed bill, in the same order.
function BillSummary({
  bill,
  giftCardApplied,
  pending,
}: {
  bill: BillPreview | undefined;
  giftCardApplied: number;
  pending: boolean;
}) {
  if (!bill) {
    return <p className="text-sm text-muted-foreground">Pricing the bill…</p>;
  }
  const source = bill.couponCode
    ? `coupon ${bill.couponCode}`
    : bill.promotionName
      ? bill.promotionName
      : bill.discountType === "FIXED"
        ? "flat discount"
        : null;
  return (
    <div className={pending ? "opacity-70" : undefined} aria-busy={pending}>
      <dl className="flex flex-col gap-1 text-sm">
        <Row label="Subtotal" value={formatCurrency(bill.subtotal)} />
        {bill.discountAmount > 0 && (
          <Row
            label={`Discount${source ? ` (${source})` : ""}`}
            value={`− ${discountSummary(bill.discountPercent, bill.discountAmount, formatCurrency)}`}
            accent
          />
        )}
        <Row label="Tax (included)" value={formatCurrency(bill.taxAmount)} muted />
        {bill.loyaltyDiscountAmount > 0 && (
          <Row
            label={`Loyalty (${bill.loyaltyPointsRedeemed} pts)`}
            value={`− ${formatCurrency(bill.loyaltyDiscountAmount)}`}
            accent
          />
        )}
        {bill.tipAmount > 0 && <Row label="Tip" value={formatCurrency(bill.tipAmount)} />}
        {bill.deliveryFee > 0 && <Row label="Delivery fee" value={formatCurrency(bill.deliveryFee)} />}
      </dl>
      <div className="mt-2 flex items-center justify-between border-t border-border pt-2">
        <span className="text-sm font-medium text-foreground">Total due</span>
        <span className="text-lg font-semibold tabular-nums text-foreground">{formatCurrency(bill.totalDue)}</span>
      </div>
      {bill.amountPaid > 0 && (
        <dl className="mt-1 flex flex-col gap-1 text-sm">
          <Row label="Paid so far" value={formatCurrency(bill.amountPaid)} />
        </dl>
      )}
      {giftCardApplied > 0 && <Row label="Gift card" value={`− ${formatCurrency(giftCardApplied)}`} accent />}
      <div className="mt-1 flex items-center justify-between">
        <span className="text-sm text-muted-foreground">Balance due</span>
        <span className="text-base font-semibold tabular-nums text-foreground">
          {formatCurrency(Math.max(round2(bill.balanceDue - giftCardApplied), 0))}
        </span>
      </div>
    </div>
  );
}

function Row({ label, value, accent, muted }: { label: string; value: string; accent?: boolean; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className={muted ? "text-xs text-muted-foreground" : "text-muted-foreground"}>{label}</dt>
      <dd className={`tabular-nums ${accent ? "text-success" : muted ? "text-xs text-muted-foreground" : "text-foreground"}`}>
        {value}
      </dd>
    </div>
  );
}
