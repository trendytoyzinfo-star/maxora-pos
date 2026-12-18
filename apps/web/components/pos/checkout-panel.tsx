"use client";

import { kitchenProgress, type PaymentMethodDto } from "@maxora/types";
import {
  ArrowLeft,
  Banknote,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  MoreHorizontal,
  Pencil,
  Printer,
  QrCode,
  Send,
  Split,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { CancelOrderDialog, useCanCancelOrders } from "@/components/orders/cancel-order-dialog";
import { EditBillDialog } from "@/components/orders/edit-bill-dialog";
import { ComplimentaryDialog } from "@/components/pos/complimentary-dialog";
import { CustomerPicker } from "@/components/pos/customer-picker";
import { DiscountDialog, type DiscountOfferState } from "@/components/pos/discount-dialog";
import { OnlinePayment } from "@/components/pos/online-payment";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QueryError } from "@/components/ui/query-error";
import { StatusNote, useNoteToast } from "@/components/ui/status-note";
import { hasPermission, useCurrentUser } from "@/hooks/use-auth";
import type { Customer } from "@/hooks/use-customers";
import {
  useBillPreview,
  useCheckoutOrder,
  useOrder,
  useSendToKitchen,
  type BillPreview,
  type CheckoutResult,
  type CreatedOrder,
} from "@/hooks/use-orders";
import { usePrintKot, usePrintOrderUsb } from "@/hooks/use-print";
import { useDisplaySettings } from "@/hooks/use-settings";
import { ApiError } from "@/lib/api";
import { discountSummary, parseMoney, planPayment } from "@/lib/bill";
import { playPaymentReceived } from "@/lib/celebrate";
import { publishDisplay } from "@/lib/customer-display";
import { formatCurrency } from "@/lib/format";
import { openKotPrint, openReceiptPrint, type BillQuery } from "@/lib/print";
import { round2 } from "@/lib/pricing-preview";
import { buildUpiUri } from "@/lib/upi";
import { cn } from "@/lib/utils";

const KITCHEN_LABEL: Record<string, string> = {
  NEW: "In kitchen · New",
  ACCEPTED: "In kitchen · Accepted",
  PREPARING: "In kitchen · Preparing",
  READY: "Ready to serve",
  SERVED: "Served",
};

const QUICK_CASH_AMOUNTS = [200, 500, 1000, 2000] as const;

type PrimaryMethod = "CASH" | "CARD" | "UPI";
const PRIMARY_METHODS: { key: PrimaryMethod; label: string; Icon: typeof Banknote }[] = [
  { key: "CASH", label: "Cash", Icon: Banknote },
  { key: "CARD", label: "Card", Icon: CreditCard },
  { key: "UPI", label: "UPI", Icon: QrCode },
];

