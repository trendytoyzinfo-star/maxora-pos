export type ReportStatus = "live" | "upcoming";

export type ReportCategoryId =
  | "sales"
  | "inventory"
  | "purchase"
  | "financial"
  | "staff"
  | "customer"
  | "tax_payments"
  | "returns_refunds"
  | "forecast_analytics"
  | "masters";

export interface ReportCategoryMeta {
  id: ReportCategoryId;
  label: string;
  labelKey: string;
  icon: string;
}

export interface ReportCatalogItem {
  id: string;
  label: string;
  category: ReportCategoryId;
  status: ReportStatus;
  icon: string;
}

export const REPORT_CATEGORIES: readonly ReportCategoryMeta[] = [
  { id: "sales", label: "Sales Reports", labelKey: "reports.cat.sales", icon: "📊" },
  { id: "inventory", label: "Inventory Management", labelKey: "reports.cat.inventory", icon: "📦" },
  { id: "purchase", label: "Purchase Management", labelKey: "reports.cat.purchase", icon: "🧾" },
  { id: "financial", label: "Financial & Accounting", labelKey: "reports.cat.financial", icon: "💰" },
  { id: "staff", label: "Staff & Employee Reports", labelKey: "reports.cat.staff", icon: "👥" },
  { id: "customer", label: "Customer Reports", labelKey: "reports.cat.customer", icon: "🧑‍🤝‍🧑" },
  { id: "tax_payments", label: "Tax & Payments", labelKey: "reports.cat.taxPayments", icon: "💳" },
  { id: "returns_refunds", label: "Returns & Refunds", labelKey: "reports.cat.returnsRefunds", icon: "↩️" },
  { id: "forecast_analytics", label: "Forecast & Analytics", labelKey: "reports.cat.forecastAnalytics", icon: "📈" },
  { id: "masters", label: "Masters", labelKey: "reports.cat.masters", icon: "🗂️" },
] as const;

/**
 * Single source of truth for all live and upcoming reports shown on /reports.
 * To promote an upcoming report once implemented in backend ReportsService,
 * change its `status` from "upcoming" to "live" and match `id` to the backend key.
 */
