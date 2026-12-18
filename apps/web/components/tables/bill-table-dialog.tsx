"use client";

import { CheckoutPanel } from "@/components/pos/checkout-panel";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useOpenOrdersForTable } from "@/hooks/use-orders";
import {
  createInitialDiscountOfferState,
  type DiscountOfferState,
} from "@/components/pos/discount-dialog";
import type { RestaurantTable } from "@/hooks/use-tables";
import { useState } from "react";

export function BillTableDialog({
  branchId,
  table,
  open,
  onOpenChange,
}: {
  branchId: string | null;
  table: RestaurantTable;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: orders, isLoading } = useOpenOrdersForTable(branchId, open ? table.id : null);
  const order = orders?.[0];
  const [offers, setOffers] = useState<DiscountOfferState>(
    createInitialDiscountOfferState,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Bill {table.name ?? `Table ${table.number}`}</DialogTitle>
        </DialogHeader>

        {isLoading ? (
          <Skeleton className="h-64 rounded-xl" />
        ) : !order ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No open order found for this table.
          </p>
        ) : (
          <CheckoutPanel
            order={order}
            branchId={branchId}
            orderType="DINE_IN"
            offers={offers}
            onOffersChange={setOffers}
            initialCustomer={order.customer}
            onAddMore={() => onOpenChange(false)}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