const PART_METHODS: { key: PaymentMethodDto; label: string }[] = [
  { key: "CASH", label: "Cash" },
  { key: "CARD", label: "Card" },
  { key: "UPI", label: "UPI" },
  { key: "OTHER", label: "Other" },
];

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
  onNotify,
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
  onNotify?: (kind: "success" | "info" | "error", message: string) => void;
}) {
  void kotPrintStatus;
  const { data: live } = useOrder(branchId, orderSnapshot.id);
  const order: CreatedOrder = live
    ? {
        ...orderSnapshot,
        subtotal: live.subtotal,
        taxAmount: live.taxAmount,
        totalAmount: live.totalAmount,
        status: live.status,
        isComplimentary: live.isComplimentary,
        complimentaryReason: live.complimentaryReason,
        complimentaryValue: live.complimentaryValue,
        sentToKitchenAt: live.sentToKitchenAt,
      }
    : orderSnapshot;

  const [method, setMethod] = useState<PaymentMethodDto>("CASH");
  const [cashReceivedText, setCashReceivedText] = useState("");
  const [cashEdited, setCashEdited] = useState(false);
  const [partAmountText, setPartAmountText] = useState("");
  const [partPaymentMode, setPartPaymentMode] = useState(false);
  const [reference, setReference] = useState("");
  const [tipAmount, setTipAmount] = useState(() =>
    Number(orderSnapshot.tipAmount) > 0 ? String(Number(orderSnapshot.tipAmount)) : "0",
  );
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitCount, setSplitCount] = useState("1");
  const [customer, setCustomer] = useState<Customer | null>(initialCustomer);
  const [alreadyPaid, setAlreadyPaid] = useState(false);
  const [complimentaryOpen, setComplimentaryOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  const checkout = useCheckoutOrder(branchId);
  const sendToKitchen = useSendToKitchen(branchId);
  const printUsb = usePrintOrderUsb(branchId);
  const printKot = usePrintKot(branchId);

  const { note, clear: clearNote, toast } = useNoteToast();
  const canCancelRole = useCanCancelOrders();
  const { data: me } = useCurrentUser();
  const canEditRole = hasPermission(me?.user, "orders.edit");
  const canDiscount = hasPermission(me?.user, "discounts.apply");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [completed, setCompleted] = useState<CheckoutResult | null>(null);
  const [billPrinted, setBillPrinted] = useState(false);
  const { data: settings } = useDisplaySettings(branchId);

  // Close the "More" payment menu on outside click.
  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [moreOpen]);

  const adjustments = useMemo<{
    discountPercent?: number;
    discountFlat?: number;
    tipAmount: number;
    loyaltyPointsToRedeem: number;
    couponCode: string | undefined;
  }>(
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
  const hasPayments = (live?.payments.length ?? 0) > 0;

  const billQuery = useBillPreview(branchId, order.id, hasPayments ? {} : settled, order.status === "OPEN");
  const bill: BillPreview | undefined = billQuery.data;
  const locked = (bill?.locked ?? false) || hasPayments;
  const repricing = adjustments !== settled;

  const balance = bill?.balanceDue ?? Number(order.totalAmount);
  const giftCardApplied =
    offers.giftCardBalance !== null ? round2(Math.min(offers.giftCardBalance, balance)) : 0;
  const remainingDue = round2(Math.max(balance - giftCardApplied, 0));

  // Keep "Cash received" prefilled with total due while the cashier hasn't typed another amount.
  useEffect(() => {
    if (!cashEdited && !partPaymentMode && method === "CASH" && !alreadyPaid) {
      setCashReceivedText(remainingDue > 0 ? String(remainingDue) : "0");
    }
  }, [remainingDue, cashEdited, partPaymentMode, method, alreadyPaid]);

  const effectiveAmountText = alreadyPaid
    ? ""
    : partPaymentMode
      ? partAmountText
      : method === "CASH"
        ? cashReceivedText
        : "";
  const entered = parseMoney(effectiveAmountText);
  const plan = alreadyPaid
    ? {
        valid: remainingDue > 0 || giftCardApplied > 0,
        applied: remainingDue,
        tendered: undefined,
        change: 0,
        balanceAfter: 0,
        partial: false,
        clamped: false,
      }
    : planPayment({ remaining: remainingDue, entered, method });

  // Standard Cash mode must cover the full remaining due unless Part payment mode is chosen.
  const cashShortInFullMode =
    !alreadyPaid && !partPaymentMode && method === "CASH" && plan.valid && plan.partial;
  const partAmountMissing = partPaymentMode && (!partAmountText.trim() || !plan.valid);
  const canCompletePayment =
    !checkout.isPending &&
    !!bill &&
    !repricing &&
    plan.valid &&
    !cashShortInFullMode &&
    !partAmountMissing;

  const split = Math.max(1, Math.floor(Number(splitCount) || 1));

  // UPI QR mirrors to the customer screen when UPI is selected and unpaid.
  const upiAmount = plan.valid ? plan.applied : remainingDue;
  const upiVpa = settings?.restaurant.upiVpa;
  const upiName = settings?.restaurant.upiPayeeName || settings?.restaurant.name;
  const upiUri =
    method !== "UPI" || alreadyPaid || !upiVpa || !(upiAmount > 0)
      ? null
      : buildUpiUri({
          vpa: upiVpa,
          name: upiName,
          amount: upiAmount,
          note: `Order ${order.id.slice(-6).toUpperCase()}`,
          ref: order.id,
        });

  useEffect(() => {
    if (completed) return;
    if (upiUri) {
      publishDisplay({ kind: "upi", total: upiAmount, uri: upiUri, payee: upiName || "" });
    }
  }, [upiUri, upiAmount, upiName, completed]);

  const attempt = useRef<{ key: string; id: string } | null>(null);
  const billPrintStarted = useRef(false);
  const requestIdFor = (payload: unknown) => {
    const key = JSON.stringify(payload);
    if (attempt.current?.key !== key) {
      attempt.current = { key, id: crypto.randomUUID() };
    }
    return attempt.current.id;
  };

  const billQueryAdj: BillQuery = hasPayments
    ? {}
    : {
        ...(settled.discountPercent ? { discountPercent: settled.discountPercent } : {}),
        ...(settled.discountFlat ? { discountFlat: settled.discountFlat } : {}),
        ...(settled.tipAmount ? { tipAmount: settled.tipAmount } : {}),
        ...(settled.loyaltyPointsToRedeem
          ? { loyaltyPointsToRedeem: settled.loyaltyPointsToRedeem }
          : {}),
        ...(settled.couponCode ? { couponCode: settled.couponCode } : {}),
      };

  const printReceipt = (orderId: string, adj: BillQuery = {}) =>
    branchId ? openReceiptPrint(orderId, branchId, adj) : Promise.resolve(false);

  const printBillThermal = async (orderId: string, drawer: boolean, adj: BillQuery = {}) => {
    try {
      await printUsb.mutateAsync({ orderId, drawer, adjustments: adj });
      return true;
    } catch {
      return false;
    }
  };

  const printCompletedBill = async (paidOrder: CheckoutResult) => {
    if (!paidOrder.settlement.fullyPaid || billPrintStarted.current) return;
    billPrintStarted.current = true;
    const hasCash = paidOrder.payments?.some((p) => p.method === "CASH") ?? false;
    const printed =
      (await printBillThermal(paidOrder.id, hasCash)) || (await printReceipt(paidOrder.id));
    setBillPrinted(printed);
    if (!printed) {
      toast.error("Payment recorded, but the bill could not be printed. Reprint from Orders.");
    }
  };

  const handlePrintUnpaidBill = async () => {
    if (!branchId) return;
    const printed =
      (await printBillThermal(order.id, false, billQueryAdj)) ||
      (await printReceipt(order.id, billQueryAdj));
    if (printed) toast.success(`Bill #${order.orderNumber} sent to printer`);
    else toast.error("Could not print bill");
  };

  const handleSendToKitchen = async () => {
    if (!branchId || sendToKitchen.isPending) return;
    try {
      const res = await sendToKitchen.mutateAsync(order.id);
      if (res.newKotIds.length > 0) {
        let kotPrinted = false;
        try {
          await printKot.mutateAsync({ orderId: order.id });
          kotPrinted = true;
        } catch (err) {
          if (err instanceof ApiError && err.code === "ALREADY_PRINTED") {
            kotPrinted = true;
          } else {
            try {
              kotPrinted = await openKotPrint(order.id, branchId, res.newKotIds);
            } catch {
              kotPrinted = false;
            }
          }
        }
        const msg = kotPrinted
          ? `Bill #${order.orderNumber} sent to kitchen. Find it in Hold orders`
          : `Bill #${order.orderNumber} sent to kitchen. Find it in Hold orders (KOT print unavailable).`;
        if (onNotify) onNotify(kotPrinted ? "success" : "info", msg);
        else if (kotPrinted) toast.success(msg);
        else toast.info(msg);
      } else {
        const msg = `Bill #${order.orderNumber} sent to kitchen. Find it in Hold orders`;
        if (onNotify) onNotify("success", msg);
        else toast.success(msg);
      }
      onDone();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not send to kitchen");
    }
  };

  const handleReprintKot = async () => {
    if (!branchId || printKot.isPending) return;
    try {
      await printKot.mutateAsync({ orderId: order.id, reprint: true });
      toast.success("KOT reprinted");
    } catch (err) {
      if (err instanceof ApiError && err.code === "NO_TICKETS") {
        toast.error("No kitchen tickets yet — click Send to kitchen first");
        return;
      }
      const printed = await openKotPrint(order.id, branchId);
      if (printed) toast.success("KOT sent to printer");
      else toast.error(err instanceof ApiError ? err.message : "Could not print KOT");
    }
  };

  const handleToggleAlreadyPaid = (checked: boolean) => {
    setAlreadyPaid(checked);
    if (checked) {
      setPartPaymentMode(false);
      setPartAmountText("");
      if (!reference.trim()) setReference("Already received");
    } else if (reference === "Already received") {
      setReference("");
    }
  };

  const handleSelectMethod = (m: PaymentMethodDto) => {
    setMethod(m);
    if (m === "CASH") {
      setCashEdited(false);
    }
  };

  const handleCheckout = () => {
    if (!bill || repricing || !canCompletePayment) return;
    const trimmedRef = reference.trim();
    const payments =
      plan.applied > 0
        ? [
            {
              method,
              amount: plan.applied,
              ...(!alreadyPaid && plan.tendered ? { tendered: plan.tendered } : {}),
              ...(trimmedRef
                ? { reference: trimmedRef }
                : alreadyPaid
                  ? { reference: "Already received" }
                  : {}),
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
      allowPartial: partPaymentMode && plan.partial ? true : undefined,
      alreadyPaid: alreadyPaid || undefined,
    };
    checkout.mutate(
      { orderId: order.id, dto: { ...dto, requestId: requestIdFor(dto) } },
      {
        onSuccess: (result) => {
          attempt.current = null;
          setPartAmountText("");
          if (result.settlement.fullyPaid) {
            setCompleted(result);
            void printCompletedBill(result);
            publishDisplay({ kind: "paid", total: Number(result.totalAmount), method });
            playPaymentReceived(formatCurrency(result.totalAmount));
            toast.success(alreadyPaid ? "Marked as paid" : "Payment recorded");
          } else {
            setPartPaymentMode(false);
            toast.success(
              `Part payment of ${formatCurrency(result.settlement.amountPaid)} recorded — ${formatCurrency(result.settlement.balanceDue)} still due`,
            );
          }
        },
        onError: (err) => toast.error(err instanceof ApiError ? err.message : "Checkout failed"),
      },
    );
  };

  if (completed) {
    const isComp = completed.isComplimentary;
    const paymentMethods =
      completed.payments?.map((p) => p.method).join(", ") || (isComp ? "Complimentary" : method);
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card p-6 text-center">
        <StatusNote note={note} onClear={clearNote} className="w-full text-start" />
        <CheckCircle2 className="h-11 w-11 text-success" />
        <p className="text-lg font-semibold text-foreground">
          {isComp ? "Marked as complimentary" : alreadyPaid ? "Marked as paid" : "Payment recorded"}
        </p>
        <p className="text-sm text-muted-foreground">
          Bill #{order.orderNumber} · {formatCurrency(completed.totalAmount)} · {paymentMethods}
        </p>
        {isComp && completed.complimentaryReason && (
          <p className="text-xs text-muted-foreground">
            Reason: {completed.complimentaryReason}
            {completed.complimentaryValue ? ` (original ${formatCurrency(completed.complimentaryValue)})` : ""}
          </p>
        )}
        {billPrinted && (
          <span className="rounded-full bg-success/10 px-3 py-1 text-xs font-medium text-success">
            Bill sent to the printer
          </span>
        )}
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <Button className="h-11 px-6" onClick={onDone}>
            New order
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={() => void printReceipt(completed.id)}
          >
            <Printer className="me-1.5 h-4 w-4" />
            Reprint bill
          </Button>
        </div>
      </div>
    );
  }

  if (order.status === "CANCELLED" || (order.status === "PAID" && !completed)) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card p-6 text-center">
        <StatusNote note={note} onClear={clearNote} className="w-full text-start" />
        <p className="text-sm font-medium text-foreground">
          Bill #{order.orderNumber} was {order.status === "CANCELLED" ? "cancelled" : "already paid"}
        </p>
        <p className="text-xs text-muted-foreground">
          {order.status === "CANCELLED"
            ? "The kitchen tickets were withdrawn and the table is free again."
            : "Nothing more to do here."}
        </p>
        <Button className="h-11" onClick={onDone}>
          Done
        </Button>
      </div>
    );
  }

  const kitchen =
    live && live.kots.length > 0 ? kitchenProgress(live.kots.map((k) => k.status)) : null;
  const paidSoFar = live?.payments ?? [];
  const tableLabel = live?.table ? live.table.name ?? `Table ${live.table.number}` : null;
  const orderTypeLabel =
    orderType === "DINE_IN"
      ? tableLabel
        ? `Dine-in · ${tableLabel}`
        : "Dine-in"
      : orderType === "DELIVERY"
        ? "Delivery"
        : "Takeaway";

  const completeButtonText = checkout.isPending
    ? "Processing…"
    : alreadyPaid
      ? "Mark as paid"
      : partPaymentMode
        ? `Record partial payment · ${formatCurrency(plan.applied)}`
        : plan.change > 0
          ? `Complete payment · change ${formatCurrency(plan.change)}`
          : `Complete payment · ${formatCurrency(remainingDue)}`;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <StatusNote note={note} onClear={clearNote} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ms-2"
          onClick={onAddMore}
        >
          <ArrowLeft className="me-1.5 h-4 w-4" />
          Back to order
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          {canEditRole && !locked && (
            <Button type="button" variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil className="me-1.5 h-3.5 w-3.5" />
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
        <ComplimentaryDialog
          branchId={branchId}
          orderId={order.id}
          orderNumber={order.orderNumber}
          totalDue={bill?.totalDue ?? Number(order.totalAmount)}
          customerId={customer?.id}
          tipAmount={Number(tipAmount) || 0}
          offers={offers}
          open={complimentaryOpen}
          onOpenChange={setComplimentaryOpen}
          onConfirmed={(result) => {
            setCompleted(result);
            publishDisplay({ kind: "paid", total: 0, method: "COMPLIMENTARY" });
            toast.success(`Bill #${order.orderNumber} marked as complimentary`);
          }}
        />
      </div>

      {/* Two-column Bill screen matching Image B */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_minmax(420px,43%)] lg:overflow-hidden">
        {/* LEFT CARD: Bill summary */}
        <div className="flex min-h-0 flex-col rounded-2xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
            <div>
              <h2 className="text-xl font-semibold text-foreground">Bill #{order.orderNumber}</h2>
              <p className="text-sm text-muted-foreground">{orderTypeLabel}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {kitchen ? (
                <Badge variant="secondary">{KITCHEN_LABEL[kitchen] ?? kitchen}</Badge>
              ) : (
                <Badge variant="outline">Not sent to kitchen yet</Badge>
              )}
            </div>
          </div>

          <div className="my-3">
            <CustomerPicker branchId={branchId} customer={customer} onSelect={setCustomer} />
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto border-y border-border py-3">
            {live ? (
              <ul className="flex flex-col divide-y divide-border/60">
                {live.items.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <span className="font-medium text-foreground">{item.quantity} × </span>
                      <span className="text-foreground">{item.nameSnapshot}</span>
                      {item.modifiers.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          {item.modifiers.map((m) => m.nameSnapshot).join(", ")}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 font-medium tabular-nums text-foreground">
                      {formatCurrency(Number(item.lineTotal))}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-sm text-muted-foreground">Loading items…</p>
            )}
          </div>

          {billQuery.isError && !bill ? (
            <div className="pt-4">
              <QueryError
                error={billQuery.error}
                what="the bill"
                onRetry={() => void billQuery.refetch()}
                retrying={billQuery.isFetching}
              />
            </div>
          ) : (
            <div className={cn("flex flex-col gap-2 pt-4 text-sm", (repricing || billQuery.isFetching) && "opacity-75")}>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Subtotal (incl. tax)</span>
                <span className="tabular-nums text-foreground">
                  {formatCurrency(bill?.subtotal ?? Number(order.subtotal))}
                </span>
              </div>
              {bill && bill.taxAmount > 0 && (
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Tax (included)</span>
                  <span className="tabular-nums">{formatCurrency(bill.taxAmount)}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Discount</span>
                <span className={cn("tabular-nums", (bill?.discountAmount ?? 0) > 0 ? "font-medium text-success" : "text-muted-foreground")}>
                  {(bill?.discountAmount ?? 0) > 0
                    ? `− ${discountSummary(bill!.discountPercent, bill!.discountAmount, formatCurrency)}`
                    : formatCurrency(0)}
                </span>
              </div>
              {bill && bill.loyaltyDiscountAmount > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Loyalty ({bill.loyaltyPointsRedeemed} pts)</span>
                  <span className="tabular-nums text-success">− {formatCurrency(bill.loyaltyDiscountAmount)}</span>
                </div>
              )}
              {bill && bill.deliveryFee > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Delivery fee</span>
                  <span className="tabular-nums text-foreground">{formatCurrency(bill.deliveryFee)}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="bill-tip" className="text-sm font-normal text-muted-foreground">
                  Tip
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="bill-tip"
                    type="number"
                    min="0"
                    step="1"
                    className="h-8 w-28 text-end tabular-nums"
                    value={tipAmount}
                    disabled={locked}
                    onChange={(e) => setTipAmount(e.target.value)}
                  />
                </div>
              </div>
              <div className="mt-1 flex items-baseline justify-between border-t border-border pt-3">
                <span className="text-base font-semibold text-foreground">Total due</span>
                <span className="text-2xl font-bold tabular-nums text-foreground">
                  {formatCurrency(bill?.totalDue ?? Number(order.totalAmount))}
                </span>
              </div>
              {(paidSoFar.length > 0 || giftCardApplied > 0) && (
                <div className="flex flex-col gap-1 border-t border-border/70 pt-2 text-xs">
                  {paidSoFar.length > 0 && (
                    <div className="flex flex-col gap-0.5">
                      <span className="font-medium text-muted-foreground">Payments so far</span>
                      {paidSoFar.map((p) => (
                        <div key={p.id} className="flex justify-between text-foreground tabular-nums">
                          <span>{p.method}</span>
                          <span>{formatCurrency(p.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {giftCardApplied > 0 && (
                    <div className="flex justify-between text-success tabular-nums">
                      <span>Gift card</span>
                      <span>− {formatCurrency(giftCardApplied)}</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-1 text-sm font-semibold text-foreground tabular-nums">
                    <span>Balance due</span>
                    <span>{formatCurrency(remainingDue)}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT PANEL: Payment controls */}
        <div className="flex min-h-0 flex-col gap-4 rounded-2xl border border-border bg-card p-5 lg:overflow-y-auto">
          {/* 1. Complimentary + Paid (already received) + Total */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/20 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-4">
              <label className={cn("flex items-center gap-2 text-sm font-medium", (hasPayments || alreadyPaid) ? "cursor-not-allowed opacity-50" : "cursor-pointer")}>
                <Checkbox
                  checked={complimentaryOpen}
                  disabled={hasPayments || alreadyPaid || order.status !== "OPEN"}
                  onCheckedChange={(checked) => setComplimentaryOpen(Boolean(checked))}
                />
                <span>Complimentary</span>
              </label>
              <label className={cn("flex items-center gap-2 text-sm font-medium", complimentaryOpen ? "cursor-not-allowed opacity-50" : "cursor-pointer")}>
                <Checkbox
                  checked={alreadyPaid}
                  disabled={complimentaryOpen || order.status !== "OPEN" || remainingDue <= 0}
                  onCheckedChange={(checked) => handleToggleAlreadyPaid(Boolean(checked))}
                />
                <span>Paid (already received)</span>
              </label>
            </div>
            <span className="text-base font-bold tabular-nums text-foreground">
              {formatCurrency(remainingDue)}
            </span>
          </div>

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

          {/* 2. Payment method chips + More dropdown */}
          {remainingDue > 0 && (
            <div className="flex flex-col gap-2">
              <Label>Payment method</Label>
              <div className="grid grid-cols-4 gap-2">
                {PRIMARY_METHODS.map(({ key, label, Icon }) => {
                  const active = !partPaymentMode && method === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setPartPaymentMode(false);
                        handleSelectMethod(key);
                      }}
                      className={cn(
                        "flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-medium transition-colors",
                        active
                          ? "border-primary bg-primary/10 text-foreground shadow-sm"
                          : "border-border text-muted-foreground hover:bg-secondary hover:text-foreground",
                      )}
                    >
                      <Icon className="h-[18px] w-[18px]" />
                      <span>{label}</span>
                    </button>
                  );
                })}

                <div ref={moreRef} className="relative">
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={moreOpen}
                    onClick={() => setMoreOpen((v) => !v)}
                    className={cn(
                      "flex h-full w-full flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-medium transition-colors",
                      partPaymentMode || moreOpen
                        ? "border-primary bg-primary/10 text-foreground shadow-sm"
                        : "border-border text-muted-foreground hover:bg-secondary hover:text-foreground",
                    )}
                  >
                    <span className="flex items-center gap-0.5">
                      <MoreHorizontal className="h-[18px] w-[18px]" />
                      <ChevronDown className="h-3 w-3" />
                    </span>
                    <span>More</span>
                  </button>

                  {moreOpen && (
                    <div
                      role="menu"
                      className="absolute end-0 top-full z-30 mt-1.5 w-72 rounded-xl border border-border bg-card p-1.5 shadow-lg"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        disabled
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-start text-xs text-muted-foreground opacity-60 cursor-not-allowed"
                      >
                        <span>Credit (udhaar): customer needed</span>
                        <Badge variant="outline" className="text-[10px]">coming next</Badge>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={alreadyPaid}
                        onClick={() => {
                          setMoreOpen(false);
                          setAlreadyPaid(false);
                          setPartPaymentMode(true);
                          setPartAmountText("");
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-start text-xs font-medium text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <span>Part payment: pay some now</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        disabled
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-start text-xs text-muted-foreground opacity-60 cursor-not-allowed"
                      >
                        <span>Split payment: cash + UPI + card</span>
                        <Badge variant="outline" className="text-[10px]">coming next</Badge>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 3. Method details */}
          {remainingDue > 0 && partPaymentMode && (
            <div className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">Part payment</span>
                <button
                  type="button"
                  onClick={() => {
                    setPartPaymentMode(false);
                    setPartAmountText("");
                  }}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Back to full payment
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {PART_METHODS.map((pm) => (
                  <button
                    key={pm.key}
                    type="button"
                    onClick={() => setMethod(pm.key)}
                    className={cn(
                      "rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors",
                      method === pm.key
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:bg-secondary",
                    )}
                  >
                    {pm.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="part-amount">Amount to pay now</Label>
                <Input
                  id="part-amount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  className="h-11 text-base tabular-nums"
                  value={partAmountText}
                  placeholder={`Less than ${remainingDue}`}
                  onChange={(e) => setPartAmountText(e.target.value)}
                />
                {plan.valid && plan.partial && (
                  <p className="text-xs text-muted-foreground">
                    Balance remaining: <span className="font-semibold text-foreground">{formatCurrency(plan.balanceAfter)}</span>
                  </p>
                )}
              </div>
              {method !== "CASH" && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="part-ref" className="text-xs text-muted-foreground">Reference (optional)</Label>
                  <Input
                    id="part-ref"
                    placeholder="UTR / card last 4 / slip #"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}

          {remainingDue > 0 && !partPaymentMode && alreadyPaid && (
            <div className="flex flex-col gap-2 rounded-xl border border-border bg-secondary/20 p-3.5">
              <p className="text-xs text-muted-foreground">
                Customer paid earlier — full {formatCurrency(remainingDue)} will be recorded under {method} without cash drawer change.
              </p>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="already-paid-ref" className="text-xs text-muted-foreground">
                  Payment reference
                </Label>
                <Input
                  id="already-paid-ref"
                  value={reference}
                  placeholder="Already received"
                  onChange={(e) => setReference(e.target.value)}
                />
              </div>
            </div>
          )}

          {remainingDue > 0 && !partPaymentMode && !alreadyPaid && method === "CASH" && (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="cash-received">Cash received</Label>
                <button
                  type="button"
                  onClick={() => {
                    setCashEdited(false);
                    setCashReceivedText(String(remainingDue));
                  }}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Exact ({formatCurrency(remainingDue)})
                </button>
              </div>
              <Input
                id="cash-received"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                className="h-12 text-lg tabular-nums"
                value={cashReceivedText}
                onChange={(e) => {
                  setCashEdited(true);
                  setCashReceivedText(e.target.value);
                }}
              />
              <div className="flex flex-wrap gap-1.5">
                {QUICK_CASH_AMOUNTS.map((amt) => (
                  <Button
                    key={amt}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-3 text-xs tabular-nums"
                    onClick={() => {
                      setCashEdited(true);
                      setCashReceivedText(String(amt));
                    }}
                  >
                    {formatCurrency(amt)}
                  </Button>
                ))}
              </div>
              {plan.valid && plan.change > 0 && (
                <p
                  className="rounded-lg bg-success/10 px-3 py-2 text-base font-semibold tabular-nums text-success"
                  role="status"
                >
                  Change due {formatCurrency(plan.change)}
                </p>
              )}
              {cashShortInFullMode && (
                <p className="text-xs text-warning" role="status">
                  Less than {formatCurrency(remainingDue)} — enter full cash or use More → Part payment.
                </p>
              )}
            </div>
          )}

          {remainingDue > 0 && !partPaymentMode && !alreadyPaid && (method === "CARD" || method === "UPI") && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="pay-reference" className="text-xs text-muted-foreground">
                {method === "CARD" ? "Card reference (optional)" : "UPI transaction reference (optional)"}
              </Label>
              <Input
                id="pay-reference"
                placeholder={method === "CARD" ? "Auth code / last 4 digits" : "UPI ref / UTR"}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
          )}

          {method === "UPI" && !alreadyPaid && remainingDue > 0 && (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-white p-4">
              {upiUri ? (
                <>
                  <QRCodeSVG value={upiUri} size={160} level="M" marginSize={1} />
                  <p className="text-xs font-medium text-[#17251d]">
                    Scan with any UPI app · {formatCurrency(upiAmount)} pre-filled
                  </p>
                  <p className="text-[11px] text-neutral-500">Also shown on the customer display</p>
                </>
              ) : (
                <p className="text-center text-xs text-neutral-600">
                  No UPI id set yet.{" "}
                  <Link href="/settings" className="font-medium underline">
                    Add your UPI id in Settings → Restaurant
                  </Link>{" "}
                  to show a payment QR here.
                </p>
              )}
            </div>
          )}

          {remainingDue > 0 && <OnlinePayment orderId={order.id} branchId={branchId} />}

          {splitOpen && (
            <div className="flex flex-col gap-2 rounded-xl border border-border bg-secondary/20 p-3">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="split" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Users className="h-3.5 w-3.5" />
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
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    <strong className="text-foreground">{formatCurrency(round2(remainingDue / split))}</strong> each
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={alreadyPaid}
                    onClick={() => {
                      setAlreadyPaid(false);
                      setPartPaymentMode(true);
                      setPartAmountText(String(round2(remainingDue / split)));
                    }}
                  >
                    Take 1 share as part payment
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* 4. Big Complete payment button + 5. Bottom 4 buttons */}
          <div className="mt-auto flex flex-col gap-2.5 border-t border-border pt-3">
            <Button
              className="h-12 w-full text-base font-semibold"
              disabled={!canCompletePayment}
              onClick={handleCheckout}
            >
              {completeButtonText}
            </Button>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-10 flex-1 whitespace-nowrap px-2.5 text-xs"
                disabled={!branchId || printUsb.isPending}
                onClick={() => void handlePrintUnpaidBill()}
              >
                <Printer className="me-1 h-3.5 w-3.5 shrink-0" />
                <span>Print bill</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-10 flex-[1.3] whitespace-nowrap px-2.5 text-xs"
                disabled={!branchId || sendToKitchen.isPending}
                onClick={() => void handleSendToKitchen()}
              >
                <Send className="me-1 h-3.5 w-3.5 shrink-0" />
                <span>Send to kitchen</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-10 flex-1 whitespace-nowrap px-2.5 text-xs"
                disabled={!branchId || printKot.isPending}
                onClick={() => void handleReprintKot()}
              >
                <Printer className="me-1 h-3.5 w-3.5 shrink-0" />
                <span>KOT print</span>
              </Button>
              <Button
                type="button"
                variant={splitOpen ? "secondary" : "outline"}
                size="sm"
                className="h-10 flex-1 whitespace-nowrap px-2.5 text-xs"
                onClick={() => {
                  setSplitOpen((v) => !v);
                  if (!splitOpen && Number(splitCount) <= 1) setSplitCount("2");
                }}
              >
                <Split className="me-1 h-3.5 w-3.5 shrink-0" />
                <span>Split bill</span>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
