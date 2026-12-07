/** Rules for the extra data on the Super Admin dashboard. Pure functions, no database. */
import { istDate } from './orders-rules';

/** "YYYY-MM" of the last `n` months (IST), oldest first, ending with the current month. */
export function lastMonths(n: number, now: Date = new Date()): string[] {
  const [y, m] = istDate(now).split('-').map(Number);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const idx = y * 12 + (m - 1) - i;
    out.push(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`);
  }
  return out;
}

export interface MonthRow {
  month: string;
  amount: number;
}

export interface BillingMonth {
  month: string;
  billed: number;
  collected: number;
}

/** One entry per month, zero where nothing was billed or collected. Amounts are rupees, rounded to paise. */
export function mergeBilling(months: string[], billed: MonthRow[], collected: MonthRow[]): BillingMonth[] {
  const sum = (rows: MonthRow[], month: string) =>
    Math.round(rows.filter((r) => r.month === month).reduce((n, r) => n + r.amount, 0) * 100) / 100;
  return months.map((month) => ({ month, billed: sum(billed, month), collected: sum(collected, month) }));
}

/** Who may see which dashboard card. Must match the roles of the pages the cards link to. */
export const HEALTH_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'ANALYST'] as const;
export const TASK_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN'] as const;
export const CONTROL_CENTRE_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_AGENT'] as const;
export const DASHBOARD_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'ANALYST', 'BILLING_MANAGER', 'SUPPORT_AGENT'] as const;
export const BILLING_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'ANALYST', 'BILLING_MANAGER'] as const;

export const canSee = (list: readonly string[], role: string): boolean => list.includes(role);

export const ATTENTION_LIMIT = 5;
export const TASK_LIMIT = 5;
