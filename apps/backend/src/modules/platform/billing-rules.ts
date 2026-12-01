/**
 * Pure billing rules: GST split, invoice numbers, financial year, overdue
 * status and input validation. No database, no framework.
 * All money is integer paise.
 */

export const GST_RATE_PERCENT = 18;
export const DEFAULT_GRACE_DAYS = 7;
export const DEFAULT_DUE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export type BillingStatus = 'CURRENT' | 'OVERDUE' | 'GRACE';
export const PAYMENT_METHODS = ['UPI', 'BANK', 'CASH', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface GstSplit {
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

/**
 * Splits GST on a GST-exclusive subtotal.
 * - No GST registration (gstApplied=false): bill of supply, no tax.
 * - Same state: CGST 9% + SGST 9%. Different state: IGST 18%.
 * Tax is rounded once on the whole amount, then split, so CGST + SGST always
 * equals the 18% figure and the total adds up to the paisa.
 */
export function computeGst(
  subtotalPaise: number,
  opts: { gstApplied: boolean; sameState: boolean },
): GstSplit {
  if (!Number.isInteger(subtotalPaise) || subtotalPaise < 0) {
    throw new Error('Amount must be a whole number of paise, zero or more');
  }
  if (!opts.gstApplied) {
    return { subtotalPaise, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, totalPaise: subtotalPaise };
  }
  const tax = Math.round((subtotalPaise * GST_RATE_PERCENT) / 100);
  if (opts.sameState) {
    const cgst = Math.floor(tax / 2);
    const sgst = tax - cgst;
    return { subtotalPaise, cgstPaise: cgst, sgstPaise: sgst, igstPaise: 0, totalPaise: subtotalPaise + tax };
  }
  return { subtotalPaise, cgstPaise: 0, sgstPaise: 0, igstPaise: tax, totalPaise: subtotalPaise + tax };
}

/** First two digits of a GSTIN are the state code. */
export function stateCodeFromGstin(gstin: string | null | undefined): string | null {
  const m = /^(\d{2})[0-9A-Z]{13}$/i.exec((gstin ?? '').trim());
  return m ? m[1]! : null;
}

export function isValidGstin(gstin: string): boolean {
  return /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i.test(gstin.trim());
}

/** Indian financial year (April to March) in IST, e.g. "2026-27". */
export function financialYear(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function formatInvoiceNumber(prefix: string, fy: string, n: number): string {
  return `${prefix}/${fy}/${String(n).padStart(4, '0')}`;
}

export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY_MS);
}

/** Same day next month, minus one day (a one-month billing period). */
export function periodEndFor(start: Date): Date {
  const d = new Date(start.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return new Date(d.getTime() - DAY_MS);
}

/**
 * Billing status from the oldest unpaid invoice's due date.
 * No unpaid invoice, or not yet due: CURRENT. Past due: OVERDUE, and after the
 * grace days: GRACE. This only labels the account; it never suspends anything.
 */
export function billingStatusFor(
  oldestUnpaidDueAt: Date | null,
  now: Date = new Date(),
  graceDays: number = DEFAULT_GRACE_DAYS,
): BillingStatus {
  if (!oldestUnpaidDueAt) return 'CURRENT';
  const late = now.getTime() - oldestUnpaidDueAt.getTime();
  if (late <= 0) return 'CURRENT';
  return late <= graceDays * DAY_MS ? 'OVERDUE' : 'GRACE';
}

/** Throws unless `amountPaise` can be paid against what is still owed. */
export function assertPayable(totalPaise: number, paidPaise: number, amountPaise: number) {
  const due = totalPaise - paidPaise;
  if (due <= 0) throw new Error('This invoice is already fully paid');
  if (amountPaise > due) {
    throw new Error(`Amount is more than the balance due (${due} paise)`);
  }
}

// ── Input parsing ─────────────────────────────────────────────────────────

const rupeesToPaise = (v: unknown, field: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 10_000_000) {
    throw new Error(`${field} must be a number above 0 and up to 1,00,00,000`);
  }
  const paise = Math.round(v * 100);
  if (Math.abs(paise - v * 100) > 1e-6) throw new Error(`${field} can have at most 2 decimal places`);
  return paise;
};

const parseDate = (v: unknown, field: string): Date => {
  const d = typeof v === 'string' || typeof v === 'number' ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) throw new Error(`${field} is not a valid date`);
  return d;
};

export interface InvoiceInput {
  restaurantId: string;
  periodStart: Date | null;
  amountPaise: number | null; // GST-exclusive override; null = plan price
  dueInDays: number;
  customerStateCode: string | null;
}

export function parseInvoiceInput(body: unknown): InvoiceInput {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.restaurantId !== 'string' || !b.restaurantId) throw new Error('restaurantId is required');
  let dueInDays = DEFAULT_DUE_DAYS;
  if (b.dueInDays !== undefined) {
    if (typeof b.dueInDays !== 'number' || !Number.isInteger(b.dueInDays) || b.dueInDays < 0 || b.dueInDays > 90) {
      throw new Error('dueInDays must be a whole number from 0 to 90');
    }
    dueInDays = b.dueInDays;
  }
  let customerStateCode: string | null = null;
  if (b.customerStateCode !== undefined && b.customerStateCode !== null && b.customerStateCode !== '') {
    if (typeof b.customerStateCode !== 'string' || !/^\d{2}$/.test(b.customerStateCode)) {
      throw new Error('customerStateCode must be a 2 digit GST state code');
    }
    customerStateCode = b.customerStateCode;
  }
  return {
    restaurantId: b.restaurantId,
    periodStart: b.periodStart ? parseDate(b.periodStart, 'periodStart') : null,
    amountPaise: b.amountInr === undefined || b.amountInr === null ? null : rupeesToPaise(b.amountInr, 'amountInr'),
    dueInDays,
    customerStateCode,
  };
}

export interface PaymentInput {
  amountPaise: number;
  method: PaymentMethod;
  reference: string | null;
  receivedAt: Date;
}

export function parsePaymentInput(body: unknown, now: Date = new Date()): PaymentInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const amountPaise = rupeesToPaise(b.amountInr, 'amountInr');
  if (!PAYMENT_METHODS.includes(b.method as PaymentMethod)) {
    throw new Error('method must be UPI, BANK, CASH or OTHER');
  }
  const reference = typeof b.reference === 'string' ? b.reference.trim() : '';
  if (reference.length > 120) throw new Error('reference is too long (120 characters at most)');
  if ((b.method === 'UPI' || b.method === 'BANK') && reference.length < 3) {
    throw new Error('A UPI or bank reference is required');
  }
  const receivedAt = b.receivedAt ? parseDate(b.receivedAt, 'receivedAt') : now;
  if (receivedAt.getTime() > now.getTime() + DAY_MS) throw new Error('receivedAt cannot be in the future');
  return { amountPaise, method: b.method as PaymentMethod, reference: reference || null, receivedAt };
}

export function parseVoidReason(body: unknown): string {
  const reason = ((body as { reason?: unknown } | undefined)?.reason ?? '') as unknown;
  if (typeof reason !== 'string' || reason.trim().length < 5 || reason.trim().length > 500) {
    throw new Error('A reason of 5 to 500 characters is required');
  }
  return reason.trim();
}
