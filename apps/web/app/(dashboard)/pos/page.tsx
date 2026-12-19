"use client";

import { ChevronLeft, MonitorSmartphone, ShoppingCart } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { BranchNotice } from "@/components/layout/branch-notice";
import { cartLineKey, portionText, type CartLine, type Portion } from "@/components/pos/cart-line";
import { CartPanel, type DeliveryDetails, type PosOrderType } from "@/components/pos/cart-panel";
import { CheckoutPanel, type CheckoutIntent } from "@/components/pos/checkout-panel";
import {
  createInitialDiscountOfferState,
  type DiscountOfferState,
} from "@/components/pos/discount-dialog";
import { HoldOrdersButton } from "@/components/pos/hold-orders-drawer";
import { KitchenProgressWidget } from "@/components/pos/kitchen-progress-widget";
import { ModifierPickerDialog } from "@/components/pos/modifier-picker-dialog";
import { PosTablePicker } from "@/components/pos/pos-table-picker";
import { ProductGrid } from "@/components/pos/product-grid";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusNote, useNoteToast } from "@/components/ui/status-note";
import { useBranch } from "@/hooks/use-branch";
import type { MenuItem } from "@/hooks/use-menu";
import {
  useAddOrderItems,
  useCreateOrder,
  useOpenOrdersForTable,
  type CreatedOrder,
  type OpenOrder,
} from "@/hooks/use-orders";
import { useFloors, type RestaurantTable } from "@/hooks/use-tables";
import { ApiError } from "@/lib/api";
import { publishDisplay } from "@/lib/customer-display";
import { formatCurrency } from "@/lib/format";
import { clearDraft, switchTableDraft, type Drafts } from "@/lib/pos-drafts";
import { cn } from "@/lib/utils";

export default function PosPage() {
  return (
    <Suspense fallback={null}>
      <PosPageInner />
    </Suspense>
  );
}

function normalizePosType(t: string): PosOrderType {
  if (t === "DINE_IN" || t === "DELIVERY" || t === "TAKEAWAY") return t;
  return "TAKEAWAY";
}

