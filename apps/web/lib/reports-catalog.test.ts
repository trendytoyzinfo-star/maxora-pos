import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getCategoryCounts,
  getCategoryReports,
  REPORT_CATEGORIES,
  REPORTS_CATALOG,
} from "../components/reports/reports-catalog.ts";

test("reports catalog has 10 categories, 20 live reports, and 46 upcoming reports", () => {
  assert.equal(REPORT_CATEGORIES.length, 10);

  const live = REPORTS_CATALOG.filter((r) => r.status === "live");
  const upcoming = REPORTS_CATALOG.filter((r) => r.status === "upcoming");
  assert.equal(live.length, 20);
  assert.equal(upcoming.length, 46);

  const expectedCounts = {
    sales: { live: 10, upcoming: 13 },
    inventory: { live: 3, upcoming: 15 },
    purchase: { live: 0, upcoming: 3 },
    financial: { live: 0, upcoming: 6 },
    staff: { live: 1, upcoming: 3 },
    customer: { live: 3, upcoming: 1 },
    tax_payments: { live: 2, upcoming: 0 },
    returns_refunds: { live: 0, upcoming: 2 },
    forecast_analytics: { live: 1, upcoming: 2 },
    masters: { live: 0, upcoming: 1 },
  } as const;

  for (const cat of REPORT_CATEGORIES) {
    assert.deepEqual(getCategoryCounts(cat.id), expectedCounts[cat.id], cat.id);

    const ordered = getCategoryReports(cat.id);
    const firstUpcomingIdx = ordered.findIndex((r) => r.status === "upcoming");
    if (firstUpcomingIdx !== -1) {
      assert.equal(
        ordered.slice(firstUpcomingIdx).some((r) => r.status === "live"),
        false,
        `${cat.id}: all live reports must come before upcoming`,
      );
    }
  }
});
