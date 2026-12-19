"use client";

import {
  formatPaymentMethodLabel,
  formatPaymentSplitSummary,
  kitchenProgress,
  type PaymentMethodDto,
} from "@maxora/types";
import {
  ArrowLeft,
  Banknote,
  ChevronDown,
  CreditCard,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Send,
  Split,
  Trash2,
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
import { useCustomerCredit, type Customer } from "@/hooks/use-customers";
import {
  useBillPreview,
  useCheckoutOrder,
  useComplimentaryApprovers,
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

const ALL_PAYMENT_METHODS: { key: PaymentMethodDto; label: string }[] = [
  { key: "CASH", label: "Cash" },
  { key: "CARD", label: "Card" },
  { key: "UPI", label: "UPI" },
  { key: "CREDIT", label: "Credit" },
  { key: "WALLET", label: "Wallet" },
  { key: "BANK_TRANSFER", label: "Bank transfer" },
  { key: "GIFT_CARD", label: "Gift card" },
  { key: "STORE_CREDIT", label: "Store credit" },
  { key: "OTHER", label: "Other" },
];

type PayMode = "SINGLE" | "PART" | "CREDIT" | "SPLIT";

/** What the POS screen wants this bill screen to do as soon as it opens. */
export interface CheckoutIntent {
  /** pay = record payment and print; printUnpaid = print bill only; sendKitchen = send + KOT, then close; kot = send + KOT, stay. */
  autoRun?: "pay" | "printUnpaid" | "sendKitchen" | "kot";
  method?: PaymentMethodDto;
  payMode?: "CREDIT" | "PART" | "SPLIT";
  openSplit?: boolean;
  openComplimentary?: boolean;
}

interface SplitLine {
  id: string;
  method: PaymentMethodDto;
  amountText: string;
  cashReceivedText: string;
  cashEdited: boolean;
  reference: string;
}

function makeSplitLine(method: PaymentMethodDto, amountText = ""): SplitLine {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    method,
    amountText,
    cashReceivedText: amountText,
    cashEdited: false,
    reference: "",
  };
}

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
  intent,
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
  intent?: CheckoutIntent;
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

  const [method, setMethod] = useState<PaymentMethodDto>(intent?.method ?? "CASH");
  const [payMode, setPayMode] = useState<PayMode>(intent?.payMode ?? "SINGLE");
  const [cashReceivedText, setCashReceivedText] = useState("");
  const [cashEdited, setCashEdited] = useState(false);
  const [partAmountText, setPartAmountText] = useState("");
  const [splitLines, setSplitLines] = useState<SplitLine[]>(() => [
    makeSplitLine("CASH", intent?.payMode === "SPLIT" ? String(Number(orderSnapshot.totalAmount) || "") : ""),
  ]);
  const [creditOverrideApproverId, setCreditOverrideApproverId] = useState("");
  const [creditOverridePin, setCreditOverridePin] = useState("");
  const [reference, setReference] = useState("");
  const [tipAmount, setTipAmount] = useState(() =>
    Number(orderSnapshot.tipAmount) > 0 ? String(Number(orderSnapshot.tipAmount)) : "0",
  );
  const [splitOpen, setSplitOpen] = useState(!!intent?.openSplit);
  const [splitCount, setSplitCount] = useState(intent?.openSplit ? "2" : "1");
  const [customer, setCustomer] = useState<Customer | null>(initialCustomer);
  const [alreadyPaid, setAlreadyPaid] = useState(false);
  const [complimentaryOpen, setComplimentaryOpen] = useState(!!intent?.openComplimentary);
  const [payNow, setPayNow] = useState(true);
  const [finishing, setFinishing] = useState(false);
  const [autoOver, setAutoOver] = useState(false);
  const autoStarted = useRef(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  const partPaymentMode = payMode === "PART";
  const creditMode = payMode === "CREDIT";
  const splitMode = payMode === "SPLIT";

  const checkout = useCheckoutOrder(branchId);
  const sendToKitchen = useSendToKitchen(branchId);
  const printUsb = usePrintOrderUsb(branchId);
  const printKot = usePrintKot(branchId);
  const { data: customerCredit } = useCustomerCredit(branchId, customer?.id ?? null);
  const { note, clear: clearNote, toast } = useNoteToast();
  const canCancelRole = useCanCancelOrders();
  const { data: me } = useCurrentUser();
  const canEditRole = hasPermission(me?.user, "orders.edit");
  const canDiscount = hasPermission(me?.user, "discounts.apply");
  const canOverrideCreditLimit =
    hasPermission(me?.user, "discounts.unlimited") || hasPermission(me?.user, "orders.reopen");
  const { data: approvers = [] } = useComplimentaryApprovers(
    branchId,
    (creditMode || splitMode) && canOverrideCreditLimit,
  );
  const [cancelOpen, setCancelOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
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
    if (!cashEdited && payMode === "SINGLE" && method === "CASH" && !alreadyPaid) {
      setCashReceivedText(remainingDue > 0 ? String(remainingDue) : "0");
    }
  }, [remainingDue, cashEdited, payMode, method, alreadyPaid]);

  // Default manager approver for credit-limit override if needed.
  useEffect(() => {
    if (!creditOverrideApproverId && approvers.length > 0) {
      setCreditOverrideApproverId(approvers[0].id);
    }
  }, [creditOverrideApproverId, approvers]);

  const effectiveAmountText = alreadyPaid
    ? ""
    : partPaymentMode
      ? partAmountText
      : payMode === "SINGLE" && method === "CASH"
        ? cashReceivedText
        : "";
  const entered = parseMoney(effectiveAmountText);
  const plan =
    alreadyPaid || creditMode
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

  // Split payment line analysis
  const splitAnalysis = useMemo(() => {
    if (!splitMode) {
      return {
        paid: 0,
        remaining: remainingDue,
        creditTotal: 0,
        totalCashChange: 0,
        allLinesValid: true,
        cashShortError: false,
      };
    }
    let paid = 0;
    let creditTotal = 0;
    let totalCashChange = 0;
    let allLinesValid = splitLines.length > 0;
    let cashShortError = false;
    for (const line of splitLines) {
      const amt = parseMoney(line.amountText);
      if (amt === null || !Number.isFinite(amt) || amt <= 0) {
        allLinesValid = false;
        continue;
      }
      paid = round2(paid + amt);
      if (line.method === "CREDIT") {
        creditTotal = round2(creditTotal + amt);
      }
      if (line.method === "CASH" && !alreadyPaid && line.cashEdited) {
        const received = parseMoney(line.cashReceivedText);
        if (received === null || !Number.isFinite(received) || received < amt) {
          cashShortError = true;
          allLinesValid = false;
        } else if (received > amt) {
          totalCashChange = round2(totalCashChange + (received - amt));
        }
      }
    }
    return {
      paid,
      remaining: round2(remainingDue - paid),
      creditTotal,
      totalCashChange,
      allLinesValid,
      cashShortError,
    };
  }, [splitMode, splitLines, remainingDue, alreadyPaid]);

  const creditAmountNow = creditMode
    ? remainingDue
    : splitMode
      ? splitAnalysis.creditTotal
      : partPaymentMode && method === "CREDIT"
        ? plan.applied
        : 0;
  const creditAlreadyOwed = customerCredit
    ? Number(customerCredit.creditBalance)
    : Number(customer?.creditBalance ?? 0);
  const creditLimit = customerCredit
    ? customerCredit.creditLimit
    : customer?.creditLimit !== undefined && customer?.creditLimit !== null
      ? Number(customer.creditLimit)
      : null;
  const customerValidForCredit =
    !!customer && Boolean(customer.name?.trim()) && Boolean(customer.phone?.trim());
  const creditMissingCustomer = creditAmountNow > 0 && !customerValidForCredit;
  const creditLimitCrossed =
    creditAmountNow > 0 &&
    !creditMissingCustomer &&
    creditLimit !== null &&
    round2(creditAlreadyOwed + creditAmountNow) > creditLimit;
  const creditOverrideReady =
    !creditLimitCrossed ||
    (canOverrideCreditLimit && !!creditOverrideApproverId && creditOverridePin.trim().length >= 4);

  // Standard Cash mode must cover the full remaining due unless Part payment mode is chosen.
  const cashShortInFullMode =
    !alreadyPaid && payMode === "SINGLE" && method === "CASH" && plan.valid && plan.partial;
  const partAmountMissing = partPaymentMode && (!partAmountText.trim() || !plan.valid);
  const splitReady =
    splitMode &&
    splitAnalysis.allLinesValid &&
    !splitAnalysis.cashShortError &&
    splitAnalysis.remaining === 0 &&
    (remainingDue > 0 || giftCardApplied > 0);
  const canCompletePayment =
    !checkout.isPending &&
    !!bill &&
    !repricing &&
    !creditMissingCustomer &&
    creditOverrideReady &&
    (splitMode
      ? splitReady
      : plan.valid && !cashShortInFullMode && !partAmountMissing);

  const split = Math.max(1, Math.floor(Number(splitCount) || 1));

  // UPI QR mirrors to the customer screen when UPI is selected and unpaid.
  const upiAmount = plan.valid ? plan.applied : remainingDue;
  const upiVpa = settings?.restaurant.upiVpa;
  const upiName = settings?.restaurant.upiPayeeName || settings?.restaurant.name;
  const upiUri =
    payMode !== "SINGLE" || method !== "UPI" || alreadyPaid || !upiVpa || !(upiAmount > 0)
      ? null
      : buildUpiUri({
          vpa: upiVpa,
          name: upiName,
          amount: upiAmount,
          note: `Order ${order.id.slice(-6).toUpperCase()}`,
          ref: order.id,
        });

  useEffect(() => {
    if (finishing) return;
    if (upiUri) {
      publishDisplay({ kind: "upi", total: upiAmount, uri: upiUri, payee: upiName || "" });
    }
  }, [upiUri, upiAmount, upiName, finishing]);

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

  const notify = (kind: "success" | "info" | "error", message: string) => {
    if (onNotify) onNotify(kind, message);
    else toast[kind](message);
  };

  const printCompletedBill = async (paidOrder: CheckoutResult) => {
    if ((!paidOrder.settlement.fullyPaid && !paidOrder.isComplimentary) || billPrintStarted.current) return;
    billPrintStarted.current = true;
    const hasCash = paidOrder.payments?.some((p) => p.method === "CASH") ?? false;
    const printed =
      (await printBillThermal(paidOrder.id, hasCash)) || (await printReceipt(paidOrder.id));
    if (!printed) {
      notify("error", "Payment saved, but the bill could not be printed. Reprint it from Orders.");
    }
  };

  // Payment is saved: print the bill, then clear the POS for the next order. No success screen.
  const finishPaid = async (paidOrder: CheckoutResult, label: string) => {
    setFinishing(true);
    publishDisplay({
      kind: "paid",
      total: Number(paidOrder.totalAmount),
      method: paidOrder.isComplimentary ? "COMPLIMENTARY" : label,
    });
    playPaymentReceived(formatCurrency(paidOrder.totalAmount));
    await Promise.race([printCompletedBill(paidOrder), new Promise((r) => setTimeout(r, 2500))]);
    notify("success", `Bill #${order.orderNumber} · ${label}`);
    onDone();
  };

  const handlePrintUnpaidBill = async (): Promise<boolean> => {
    if (!branchId) return false;
    const printed =
      (await printBillThermal(order.id, false, billQueryAdj)) ||
      (await printReceipt(order.id, billQueryAdj));
    if (printed) notify("success", `Bill #${order.orderNumber} printed. Payment is pending, find it in Hold orders.`);
    else notify("error", "Could not print the bill");
    return printed;
  };

  const handlePrintUnpaidThenDone = async () => {
    const printed = await handlePrintUnpaidBill();
    if (printed) onDone();
  };

  const handleSendToKitchen = async (opts?: { stay?: boolean }) => {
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
        notify(kotPrinted ? "success" : "info", msg);
      } else {
        notify("success", `Bill #${order.orderNumber} sent to kitchen. Find it in Hold orders`);
      }
      if (opts?.stay) setAutoOver(true);
      else onDone();
    } catch (err) {
      setAutoOver(true);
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

  const handleSelectMethod = (m: PaymentMethodDto) => {
    setMethod(m);
    if (m === "CASH") {
      setCashEdited(false);
    }
  };

  const handleEnterSplitMode = () => {
    setMoreOpen(false);
    setPayMode("SPLIT");
    setSplitLines([
      makeSplitLine("CASH", remainingDue > 0 ? String(remainingDue) : ""),
    ]);
  };

  const handleAddSplitLine = () => {
    const rem = Math.max(0, round2(splitAnalysis.remaining));
    const used = new Set(splitLines.map((l) => l.method));
    const nextMethod =
      (["UPI", "CARD", "CREDIT", "CASH", "OTHER"] as PaymentMethodDto[]).find((m) => !used.has(m)) ??
      "CASH";
    setSplitLines((prev) => [
      ...prev,
      makeSplitLine(nextMethod, rem > 0 ? String(rem) : ""),
    ]);
  };

  const handleUpdateSplitLine = (id: string, patch: Partial<SplitLine>) => {
    setSplitLines((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l;
        const next = { ...l, ...patch };
        if (patch.amountText !== undefined && !next.cashEdited) {
          next.cashReceivedText = patch.amountText;
        }
        if (patch.method === "CASH" && !next.cashEdited) {
          next.cashReceivedText = next.amountText;
        }
        return next;
      }),
    );
  };

  const handleFillRemaining = (id: string) => {
    const otherPaid = splitLines.reduce((sum, l) => {
      if (l.id === id) return sum;
      const amt = parseMoney(l.amountText);
      return amt && Number.isFinite(amt) && amt > 0 ? round2(sum + amt) : sum;
    }, 0);
    const fill = Math.max(0, round2(remainingDue - otherPaid));
    handleUpdateSplitLine(id, {
      amountText: fill > 0 ? String(fill) : "",
      ...(splitLines.find((l) => l.id === id)?.cashEdited ? {} : { cashReceivedText: fill > 0 ? String(fill) : "" }),
    });
  };

  const handleCheckout = () => {
    if (!bill || repricing || !canCompletePayment) return;
    const trimmedRef = reference.trim();
    const payments = splitMode
      ? splitLines.flatMap((l) => {
          const amt = parseMoney(l.amountText);
          if (!amt || !Number.isFinite(amt) || amt <= 0) return [];
          const received = l.cashEdited ? parseMoney(l.cashReceivedText) : null;
          const lineRef = l.reference.trim();
          return [
            {
              method: l.method,
              amount: amt,
              ...(l.method === "CASH" && !alreadyPaid && received && received > amt
                ? { tendered: received }
                : {}),
              ...(lineRef
                ? { reference: lineRef }
                : alreadyPaid
                  ? { reference: "Already received" }
                  : {}),
            },
          ];
        })
      : plan.applied > 0
        ? [
            {
              method: creditMode ? ("CREDIT" as const) : method,
              amount: plan.applied,
              ...(!alreadyPaid && !creditMode && plan.tendered ? { tendered: plan.tendered } : {}),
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
      ...(creditLimitCrossed && creditOverrideReady
        ? {
            creditOverrideApproverId,
            creditOverridePin: creditOverridePin.trim(),
          }
        : {}),
    };
    checkout.mutate(
      { orderId: order.id, dto: { ...dto, requestId: requestIdFor(dto) } },
      {
        onSuccess: (result) => {
          attempt.current = null;
          setPartAmountText("");
          setCreditOverridePin("");
          if (result.settlement.fullyPaid) {
            const paidLabel =
              result.payments?.length
                ? formatPaymentSplitSummary(result.payments)
                : creditMode
                  ? "CREDIT"
                  : method;
            void finishPaid(result, paidLabel);
          } else {
            setPayMode("SINGLE");
            setAutoOver(true);
            toast.success(
              `Part payment of ${formatCurrency(result.settlement.amountPaid)} recorded — ${formatCurrency(result.settlement.balanceDue)} still due`,
            );
          }
        },
        onError: (err) => {
          setAutoOver(true);
          toast.error(err instanceof ApiError ? err.message : "Checkout failed");
        },
      },
    );
  };

  // Auto-run: the POS screen already chose the action (Print bill, Send to kitchen ...).
  useEffect(() => {
    const run = intent?.autoRun;
    if (!run || autoStarted.current || autoOver || !bill || repricing) return;
    if (run === "pay") {
      if (!canCompletePayment) return;
      autoStarted.current = true;
      handleCheckout();
      return;
    }
    autoStarted.current = true;
    if (run === "printUnpaid") {
      void handlePrintUnpaidBill().then((ok) => {
        if (ok) onDone();
        else setAutoOver(true);
      });
    } else if (run === "sendKitchen") {
      void handleSendToKitchen();
    } else {
      void handleSendToKitchen({ stay: true });
    }
  });

  // If the automatic step cannot finish, show the normal bill screen instead of waiting forever.
  useEffect(() => {
    if (!intent?.autoRun || autoOver) return;
    const t = setTimeout(() => setAutoOver(true), 8000);
    return () => clearTimeout(t);
  }, [intent?.autoRun, autoOver]);

  if (finishing || (intent?.autoRun && !autoOver)) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card p-6 text-center">
        <StatusNote note={note} onClear={clearNote} className="w-full text-start" />
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">
          {finishing
            ? "Printing the bill…"
            : intent?.autoRun === "pay"
              ? "Saving payment…"
              : intent?.autoRun === "printUnpaid"
                ? "Printing the bill…"
                : "Sending to the kitchen…"}
        </p>
      </div>
    );
  }

  if (order.status === "CANCELLED" || order.status === "PAID") {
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
    : !payNow
      ? `Print bill · ${formatCurrency(remainingDue)}`
      : creditMode
        ? `Print bill · Credit ${formatCurrency(remainingDue)}`
        : splitMode
          ? splitAnalysis.totalCashChange > 0
            ? `Print bill · change ${formatCurrency(splitAnalysis.totalCashChange)}`
            : `Print bill · ${formatCurrency(remainingDue)}`
          : partPaymentMode
            ? `Record partial payment · ${formatCurrency(plan.applied)}`
            : plan.change > 0
              ? `Print bill · change ${formatCurrency(plan.change)}`
              : `Print bill · ${formatCurrency(remainingDue)}`;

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
            void finishPaid(result, "Complimentary");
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
                  checked={payNow}
                  disabled={complimentaryOpen || order.status !== "OPEN"}
                  onCheckedChange={(checked) => setPayNow(Boolean(checked))}
                />
                <span>Paid</span>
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
                  const active = payMode === "SINGLE" && method === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setPayMode("SINGLE");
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
                      payMode !== "SINGLE" || moreOpen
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
                        disabled={alreadyPaid}
                        onClick={() => {
                          setMoreOpen(false);
                          setAlreadyPaid(false);
                          setPayMode("CREDIT");
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-start text-xs font-medium text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <span>Credit (udhaar): customer needed</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={alreadyPaid}
                        onClick={() => {
                          setMoreOpen(false);
                          setAlreadyPaid(false);
                          setPayMode("PART");
                          setPartAmountText("");
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-start text-xs font-medium text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <span>Part payment: pay some now</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleEnterSplitMode}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-start text-xs font-medium text-foreground hover:bg-secondary"
                      >
                        <span>Split payment: cash + UPI + card</span>
                      </button>
                      <div className="my-1 border-t border-border" />
                      <p className="px-3 pb-1 pt-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground">
                        OTHER METHODS
                      </p>
                      {(["WALLET", "BANK_TRANSFER", "OTHER"] as PaymentMethodDto[]).map((k) => (
                        <button
                          key={k}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreOpen(false);
                            setPayMode("SINGLE");
                            handleSelectMethod(k);
                          }}
                          className="flex w-full items-center rounded-lg px-3 py-2 text-start text-xs font-medium text-foreground hover:bg-secondary"
                        >
                          {formatPaymentMethodLabel(k)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 3. Method details */}
          {remainingDue > 0 && creditMode && (
            <div className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">Credit (udhaar) · full bill</span>
                <button
                  type="button"
                  onClick={() => setPayMode("SINGLE")}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Back to cash/card/UPI
                </button>
              </div>
              <CustomerPicker
                branchId={branchId}
                customer={customer}
                onSelect={setCustomer}
                requireNameAndPhone
                addTriggerLabel="+ New customer"
              />
              {creditMissingCustomer && (
                <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive" role="alert">
                  {customer && (!customer.name?.trim() || !customer.phone?.trim())
                    ? "Customer must have both a name and phone number to give credit."
                    : "Choose a customer to give credit."}
                </p>
              )}
              {!creditMissingCustomer && customer && (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-muted-foreground">
                      Owes <strong className="text-foreground">{formatCurrency(creditAlreadyOwed)}</strong>
                      {creditLimit !== null ? (
                        <>
                          {" "}· limit <strong className="text-foreground">{formatCurrency(creditLimit)}</strong>
                        </>
                      ) : (
                        <> · no limit</>
                      )}
                    </span>
                    <span className="font-medium text-foreground">
                      After bill: {formatCurrency(round2(creditAlreadyOwed + creditAmountNow))}
                    </span>
                  </div>
                  {creditLimitCrossed && creditLimit !== null && (
                    <div className="flex flex-col gap-2 border-t border-border/70 pt-2">
                      <p className="font-medium text-destructive" role="alert">
                        Credit limit of Rs {creditLimit.toFixed(2)} would be crossed (they already owe Rs {creditAlreadyOwed.toFixed(2)})
                      </p>
                      {canOverrideCreditLimit && approvers.length > 0 && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div className="flex flex-col gap-1">
                            <Label htmlFor="credit-override-approver" className="text-[11px] text-muted-foreground">
                              Manager override
                            </Label>
                            <select
                              id="credit-override-approver"
                              value={creditOverrideApproverId}
                              onChange={(e) => setCreditOverrideApproverId(e.target.value)}
                              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                            >
                              {approvers.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.name} ({a.roleName})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex flex-col gap-1">
                            <Label htmlFor="credit-override-pin" className="text-[11px] text-muted-foreground">
                              Manager PIN
                            </Label>
                            <Input
                              id="credit-override-pin"
                              type="password"
                              inputMode="numeric"
                              placeholder="Enter PIN to override"
                              value={creditOverridePin}
                              onChange={(e) => setCreditOverridePin(e.target.value)}
                              className="h-8 text-xs"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {remainingDue > 0 && splitMode && (
            <div className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-foreground">Payment lines</span>
                <button
                  type="button"
                  onClick={() => setPayMode("SINGLE")}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Back to single payment
                </button>
              </div>

              <div className="flex max-h-72 flex-col gap-2.5 overflow-y-auto pe-1">
                {splitLines.map((line, index) => {
                  const lineAmt = parseMoney(line.amountText);
                  const cashRec = parseMoney(line.cashReceivedText);
                  const lineChange =
                    line.method === "CASH" &&
                    !alreadyPaid &&
                    line.cashEdited &&
                    lineAmt &&
                    cashRec &&
                    cashRec > lineAmt
                      ? round2(cashRec - lineAmt)
                      : 0;
                  const cashRecShort =
                    line.method === "CASH" &&
                    !alreadyPaid &&
                    line.cashEdited &&
                    lineAmt &&
                    (cashRec === null || !Number.isFinite(cashRec) || cashRec < lineAmt);
                  return (
                    <div
                      key={line.id}
                      className="flex flex-col gap-2 rounded-xl border border-border bg-card p-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Payment line ${index + 1} method`}
                          value={line.method}
                          onChange={(e) =>
                            handleUpdateSplitLine(line.id, {
                              method: e.target.value as PaymentMethodDto,
                            })
                          }
                          className="h-9 min-w-[110px] rounded-md border border-input bg-background px-2 text-xs font-medium"
                        >
                          {ALL_PAYMENT_METHODS.map((m) => (
                            <option key={m.key} value={m.key}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                        <Input
                          aria-label={`Payment line ${index + 1} amount`}
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          placeholder="Amount"
                          value={line.amountText}
                          onChange={(e) =>
                            handleUpdateSplitLine(line.id, { amountText: e.target.value })
                          }
                          className="h-9 w-28 flex-1 text-sm tabular-nums"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => handleFillRemaining(line.id)}
                          className="h-8 px-2 text-[11px] text-primary"
                        >
                          Fill remaining
                        </Button>
                        {index > 0 && (
                          <button
                            type="button"
                            aria-label="Remove payment line"
                            onClick={() =>
                              setSplitLines((prev) => prev.filter((item) => item.id !== line.id))
                            }
                            className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>

                      {line.method === "CASH" && !alreadyPaid && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
                          <Label className="text-[11px] text-muted-foreground">Cash received</Label>
                          <Input
                            aria-label={`Payment line ${index + 1} cash received`}
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            value={line.cashReceivedText}
                            onChange={(e) =>
                              handleUpdateSplitLine(line.id, {
                                cashReceivedText: e.target.value,
                                cashEdited: true,
                              })
                            }
                            className="h-8 w-28 text-xs tabular-nums"
                          />
                          {lineChange > 0 && (
                            <span className="text-xs font-semibold text-success tabular-nums">
                              Change to give back: {formatCurrency(lineChange)}
                            </span>
                          )}
                          {cashRecShort && (
                            <span className="text-[11px] text-destructive">
                              Cash received must be at least {formatCurrency(lineAmt)}
                            </span>
                          )}
                        </div>
                      )}

                      {(line.method === "CARD" ||
                        line.method === "UPI" ||
                        line.method === "BANK_TRANSFER") && (
                        <Input
                          aria-label={`Payment line ${index + 1} reference`}
                          placeholder={
                            line.method === "CARD"
                              ? "Card ref / last 4 (optional)"
                              : line.method === "UPI"
                                ? "UPI ref / UTR (optional)"
                                : "Bank ref (optional)"
                          }
                          value={line.reference}
                          onChange={(e) =>
                            handleUpdateSplitLine(line.id, { reference: e.target.value })
                          }
                          className="h-8 text-xs"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddSplitLine}
                className="w-full justify-center text-xs"
              >
                <Plus className="me-1.5 h-3.5 w-3.5" />
                Add another payment
              </Button>

              {splitAnalysis.creditTotal > 0 && (
                <div className="flex flex-col gap-2 border-t border-border/70 pt-2">
                  <Label className="text-xs font-medium text-foreground">
                    Customer for credit ({formatCurrency(splitAnalysis.creditTotal)})
                  </Label>
                  <CustomerPicker
                    branchId={branchId}
                    customer={customer}
                    onSelect={setCustomer}
                    requireNameAndPhone
                    addTriggerLabel="+ New customer"
                  />
                  {creditMissingCustomer && (
                    <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive" role="alert">
                      {customer && (!customer.name?.trim() || !customer.phone?.trim())
                        ? "Customer must have both a name and phone number to give credit."
                        : "Choose a customer to give credit."}
                    </p>
                  )}
                  {!creditMissingCustomer && customer && (
                    <div className="flex flex-col gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-muted-foreground">
                          Owes <strong className="text-foreground">{formatCurrency(creditAlreadyOwed)}</strong>
                          {creditLimit !== null ? (
                            <>
                              {" "}· limit <strong className="text-foreground">{formatCurrency(creditLimit)}</strong>
                            </>
                          ) : (
                            <> · no limit</>
                          )}
                        </span>
                        <span className="font-medium text-foreground">
                          After bill: {formatCurrency(round2(creditAlreadyOwed + splitAnalysis.creditTotal))}
                        </span>
                      </div>
                      {creditLimitCrossed && creditLimit !== null && (
                        <div className="flex flex-col gap-2 border-t border-border/70 pt-2">
                          <p className="font-medium text-destructive" role="alert">
                            Credit limit of Rs {creditLimit.toFixed(2)} would be crossed (they already owe Rs {creditAlreadyOwed.toFixed(2)})
                          </p>
                          {canOverrideCreditLimit && approvers.length > 0 && (
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <select
                                aria-label="Manager override approver"
                                value={creditOverrideApproverId}
                                onChange={(e) => setCreditOverrideApproverId(e.target.value)}
                                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                              >
                                {approvers.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.name} ({a.roleName})
                                  </option>
                                ))}
                              </select>
                              <Input
                                aria-label="Manager PIN override"
                                type="password"
                                inputMode="numeric"
                                placeholder="Manager PIN to override"
                                value={creditOverridePin}
                                onChange={(e) => setCreditOverridePin(e.target.value)}
                                className="h-8 text-xs"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-3 py-2 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total due</span>
                  <span className="font-medium text-foreground">{formatCurrency(remainingDue)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Paid</span>
                  <span className="font-medium text-foreground">{formatCurrency(splitAnalysis.paid)}</span>
                </div>
                <div className="flex justify-between border-t border-border/60 pt-1 text-sm font-semibold">
                  <span>Remaining</span>
                  <span
                    className={cn(
                      splitAnalysis.remaining === 0 ? "text-success" : "text-warning",
                    )}
                  >
                    {formatCurrency(splitAnalysis.remaining)}
                  </span>
                </div>
                {splitAnalysis.remaining < 0 && (
                  <p className="text-[11px] text-destructive">
                    Paid total exceeds bill due. Use Cash received on a Cash line for change.
                  </p>
                )}
              </div>
            </div>
          )}

          {remainingDue > 0 && partPaymentMode && (
            <div className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">Part payment</span>
                <button
                  type="button"
                  onClick={() => {
                    setPayMode("SINGLE");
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

          {remainingDue > 0 && payMode === "SINGLE" && alreadyPaid && (
            <div className="flex flex-col gap-2 rounded-xl border border-border bg-secondary/20 p-3.5">
              <p className="text-xs text-muted-foreground">
                Customer paid earlier — full {formatCurrency(remainingDue)} will be recorded under {formatPaymentMethodLabel(method)} without cash drawer change.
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

          {remainingDue > 0 && payMode === "SINGLE" && !alreadyPaid && method === "CASH" && (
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

          {remainingDue > 0 && payMode === "SINGLE" && !alreadyPaid && (method === "CARD" || method === "UPI") && (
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

          {payMode === "SINGLE" && method === "UPI" && !alreadyPaid && remainingDue > 0 && (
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
                      setPayMode("PART");
                      setPartAmountText(String(round2(remainingDue / split)));
                    }}
                  >
                    Take 1 share as part payment
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* 4. Buttons, then the big Print bill button */}
          <div className="mt-auto flex flex-col gap-2.5 border-t border-border pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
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

            <Button
              className="h-12 w-full text-base font-semibold"
              disabled={payNow ? !canCompletePayment : !branchId || printUsb.isPending}
              onClick={payNow ? handleCheckout : () => void handlePrintUnpaidThenDone()}
            >
              <Printer className="me-2 h-4 w-4" />
              {completeButtonText}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