export const REPORTS_CATALOG: readonly ReportCatalogItem[] = [
  // --- Sales Reports (10 live, 13 upcoming) ---
  { id: "sales-daily", label: "Daily sales", category: "sales", status: "live", icon: "📅" },
  { id: "transactions", label: "Sales transactions", category: "sales", status: "live", icon: "🧾" },
  { id: "sales-by-item", label: "Sales by item", category: "sales", status: "live", icon: "🍽️" },
  { id: "sales-by-category", label: "Sales by category", category: "sales", status: "live", icon: "🏷️" },
  { id: "popular-items", label: "Popular items", category: "sales", status: "live", icon: "🔥" },
  { id: "slow-movers", label: "Slow movers", category: "sales", status: "live", icon: "🐢" },
  { id: "discounts", label: "Discounts & coupons", category: "sales", status: "live", icon: "🎟️" },
  { id: "table-turnover", label: "Table turnover", category: "sales", status: "live", icon: "🪑" },
  { id: "reservations", label: "Reservations", category: "sales", status: "live", icon: "📖" },
  { id: "delivery", label: "Deliveries", category: "sales", status: "live", icon: "🛵" },

  { id: "sales-comparison", label: "Sales Comparison", category: "sales", status: "upcoming", icon: "⚖️" },
  { id: "brand-wise-sales", label: "Brand-Wise Sales", category: "sales", status: "upcoming", icon: "🏢" },
  { id: "hourly-day-wise", label: "Hourly / Day-wise", category: "sales", status: "upcoming", icon: "🕒" },
  { id: "discount-cancellation", label: "Discount & Cancellation", category: "sales", status: "upcoming", icon: "✖️" },
  { id: "item-summary", label: "Item Summary", category: "sales", status: "upcoming", icon: "📋" },
  { id: "sales-summary", label: "Sales Summary", category: "sales", status: "upcoming", icon: "💹" },
  { id: "order-summary", label: "Order Summary", category: "sales", status: "upcoming", icon: "🛍️" },
  { id: "executive-sales", label: "Executive Sales", category: "sales", status: "upcoming", icon: "💼" },
  { id: "group-summary", label: "Group Summary", category: "sales", status: "upcoming", icon: "🧩" },
  { id: "variation-summary", label: "Variation Summary", category: "sales", status: "upcoming", icon: "🔀" },
  { id: "cover-size-summary", label: "Cover Size Summary", category: "sales", status: "upcoming", icon: "🍽️" },
  { id: "tip-summary", label: "Tip Summary", category: "sales", status: "upcoming", icon: "💵" },
  { id: "counter-summary", label: "Counter Summary", category: "sales", status: "upcoming", icon: "🖥️" },

  // --- Inventory Management (3 live, 15 upcoming) ---
  { id: "waste", label: "Waste", category: "inventory", status: "live", icon: "🗑️" },
  { id: "inventory-valuation", label: "Inventory valuation", category: "inventory", status: "live", icon: "🧮" },
  { id: "food-cost", label: "Food cost & margins", category: "inventory", status: "live", icon: "🥗" },

  { id: "stock-ledger", label: "Stock Ledger", category: "inventory", status: "upcoming", icon: "📒" },
  { id: "reorder-level", label: "Reorder Level", category: "inventory", status: "upcoming", icon: "🔔" },
  { id: "stock-adjustment", label: "Stock Adjustment", category: "inventory", status: "upcoming", icon: "🔧" },
  { id: "inventory-forecast", label: "Inventory Forecast", category: "inventory", status: "upcoming", icon: "🔮" },
  { id: "stock-consumption", label: "Stock Consumption", category: "inventory", status: "upcoming", icon: "📉" },
  { id: "recipe-consumption", label: "Recipe Consumption", category: "inventory", status: "upcoming", icon: "👨‍🍳" },
  { id: "production-report", label: "Production Report", category: "inventory", status: "upcoming", icon: "🏭" },
  { id: "opening-closing-audit", label: "Opening & Closing Audit", category: "inventory", status: "upcoming", icon: "✅" },
  { id: "stock-aging", label: "Stock Aging", category: "inventory", status: "upcoming", icon: "⏳" },
  { id: "dead-stock", label: "Dead Stock", category: "inventory", status: "upcoming", icon: "📦" },
  { id: "inventory-turnover", label: "Inventory Turnover", category: "inventory", status: "upcoming", icon: "🔄" },
  { id: "abc-analysis", label: "ABC Analysis", category: "inventory", status: "upcoming", icon: "🔠" },
  { id: "xyz-analysis", label: "XYZ Analysis", category: "inventory", status: "upcoming", icon: "📐" },
  { id: "overstock-analysis", label: "Overstock Analysis", category: "inventory", status: "upcoming", icon: "⚠️" },
  { id: "inventory-stock", label: "Inventory / Stock", category: "inventory", status: "upcoming", icon: "🗃️" },

  // --- Purchase Management (0 live, 3 upcoming) ---
  { id: "purchase-register", label: "Purchase Register", category: "purchase", status: "upcoming", icon: "📑" },
  { id: "purchase-analytics", label: "Purchase Analytics", category: "purchase", status: "upcoming", icon: "📊" },
  { id: "vendor-purchase", label: "Vendor Purchase", category: "purchase", status: "upcoming", icon: "🚚" },

  // --- Financial & Accounting (0 live, 6 upcoming) ---
  { id: "accounting-report", label: "Accounting", category: "financial", status: "upcoming", icon: "🏦" },
  { id: "expense-tracker", label: "Expense Tracker", category: "financial", status: "upcoming", icon: "💸" },
  { id: "due-payment", label: "Due Payment", category: "financial", status: "upcoming", icon: "⏰" },
  { id: "cash-flow", label: "Cash Flow", category: "financial", status: "upcoming", icon: "💵" },
  { id: "withdrawal", label: "Withdrawal", category: "financial", status: "upcoming", icon: "🏧" },
  { id: "cash-top-up", label: "Cash Top-Up", category: "financial", status: "upcoming", icon: "➕" },

  // --- Staff & Employee Reports (1 live, 3 upcoming) ---
  { id: "staff-sales", label: "Staff sales", category: "staff", status: "live", icon: "🧑‍💼" },

  { id: "cashier-sales-audit", label: "Cashier Sales & Audit", category: "staff", status: "upcoming", icon: "🕵️" },
  { id: "staff-performance", label: "Staff Performance", category: "staff", status: "upcoming", icon: "🏅" },
  { id: "employee-performance", label: "Employee Performance", category: "staff", status: "upcoming", icon: "⭐" },

  // --- Customer Reports (3 live, 1 upcoming) ---
  { id: "customers", label: "Top customers", category: "customer", status: "live", icon: "🌟" },
  { id: "credit-ledger", label: "Credit ledger", category: "customer", status: "live", icon: "📒" },
  { id: "retention", label: "New vs returning customers", category: "customer", status: "live", icon: "🔁" },

  { id: "customer-report", label: "Customer Report", category: "customer", status: "upcoming", icon: "👤" },

  // --- Tax & Payments (2 live, 0 upcoming) ---
  { id: "tax", label: "Tax (GST) summary", category: "tax_payments", status: "live", icon: "🏛️" },
  { id: "payment-methods", label: "Payment methods", category: "tax_payments", status: "live", icon: "💳" },

  // --- Returns & Refunds (0 live, 2 upcoming) ---
  { id: "sales-return-refund-center", label: "Sales Return & Refund Center", category: "returns_refunds", status: "upcoming", icon: "↩️" },
  { id: "sales-return-report", label: "Sales Return Report", category: "returns_refunds", status: "upcoming", icon: "📄" },

  // --- Forecast & Analytics (1 live, 2 upcoming) ---
  { id: "peak-hours", label: "Peak hours", category: "forecast_analytics", status: "live", icon: "⏰" },

  { id: "advanced-reports", label: "Advanced Reports", category: "forecast_analytics", status: "upcoming", icon: "🔬" },
  { id: "forecast-reports", label: "Forecast Reports", category: "forecast_analytics", status: "upcoming", icon: "📈" },

  // --- Masters (0 live, 1 upcoming) ---
  { id: "brand-master", label: "Brand Master", category: "masters", status: "upcoming", icon: "🏷️" },
] as const;

export function getCategoryReports(category: ReportCategoryId): ReportCatalogItem[] {
  const items = REPORTS_CATALOG.filter((item) => item.category === category);
  return [
    ...items.filter((item) => item.status === "live"),
    ...items.filter((item) => item.status === "upcoming"),
  ];
}

export function getCategoryCounts(category: ReportCategoryId): { live: number; upcoming: number } {
  let live = 0;
  let upcoming = 0;
  for (const item of REPORTS_CATALOG) {
    if (item.category !== category) continue;
    if (item.status === "live") live++;
    else upcoming++;
  }
  return { live, upcoming };
}
