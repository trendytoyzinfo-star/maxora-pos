"use client";

import { useState } from "react";
import { ChevronRight, Tag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Customer } from "@/hooks/use-customers";
import { lookupGiftCard } from "@/hooks/use-gift-cards";
import type { BillPreview } from "@/hooks/use-orders";
import { api, ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { round2 } from "@/lib/pricing-preview";

export interface DiscountOfferState {
  discountMode: "PERCENT" | "FLAT";
  discountValue: string;
  discountReason: string;
  pointsToRedeem: string;
  couponInput: string;
  appliedCoupon: string;
  couponPending: boolean;
  couponMessage: string;
  giftCardCode: string;
  giftCardBalance: number | null;
}

export function createInitialDiscountOfferState(): DiscountOfferState {
  return {
    discountMode: "PERCENT",
    discountValue: "0",
    discountReason: "",
    pointsToRedeem: "0",
    couponInput: "",
    appliedCoupon: "",
    couponPending: false,
    couponMessage: "",
    giftCardCode: "",
    giftCardBalance: null,
  };
}

export function DiscountDialog({
  offers,
  onOffersChange,
  branchId,
  orderId,
  customer,
  billTotalNow,
  discountAmount,
  loyaltyDiscountAmount = 0,
  paymentPanel = false,
  canDiscount,
  locked,
  requireDiscountReason,
}: {
  offers: DiscountOfferState;
  onOffersChange: (update: (current: DiscountOfferState) => DiscountOfferState) => void;
  branchId: string | null;
  orderId?: string | null;
  customer: Customer | null;
  billTotalNow: number;
  discountAmount?: number;
  loyaltyDiscountAmount?: number;
  paymentPanel?: boolean;
  canDiscount: boolean;
  locked: boolean;
  requireDiscountReason: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("discount");
  const [giftCardMessage, setGiftCardMessage] = useState("");
  const [checkingGiftCard, setCheckingGiftCard] = useState(false);
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const [reasonError, setReasonError] = useState("");

  const estimate = offers.discountMode === "PERCENT"
    ? billTotalNow * Math.min(Number(offers.discountValue) || 0, 100) / 100
    : Number(offers.discountValue) || 0;
  const savings = discountAmount === undefined
    ? round2(Math.min(Math.max(estimate, 0), billTotalNow))
    : round2(discountAmount + loyaltyDiscountAmount);
  const summary = savings > 0
    ? `− ${formatCurrency(savings)}`
    : offers.appliedCoupon
      ? offers.appliedCoupon
      : offers.couponPending
        ? "Coupon pending"
        : "None applied";

  const setOffer = (patch: Partial<DiscountOfferState>) =>
    onOffersChange((current) => ({ ...current, ...patch }));

  const applyCoupon = async () => {
    const code = offers.couponInput.trim();
    if (!code || !canDiscount || locked) return;
    setCheckingCoupon(true);
    setOffer({ couponMessage: "" });
    try {
      if (!orderId) {
        setOffer({
          couponInput: code,
          appliedCoupon: "",
          couponPending: true,
          couponMessage: "Coupon will be checked after the order is sent.",
        });
        return;
      }
      const preview = await api.post<BillPreview>(
        `/orders/${orderId}/bill-preview?branchId=${branchId}`,
        { couponCode: code },
      );
      setOffer({
        appliedCoupon: code,
        couponPending: false,
        couponMessage: `${code} applied: − ${formatCurrency(preview.discountAmount)}`,
      });
    } catch (err) {
      setOffer({
        appliedCoupon: "",
        couponPending: false,
        couponMessage: err instanceof ApiError ? err.message : "Could not apply coupon",
      });
    } finally {
      setCheckingCoupon(false);
    }
  };

  const checkGiftCard = async () => {
    if (!branchId || !offers.giftCardCode.trim() || locked) return;
    setCheckingGiftCard(true);
    setGiftCardMessage("");
    try {
      const card = await lookupGiftCard(branchId, offers.giftCardCode.trim());
      if (!card) {
        setOffer({ giftCardBalance: null });
        setGiftCardMessage("No gift card found with that code");
      } else {
        setOffer({ giftCardBalance: Number(card.balance) });
        setGiftCardMessage(`Balance on card: ${formatCurrency(Number(card.balance))}`);
      }
    } catch (err) {
      setOffer({ giftCardBalance: null });
      setGiftCardMessage(err instanceof ApiError ? err.message : "Could not check gift card");
    } finally {
      setCheckingGiftCard(false);
    }
  };

  const closeWithApply = () => {
    setReasonError("");
    if (
      tab === "discount" &&
      canDiscount &&
      !locked &&
      Number(offers.discountValue) > 0 &&
      requireDiscountReason &&
      !offers.discountReason.trim()
    ) {
      setReasonError("Enter a reason for this discount.");
      return;
    }
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button type="button" variant="outline" className="h-11 w-full justify-between border-primary/40">
            <span className="flex min-w-0 items-center gap-2">
              <Tag className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate">Discount &amp; offers</span>
            </span>
            <span className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
              {summary}
              {paymentPanel && <span className="ml-1 font-medium text-primary">Change</span>}
              <ChevronRight className="h-4 w-4" />
            </span>
          </Button>
        }
      />
      <DialogContent className="max-h-[calc(100dvh-1rem)] max-w-lg gap-0 overflow-y-auto p-0 sm:max-h-[calc(100dvh-2rem)]">
        <DialogHeader className="px-5 pt-5">
          <DialogTitle>Discount &amp; offers</DialogTitle>
          <p className="text-sm text-muted-foreground">Bill total now: {formatCurrency(billTotalNow)}</p>
        </DialogHeader>

        <Tabs value={tab} onValueChange={setTab} className="gap-4 px-5 py-4">
          <TabsList className="grid h-11 w-full grid-cols-4">
            <TabsTrigger value="discount">Discount</TabsTrigger>
            <TabsTrigger value="coupon">Coupon</TabsTrigger>
            <TabsTrigger value="gift-card">Gift card</TabsTrigger>
            <TabsTrigger value="points">Points</TabsTrigger>
          </TabsList>

          <TabsContent value="discount" className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label>Discount type</Label>
              <div role="group" aria-label="Discount type" className="grid w-full max-w-xs grid-cols-2 overflow-hidden rounded-lg border border-border">
                {(["PERCENT", "FLAT"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={offers.discountMode === mode}
                    disabled={locked || !canDiscount}
                    onClick={() => {
                      setOffer({ discountMode: mode, discountValue: "0" });
                      setReasonError("");
                    }}
                    className={`h-10 font-medium transition-colors disabled:opacity-50 ${offers.discountMode === mode ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary"}`}
                  >
                    {mode === "PERCENT" ? "%" : "₹ Cash"}
                  </button>
                ))}
              </div>
              {!canDiscount && <p className="text-xs text-muted-foreground">Your role cannot apply discounts.</p>}
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="offer-discount-value">Discount value</Label>
              <Input
                id="offer-discount-value"
                type="number"
                min="0"
                max={offers.discountMode === "PERCENT" ? 100 : undefined}
                inputMode="decimal"
                className="h-11"
                value={offers.discountValue}
                disabled={locked || !canDiscount}
                onChange={(event) => {
                  setOffer({ discountValue: event.target.value });
                  setReasonError("");
                }}
              />
              {canDiscount && !locked && (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Discount presets">
                  {(offers.discountMode === "PERCENT" ? [5, 10, 15, 20] : [10, 20, 50, 100]).map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setOffer({ discountValue: String(value) })}
                      className="min-h-9 rounded-full border border-border px-3 text-xs text-muted-foreground transition-colors hover:bg-secondary"
                    >
                      {offers.discountMode === "PERCENT" ? `${value}%` : `₹${value}`}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="offer-discount-reason">
                Reason for discount{requireDiscountReason && Number(offers.discountValue) > 0 ? " (required)" : ""}
              </Label>
              <Input
                id="offer-discount-reason"
                placeholder="e.g. regular customer"
                maxLength={200}
                className="h-11"
                value={offers.discountReason}
                disabled={locked || !canDiscount}
                onChange={(event) => {
                  setOffer({ discountReason: event.target.value });
                  setReasonError("");
                }}
              />
              {reasonError && <p role="alert" className="text-xs text-destructive">{reasonError}</p>}
            </div>

            <div className="flex items-center justify-between rounded-lg bg-secondary/60 px-3 py-3">
              <span className="text-sm text-muted-foreground">You save</span>
              <span className="font-semibold tabular-nums text-success">− {formatCurrency(savings)}</span>
            </div>
          </TabsContent>

          <TabsContent value="coupon" className="flex flex-col gap-2">
            <Label htmlFor="offer-coupon">Coupon code (optional)</Label>
            <div className="flex gap-2">
              <Input
                id="offer-coupon"
                className="h-11 min-w-0"
                value={offers.couponInput}
                disabled={locked || !canDiscount}
                onChange={(event) => setOffer({ couponInput: event.target.value, couponMessage: "" })}
                placeholder="e.g. SAVE10"
              />
              <Button type="button" variant="outline" className="h-11" disabled={!offers.couponInput.trim() || locked || !canDiscount || checkingCoupon} onClick={() => void applyCoupon()}>
                {checkingCoupon ? "…" : "Apply"}
              </Button>
            </div>
            {!canDiscount && <p className="text-xs text-muted-foreground">Your role cannot apply discounts.</p>}
            {offers.couponMessage && (
              <p role="status" className={`text-sm ${offers.appliedCoupon ? "text-success" : offers.couponPending ? "text-muted-foreground" : "text-destructive"}`}>
                {offers.couponMessage}
              </p>
            )}
          </TabsContent>

          <TabsContent value="gift-card" className="flex flex-col gap-2">
            <Label htmlFor="offer-gift-card">Gift card code (optional)</Label>
            <div className="flex gap-2">
              <Input
                id="offer-gift-card"
                className="h-11 min-w-0"
                value={offers.giftCardCode}
                disabled={locked}
                onChange={(event) => {
                  setOffer({ giftCardCode: event.target.value, giftCardBalance: null });
                  setGiftCardMessage("");
                }}
                placeholder="e.g. 8A7B629E8EEA"
              />
              <Button type="button" variant="outline" className="h-11" disabled={!offers.giftCardCode.trim() || locked || checkingGiftCard} onClick={() => void checkGiftCard()}>
                {checkingGiftCard ? "…" : "Check"}
              </Button>
            </div>
            {giftCardMessage && (
              <p role="status" className={`text-sm ${offers.giftCardBalance !== null ? "text-success" : "text-destructive"}`}>
                {giftCardMessage}
              </p>
            )}
          </TabsContent>

          <TabsContent value="points" className="flex flex-col gap-2">
            <Label htmlFor="offer-points">Redeem loyalty points (customer has {customer?.loyaltyPoints ?? 0})</Label>
            <Input
              id="offer-points"
              type="number"
              min="0"
              max={customer?.loyaltyPoints ?? 0}
              className="h-11"
              value={offers.pointsToRedeem}
              disabled={!customer || !customer.loyaltyPoints || locked}
              onChange={(event) => setOffer({ pointsToRedeem: event.target.value })}
            />
            {!customer && <p className="text-xs text-muted-foreground">Choose a customer before redeeming points.</p>}
            {customer && !customer.loyaltyPoints && <p className="text-xs text-muted-foreground">This customer has no loyalty points available.</p>}
          </TabsContent>
        </Tabs>

        <DialogFooter className="sticky bottom-0 grid grid-cols-2 border-border bg-card sm:grid-cols-2">
          <Button type="button" variant="outline" className="h-11" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="button" className="h-11" onClick={closeWithApply}>
            {tab === "discount" ? "Apply discount" : "Done"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