function PosPageInner() {
  const { branchId, isLoading: branchLoading } = useBranch();
  const { note, clear: clearNote, toast } = useNoteToast();
  const floorsQuery = useFloors(branchId);
  const floors = floorsQuery.data;
  const tables = floors?.flatMap((f) => f.tables) ?? [];
  const preselectedTableId = useSearchParams().get("tableId") ?? "";

  const [lines, setLines] = useState<CartLine[]>([]);
  const [orderType, setOrderType] = useState<PosOrderType>(preselectedTableId ? "DINE_IN" : "TAKEAWAY");
  const [delivery, setDelivery] = useState<DeliveryDetails>({ address: "", pincode: "", phone: "" });
  const [tableId, setTableIdRaw] = useState(preselectedTableId);
  const [drafts, setDrafts] = useState<Drafts<CartLine>>({});
  const setTableId = (next: string) => {
    if (next === tableId) return;
    const r = switchTableDraft(drafts, tableId, next, lines);
    setDrafts(r.drafts);
    setLines(r.lines);
    setSelectedBillId(null);
    setHeldOrderTarget(null);
    setTableIdRaw(next);
  };
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  // Non-table order (or specific order) loaded from Hold Orders -> "Add items"
  const [heldOrderTarget, setHeldOrderTarget] = useState<OpenOrder | null>(null);
  const [pickerItem, setPickerItem] = useState<MenuItem | null>(null);
  const [activeOrder, setActiveOrder] = useState<CreatedOrder | null>(null);
  const [activeCustomer, setActiveCustomer] = useState<OpenOrder["customer"]>(null);
  const [checkoutIntent, setCheckoutIntent] = useState<CheckoutIntent | null>(null);

  const [seenPreselected, setSeenPreselected] = useState(preselectedTableId);
  if (preselectedTableId !== seenPreselected) {
    setSeenPreselected(preselectedTableId);
    if (preselectedTableId && !activeOrder) {
      setOrderType("DINE_IN");
      setTableId(preselectedTableId);
    }
  }

  const [cartOpen, setCartOpen] = useState(false);
  const [offers, setOffers] = useState<DiscountOfferState>(createInitialDiscountOfferState);
  const submitInProgress = useRef(false);

  useEffect(() => {
    if (activeOrder) return;
    publishDisplay(
      lines.length === 0
        ? { kind: "idle" }
        : {
            kind: "cart",
            lines: lines.map((l) => ({
              name: l.modifierLabel ? `${l.name} (${l.modifierLabel})` : l.name,
              quantity: l.quantity,
              total: l.unitPrice * l.quantity,
            })),
            subtotal: lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0),
          },
    );
  }, [lines, activeOrder]);

  const createOrder = useCreateOrder(branchId);
  const addOrderItems = useAddOrderItems(branchId);
  const openBillsQuery = useOpenOrdersForTable(
    branchId,
    orderType === "DINE_IN" ? tableId || null : null,
  );
  const existingOrders = openBillsQuery.data;
  const checkingTable =
    orderType === "DINE_IN" && !!tableId && (openBillsQuery.isPending || openBillsQuery.isFetching);
  const existingTableOrder =
    existingOrders?.find((o) => o.id === selectedBillId) ?? existingOrders?.[0];
  const existingOrder = heldOrderTarget ?? existingTableOrder;

  const addLine = (
    menuItemId: string,
    name: string,
    unitPrice: number,
    modifierIds: string[],
    modifierLabel: string,
    portion?: Portion,
  ) => {
    const key = cartLineKey(menuItemId, modifierIds, portion);
    setLines((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [...prev, { key, menuItemId, name, unitPrice, quantity: 1, modifierIds, modifierLabel, portion }];
    });
  };

  const handleSelect = (item: MenuItem) => {
    if (item.modifierGroups.length > 0 || item.halfPrice != null) {
      setPickerItem(item);
      return;
    }
    addLine(item.id, item.name, Number(item.price), [], "");
  };

  const handleModifierConfirm = (modifierIds: string[], modifierLabel: string, portion?: Portion) => {
    if (!pickerItem) return;
    const modifierTotal = modifierIds.reduce((sum, id) => {
      const mod = pickerItem.modifierGroups
        .flatMap((g) => g.modifierGroup.modifiers)
        .find((m) => m.id === id);
      return sum + (mod ? Number(mod.priceAdjustment) : 0);
    }, 0);
    const base =
      portion?.customPrice ??
      (portion?.kind === "HALF" ? Number(pickerItem.halfPrice) : Number(pickerItem.price));
    addLine(
      pickerItem.id,
      portion ? `${pickerItem.name} (${portionText(portion)})` : pickerItem.name,
      base + modifierTotal,
      modifierIds,
      modifierLabel,
      portion,
    );
  };

  const updateQuantity = (key: string, delta: number) => {
    setLines((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
  };

  const removeLine = (key: string) => setLines((prev) => prev.filter((l) => l.key !== key));

  // Creates or updates the order (not sent to the kitchen yet), then opens the bill screen
  // with the action the cashier tapped (Print bill, Send to kitchen, ...).
  const handleSubmit = (intent?: CheckoutIntent) => {
    if (checkingTable || submitInProgress.current) return;
    submitInProgress.current = true;
    const sentTableId = tableId;
    const items = lines.map((l) => ({
      menuItemId: l.menuItemId,
      quantity: l.quantity,
      modifierIds: l.modifierIds,
      ...(l.portion
        ? {
            portion: l.portion.kind,
            customPrice: l.portion.customPrice,
            ...(l.portion.kind === "CUSTOM" ? { customLabel: l.portion.customLabel } : {}),
          }
        : {}),
    }));

    if (existingOrder) {
      addOrderItems.mutate(
        { orderId: existingOrder.id, dto: { items, sendToKitchen: false } },
        {
          onSuccess: (order) => {
            submitInProgress.current = false;
            setDrafts((d) => clearDraft(d, sentTableId));
            setHeldOrderTarget(null);
            setActiveCustomer(existingOrder.customer ?? activeCustomer);
            setCheckoutIntent(intent ?? null);
            setActiveOrder(order);
            setLines([]);
            setCartOpen(true);
          },
          onError: (err) => {
            submitInProgress.current = false;
            toast.error(err instanceof ApiError ? err.message : "Could not add items");
          },
        },
      );
      return;
    }

    createOrder.mutate(
      {
        type: orderType,
        tableId: orderType === "DINE_IN" ? tableId : undefined,
        customerId: activeCustomer?.id,
        sendToKitchen: false,
        ...(orderType === "DELIVERY" ? { delivery } : {}),
        items,
      },
      {
        onSuccess: (order) => {
          submitInProgress.current = false;
          setDrafts((d) => clearDraft(d, sentTableId));
          setCheckoutIntent(intent ?? null);
          setActiveOrder(order);
          setLines([]);
          setCartOpen(true);
        },
        onError: (err) => {
          submitInProgress.current = false;
          toast.error(err instanceof ApiError ? err.message : "Could not create order");
        },
      },
    );
  };

  const viewExistingOrder = (intent?: CheckoutIntent) => {
    if (existingOrder) {
      setCheckoutIntent(intent ?? null);
      setActiveCustomer(existingOrder.customer);
      setActiveOrder(existingOrder);
      setHeldOrderTarget(null);
      setCartOpen(true);
    }
  };

  // One tap on the cart panel's payment area (Print bill, Send to kitchen, ...).
  const handleCartAction = (intent: CheckoutIntent) => {
    if (lines.length === 0 && existingOrder) {
      viewExistingOrder(intent);
      return;
    }
    handleSubmit(intent);
  };

  const handleHoldAddItems = (order: OpenOrder) => {
    submitInProgress.current = false;
    setActiveOrder(null);
    setLines([]);
    setOffers(createInitialDiscountOfferState());
    const nextType = normalizePosType(order.type);
    setOrderType(nextType);
    setActiveCustomer(order.customer ?? null);
    if (nextType === "DINE_IN" && order.tableId) {
      setHeldOrderTarget(null);
      setTableIdRaw(order.tableId);
      setSelectedBillId(order.id);
    } else {
      setTableIdRaw("");
      setSelectedBillId(null);
      setHeldOrderTarget(order);
    }
    setCartOpen(false);
  };

  const handleHoldBillAndPay = (order: OpenOrder) => {
    submitInProgress.current = false;
    setCheckoutIntent(null);
    setLines([]);
    setOffers(createInitialDiscountOfferState());
    setHeldOrderTarget(null);
    setOrderType(normalizePosType(order.type));
    setTableIdRaw(order.tableId ?? "");
    setSelectedBillId(order.id);
    setActiveCustomer(order.customer ?? null);
    setActiveOrder(order);
    setCartOpen(true);
  };

  const backToOrder = () => {
    if (!activeOrder) return;
    submitInProgress.current = false;
    const targetAsOpen: OpenOrder = {
      id: activeOrder.id,
      orderNumber: activeOrder.orderNumber,
      type: orderType,
      tableId: orderType === "DINE_IN" ? tableId || null : null,
      subtotal: activeOrder.subtotal,
      taxAmount: activeOrder.taxAmount,
      discountAmount: activeOrder.discountAmount,
      tipAmount: activeOrder.tipAmount,
      loyaltyPointsRedeemed: activeOrder.loyaltyPointsRedeemed,
      loyaltyDiscountAmount: activeOrder.loyaltyDiscountAmount,
      totalAmount: activeOrder.totalAmount,
      status: activeOrder.status,
      customer: activeCustomer ?? null,
    };
    setCheckoutIntent(null);
    setActiveOrder(null);
    setLines([]);
    setCartOpen(false);
    if (orderType === "DINE_IN" && tableId) {
      setSelectedBillId(activeOrder.id);
      setHeldOrderTarget(null);
    } else {
      setHeldOrderTarget(targetAsOpen);
    }
  };

  const resetForNewOrder = () => {
    submitInProgress.current = false;
    setCheckoutIntent(null);
    setActiveOrder(null);
    setHeldOrderTarget(null);
    setCartOpen(false);
    setOffers(createInitialDiscountOfferState());
    setLines([]);
    setSelectedBillId(null);
    setTableIdRaw("");
    setActiveCustomer(null);
    setDelivery({ address: "", pincode: "", phone: "" });
  };

  const handleTablePick = (table: RestaurantTable) => setTableId(table.id);
  const showTablePicker =
    orderType === "DINE_IN" && !tableId && !activeOrder && !heldOrderTarget;

  return (
    <div className="flex h-[calc(100dvh-10rem)] flex-col gap-4 lg:h-[calc(100dvh-8rem)]">
      <StatusNote note={note} onClear={clearNote} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <KitchenProgressWidget branchId={branchId} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <HoldOrdersButton
            branchId={branchId}
            activeOrderId={activeOrder?.id ?? null}
            onAddItems={handleHoldAddItems}
            onBillAndPay={handleHoldBillAndPay}
          />
          <a
            href="/customer-display"
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            title="Opens the customer-facing screen in a new window — drag it to the second monitor"
          >
            <MonitorSmartphone className="h-3.5 w-3.5" />
            Customer display
          </a>
        </div>
      </div>

      <BranchNotice />

      {activeOrder ? (
        <div className="min-h-0 flex-1">
          <CheckoutPanel
            key={activeOrder.id}
            order={activeOrder}
            intent={checkoutIntent ?? undefined}
            branchId={branchId}
            orderType={orderType}
            offers={offers}
            onOffersChange={setOffers}
            initialCustomer={activeCustomer}
            onAddMore={backToOrder}
            onDone={resetForNewOrder}
            onNotify={(kind, msg) => toast[kind](msg)}
          />
        </div>
      ) : showTablePicker ? (
        <Card className="flex-1 overflow-hidden p-5">
          <PosTablePicker
            floors={floors ?? []}
            onSelect={handleTablePick}
            isLoading={floorsQuery.isLoading || branchLoading}
            error={floorsQuery.isError ? floorsQuery.error : null}
            onRetry={() => void floorsQuery.refetch()}
            retrying={floorsQuery.isFetching}
          />
        </Card>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(460px,46%)]">
          <div className="flex min-h-0 min-w-0 flex-col gap-3">
            <Card className="min-h-0 flex-1 overflow-hidden p-3 sm:p-5">
              <ProductGrid branchId={branchId} onSelect={handleSelect} />
            </Card>
          </div>

          <Card
            className={cn(
              "min-h-0 min-w-0 overflow-hidden p-5",
              cartOpen
                ? "max-lg:fixed max-lg:inset-0 max-lg:z-40 max-lg:rounded-none max-lg:p-4 max-lg:pt-[max(1rem,env(safe-area-inset-top))] max-lg:pb-[max(1rem,env(safe-area-inset-bottom))]"
                : "max-lg:hidden",
            )}
          >
            <button
              type="button"
              onClick={() => setCartOpen(false)}
              className="mb-3 -ms-1 flex items-center gap-1 text-sm font-medium text-muted-foreground lg:hidden"
            >
              <ChevronLeft className="h-4 w-4" />
              Back to menu
            </button>
            <CartPanel
              lines={lines}
              orderType={orderType}
              onOrderTypeChange={(next) => {
                setHeldOrderTarget(null);
                setOrderType(next);
              }}
              tables={tables}
              tableId={tableId}
              onTableChange={setTableId}
              onIncrement={(key) => updateQuantity(key, 1)}
              onDecrement={(key) => updateQuantity(key, -1)}
              onRemove={removeLine}
              onAction={handleCartAction}
              isSubmitting={createOrder.isPending || addOrderItems.isPending}
              existingOrderNumber={existingOrder?.orderNumber}
              existingOrderTotal={existingOrder ? Number(existingOrder.totalAmount) : undefined}
              existingOrderItemCount={existingOrder?.items?.reduce((s, i) => s + i.quantity, 0)}
              onViewExistingOrder={existingOrder ? () => viewExistingOrder() : undefined}
              onClearTargetOrder={
                heldOrderTarget
                  ? () => {
                      setHeldOrderTarget(null);
                      setLines([]);
                    }
                  : undefined
              }
              openBills={existingOrders?.map((o) => ({ id: o.id, orderNumber: o.orderNumber }))}
              selectedBillId={existingOrder?.id ?? null}
              onSelectBill={setSelectedBillId}
              checkingTable={checkingTable}
              delivery={delivery}
              onDeliveryChange={setDelivery}
              branchId={branchId}
              customer={activeCustomer}
              onCustomerChange={setActiveCustomer}
              offers={offers}
              onOffersChange={setOffers}
            />
          </Card>
        </div>
      )}

      {!showTablePicker && !cartOpen && !activeOrder && (lines.length > 0 || existingOrder) && (
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 flex h-14 items-center justify-between rounded-2xl bg-primary px-4 text-primary-foreground shadow-lg active:scale-[0.98] lg:hidden"
          style={{ backgroundImage: "var(--gradient-primary)" }}
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            <ShoppingCart className="h-5 w-5" />
            {lines.length > 0
              ? `View cart · ${lines.reduce((n, l) => n + l.quantity, 0)} items`
              : `Open bill #${existingOrder?.orderNumber} — view`}
          </span>
          {lines.length > 0 && (
            <span className="text-sm font-semibold tabular-nums">
              {formatCurrency(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0))}
            </span>
          )}
        </button>
      )}

      <ModifierPickerDialog
        item={pickerItem}
        open={!!pickerItem}
        onOpenChange={(open) => !open && setPickerItem(null)}
        onConfirm={handleModifierConfirm}
        allowCustom
      />
    </div>
  );
}
