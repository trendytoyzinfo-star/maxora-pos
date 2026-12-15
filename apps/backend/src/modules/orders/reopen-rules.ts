// Pure rules for reopening a paid bill. No database, no clock of its own: the service passes everything in, so every
// rule here can be tested with plain numbers and dates.

/** Wrong PINs allowed per approver before they are locked out. */
export const REOPEN_MAX_PIN_FAILURES = 5;
/** How long an approver stays locked out after too many wrong PINs. */
export const REOPEN_LOCKOUT_MS = 15 * 60_000;

/** Milliseconds the wall clock in `tz` is ahead of UTC at `at` (IST = +19_800_000). */
export function tzOffsetMs(at: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const n = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    n('year'),
    n('month') - 1,
    n('day'),
    n('hour'),
    n('minute'),
    n('second'),
  );
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/**
 * The moment the current trading day began: the most recent time the restaurant's wall clock showed
 * `startMinutes` after midnight (180 = 03:00). A sale at 01:30 therefore still belongs to the previous day.
 */
export function salesDayStart(
  now: Date,
  tz: string,
  startMinutes: number,
): Date {
  const offset = tzOffsetMs(now, tz);
  const localNow = now.getTime() + offset;
  const dayMs = 86_400_000;
  const localMidnight = Math.floor(localNow / dayMs) * dayMs;
  let localStart = localMidnight + startMinutes * 60_000;
  if (localStart > localNow) localStart -= dayMs;
  // Convert back with the offset that applies at that moment (it can differ from now's across a clock change).
  let guess = new Date(localStart - offset);
  const offsetThen = tzOffsetMs(guess, tz);
  if (offsetThen !== offset) guess = new Date(localStart - offsetThen);
  return guess;
}

/** True while a bill paid at `billedAt` still belongs to the trading day that is running at `now`. */
export function isSameSalesDay(
  billedAt: Date,
  now: Date,
  tz: string,
  startMinutes: number,
): boolean {
  return billedAt.getTime() >= salesDayStart(now, tz, startMinutes).getTime();
}

export interface ReopenFacts {
  status: string;
  billedAt: Date | null;
  now: Date;
  timezone: string;
  salesDayStartMinutes: number;
  refundCount: number;
  /** Online (gateway) payments that took money, including ones that need a person to look at them. */
  gatewayPaidCount: number;
  /** A cash drawer (till) was closed after this bill was paid, so the closed figures already include it. */
  closedSincePaid: boolean;
  /** A VERI*FACTU fiscal invoice already exists for this sale. */
  hasFiscalRecord: boolean;
  /** This sale paid out a referral reward. */
  paidReferralReward: boolean;
}

/** Why this bill cannot be reopened, in words for the screen, or null when it can. */
export function reopenBlockReason(f: ReopenFacts): string | null {
  if (f.status !== 'PAID') return 'Only a paid bill can be reopened';
  if (!f.billedAt) return 'This bill has no payment time, so it cannot be reopened';
  if (!isSameSalesDay(f.billedAt, f.now, f.timezone, f.salesDayStartMinutes)) {
    return 'The trading day of this bill is closed. Use Refund to correct it';
  }
  if (f.closedSincePaid) {
    return 'The cash drawer was closed after this bill was paid, so its figures are final. Use Refund to correct it';
  }
  if (f.refundCount > 0) {
    return 'This bill already has a refund. Use Refund to correct it further';
  }
  if (f.gatewayPaidCount > 0) {
    return 'Paid online. Reopening cannot send money back to the customer, so use Refund';
  }
  if (f.hasFiscalRecord) {
    return 'This sale has a VERI*FACTU invoice, which must stay in the fiscal log. Use Refund';
  }
  if (f.paidReferralReward) {
    return 'This sale paid out a referral reward. Use Refund to correct it';
  }
  return null;
}

/** The key under which a cycle's loyalty-ledger row is stored: first payment keeps the original key. */
export function pointsKey(kind: 'earn' | 'redeem', orderId: string, cycle: number): string {
  return cycle > 0 ? `${kind}:${orderId}:r${cycle}` : `${kind}:${orderId}`;
}
