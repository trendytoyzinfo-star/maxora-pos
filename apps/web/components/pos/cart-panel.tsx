"use client";

import { Minus, Plus, ReceiptText, ShoppingCart, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { CartLine } from "@/components/pos/cart-line";
import { CustomerPicker } from "@/components/pos/customer-picker";
import { SavedAddressPicker } from "@/components/pos/saved-address-picker";
import { DiscountDialog, type DiscountOfferState } from "@/components/pos/discount-dialog";
import type { Customer } from "@/hooks/use-customers";
import type { RestaurantTable } from "@/hooks/use-tables";
import { hasPermission, useCurrentUser } from "@/hooks/use-auth";
import { useDisplaySettings } from "@/hooks/use-settings";
import { formatCurrency } from "@/lib/format";
import { round2, subtotalOf } from "@/lib/pricing-preview";

export type PosOrderType = "DINE_IN" | "TAKEAWAY" | "DELIVERY";
export interface DeliveryDetails {
  address: string;
  pincode: string;
  phone: string;
}

export function CartPanel({
  lines,
  orderType,
  onOrderTypeChange,
  tables,
  tableId,
  onTableChange,
  onIncrement,
  onDecrement,
  onRemove,
  onSubmit,
  isSubmitting,
  existingOrderNumber,
  existingOrderTotal,
  existingOrderItemCount,
  onViewExistingOrder,
  onClearTargetOrder,
  openBills,
  selectedBillId,
  onSelectBill,
  checkingTable = false,
  delivery,
  onDeliveryChange,
  scheduledFor,
  onScheduledForChange,
  branchId = null,
  customer,
  onCustomerChange,
  offers,
  onOffersChange,
}: {
  lines: CartLine[];
  orderType: PosOrderType;
  onOrderTypeChange: (type: PosOrderType) => void;
  tables: RestaurantTable[];
  tableId: string;
  onTableChange: (id: string) => void;
  onIncrement: (key: string) => void;
  onDecrement: (key: string) => void;
  onRemove: (key: string) => void;
  onSubmit: () => void;
  isSubmitting: boolean;
  existingOrderNumber?: string;
  existingOrderTotal?: number;
  existingOrderItemCount?: number;
  onViewExistingOrder?: () => void;
  onClearTargetOrder?: () => void;
  /** All unpaid bills on the selected table (more than one is possible). */
  openBills?: { id: string; orderNumber: string }[];
  selectedBillId?: string | null;
  onSelectBill?: (id: string) => void;
  /** The table's open bills are still loading - creating now could start a duplicate bill. */
  checkingTable?: boolean;
  delivery: DeliveryDetails;
  onDeliveryChange: (d: DeliveryDetails) => void;
  scheduledFor: string;
  onScheduledForChange: (v: string) => void;
  branchId?: string | null;
  customer: Customer | null;
  onCustomerChange: (customer: Customer | null) => void;
  offers: DiscountOfferState;
  onOffersChange: (update: (current: DiscountOfferState) => DiscountOfferState) => void;
}) {
  const subtotal = subtotalOf(lines.map((l) => l.unitPrice * l.quantity));
  const combinedSubtotal = round2(subtotal + (existingOrderTotal ?? 0));
  const manualDiscount =
    offers.discountMode === "PERCENT"
      ? round2((combinedSubtotal * Math.min(Number(offers.discountValue) || 0, 100)) / 100)
      : round2(Math.min(Number(offers.discountValue) || 0, combinedSubtotal));
  const proceedTotal = round2(Math.max(combinedSubtotal - manualDiscount, 0));

  const { data: me } = useCurrentUser();
  const { data: settings } = useDisplaySettings(branchId);
  const canDiscount = hasPermission(me?.user, "discounts.apply");
  const deliveryReady =
    orderType !== "DELIVERY" ||
    (delivery.address.trim().length >= 5 && delivery.pincode.trim().length >= 3 && delivery.phone.trim().length >= 6);
  const canProceed =
    (lines.length > 0 || (!!existingOrderNumber && !!onViewExistingOrder)) &&
    (orderType !== "DINE_IN" || !!tableId || !!existingOrderNumber) &&
    (lines.length === 0 || deliveryReady) &&
    !isSubmitting &&
    !checkingTable;

  return (
    <div className="flex h-full min-w-0 flex-col gap-3 overflow-x-hidden">
      <Tabs value={orderType} onValueChange={(v) => onOrderTypeChange(v as PosOrderType)}>
        <TabsList className="w-full">
          <TabsTrigger value="TAKEAWAY" className="flex-1">
            Takeaway
          </TabsTrigger>
          <TabsTrigger value="DINE_IN" className="flex-1">
            Dine-in
          </TabsTrigger>
          <TabsTrigger value="DELIVERY" className="flex-1">
            Delivery
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <CustomerPicker branchId={branchId} customer={customer} onSelect={onCustomerChange} />

      {orderType === "DINE_IN" && (
        <Select value={tableId} onValueChange={(v) => onTableChange(v ?? "")}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Select table">
              {(value: string | null) => {
                const t = tables.find((table) => table.id === value);
                if (!t) return "Select table";
                return `${t.name ?? `Table ${t.number}`}${t.status === "OCCUPIED" ? " (occupied)" : ""}`;
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {tables.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name ?? `Table ${t.number}`} {t.status === "OCCUPIED" ? "(occupied)" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {orderType === "DELIVERY" && (
        <div className="flex flex-col gap-2">
          <Input
            placeholder="Delivery address"
            value={delivery.address}
            onChange={(e) => onDeliveryChange({ ...delivery, address: e.target.value })}
          />
          <SavedAddressPicker
            branchId={branchId}
            phone={delivery.phone}
            onPick={(address, pincode) => onDeliveryChange({ ...delivery, address, pincode })}
          />
          <div className="grid grid-cols-2 gap-2">
            <Input
              placeholder="Pincode"
              inputMode="numeric"
              value={delivery.pincode}
              onChange={(e) => onDeliveryChange({ ...delivery, pincode: e.target.value })}
            />
            <Input
              placeholder="Phone"
              inputMode="tel"
              value={delivery.phone}
              onChange={(e) => onDeliveryChange({ ...delivery, phone: e.target.value })}
            />
          </div>
        </div>
      )}

      {orderType !== "DINE_IN" && !existingOrderNumber && (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Schedule for later (optional)
          <Input
            type="datetime-local"
            value={scheduledFor}
            onChange={(e) => onScheduledForChange(e.target.value)}
          />
        </label>
      )}

      {checkingTable && (
        <p role="status" className="rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
          Checking this table&apos;s open bills…
        </p>
      )}
      {openBills && openBills.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" role="group" aria-label="Open bills on this table">
          <span>{openBills.length} open bills here — add to:</span>
          {openBills.map((b) => (
            <Button
              key={b.id}
              type="button"
              size="sm"
              variant={b.id === selectedBillId ? "default" : "outline"}
              className="h-7 px-2 text-xs"
              aria-pressed={b.id === selectedBillId}
              onClick={() => onSelectBill?.(b.id)}
            >
              #{b.orderNumber}
            </Button>
          ))}
        </div>
      )}
      {existingOrderNumber && (
        <div className="flex items-start justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
          <span>
            Adding to bill{" "}
            <span className="font-semibold text-foreground">#{existingOrderNumber}</span>
            {existingOrderItemCount ? ` (${existingOrderItemCount} existing items · ${formatCurrency(existingOrderTotal ?? 0)})` : ""}
            {lines.length > 0 && " — new items will be appended."}
          </span>
          {onClearTargetOrder && (
            <button
              type="button"
              onClick={onClearTargetOrder}
              aria-label="Stop adding to this bill"
              className="shrink-0 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {lines.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-8 text-center text-muted-foreground">
            <ShoppingCart className="h-8 w-8 opacity-40" />
            <p className="text-sm">
              {existingOrderNumber ? "Tap items on the menu to add them" : "Cart is empty"}
            </p>
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-border">
            {lines.map((line) => (
              <div key={line.key} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">{line.name}</p>
                  {line.modifierLabel && (
                    <p className="text-xs text-muted-foreground">{line.modifierLabel}</p>
                  )}
                  <p className="mt-0.5 text-sm font-medium tabular-nums text-foreground">
                    {formatCurrency(line.unitPrice * line.quantity)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={`Remove one ${line.name}`}
                    onClick={() => onDecrement(line.key)}
                  >
                    <Minus className="h-3 w-3" />
                  </Button>
                  <span className="w-6 text-center text-sm tabular-nums" aria-label="Quantity">
                    {line.quantity}
                  </span>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={`Add one ${line.name}`}
                    onClick={() => onIncrement(line.key)}
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-destructive"
                    aria-label={`Delete ${line.name} from cart`}
                    onClick={() => onRemove(line.key)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-3">
        <DiscountDialog
          offers={offers}
          onOffersChange={onOffersChange}
          branchId={branchId}
          customer={customer}
          billTotalNow={combinedSubtotal}
          canDiscount={canDiscount}
          locked={false}
          requireDiscountReason={settings?.restaurant.requireDiscountReason ?? false}
        />
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Subtotal (incl. tax)</span>
          <span className="font-semibold tabular-nums text-foreground">
            {formatCurrency(combinedSubtotal)}
          </span>
        </div>
        <Button
          className="h-12 w-full text-base font-semibold"
          disabled={!canProceed}
          onClick={() => {
            if (lines.length === 0 && onViewExistingOrder) {
              onViewExistingOrder();
              return;
            }
            onSubmit();
          }}
        >
          {isSubmitting
            ? "Preparing bill…"
            : lines.length === 0 && existingOrderNumber
              ? `Proceed to bill #${existingOrderNumber} · ${formatCurrency(proceedTotal)}`
              : `Proceed to bill · ${formatCurrency(proceedTotal)}`}
        </Button>
        <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <ReceiptText className="h-3.5 w-3.5" aria-hidden />
          Send to kitchen and KOT are on the bill screen
        </p>
      </div>
    </div>
  );
}
