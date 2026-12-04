/**
 * Orders and GMV helpers for the Super Admin.
 *
 * GMV here = the total of PAID orders (cancelled and unpaid orders are not counted).
 * "Orders" = every order that is not cancelled. Days are Indian Standard Time days.
 * Only counts and totals are ever read; no order items, guest names or customers.
 */

export const IST_OFFSET_MS = 330 * 60 * 1000;

/**
 * SQL for "midnight IST today", as the UTC timestamp the orders table stores
 * (Prisma keeps DateTime as UTC without a time zone). Fixed text, no user input.
 */
export const IST_DAY_START_SQL = `((date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'UTC')`;

/** A whole number from user input, clamped to min..max (fallback when it is not a number). */
export function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export const parseDays = (raw: unknown): number => clampInt(raw, 30, 1, 90);

/** The IST calendar date (YYYY-MM-DD) of an instant. */
export function istDate(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The last `days` IST dates, oldest first, ending today. */
export function lastDays(days: number, now: Date = new Date()): string[] {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    out.push(istDate(new Date(now.getTime() - i * 86_400_000)));
  }
  return out;
}

export interface DayRow {
  day: string;
  orders: number;
  gmv: number;
}

/** One row per day, with zeros for days that had no orders, so a chart has no gaps. */
export function fillDays(
  rows: DayRow[],
  days: number,
  now: Date = new Date(),
): Array<{ date: string; orders: number; gmv: number }> {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  return lastDays(days, now).map((date) => {
    const r = byDay.get(date);
    return { date, orders: r?.orders ?? 0, gmv: round2(r?.gmv ?? 0) };
  });
}

export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Escape % and _ so a search text is matched literally by ILIKE. */
export const likeEscape = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);

// ---------------------------------------------------------------------------
// Date ranges: the last N days, or a custom from..to (IST dates, both included)
// ---------------------------------------------------------------------------

export const MAX_RANGE_DAYS = 366;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  return new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
}

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const fromDayNumber = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);

/** Every IST date from `from` to `to`, both included, oldest first. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let n = dayNumber(from); n <= dayNumber(to); n++) out.push(fromDayNumber(n));
  return out;
}

export interface ResolvedRange {
  from: string;
  to: string;
  days: number;
  custom: boolean;
}

/**
 * Either `days` (the last N days ending today, 1..90, default 30) or a custom `from` and `to`.
 * A custom range needs both dates, cannot end in the future (it is cut back to today) and spans
 * at most 366 days. Throws a RangeError with a message that is safe to show.
 */
export function resolveRange(
  input: { days?: unknown; from?: unknown; to?: unknown },
  now: Date = new Date(),
): ResolvedRange {
  const today = istDate(now);
  const hasFrom = input.from !== undefined && input.from !== null && input.from !== '';
  const hasTo = input.to !== undefined && input.to !== null && input.to !== '';

  if (!hasFrom && !hasTo) {
    const days = parseDays(input.days);
    return { from: lastDays(days, now)[0], to: today, days, custom: false };
  }
  if (!hasFrom || !hasTo) throw new RangeError('Choose both a start and an end date.');
  if (!isIsoDate(input.from) || !isIsoDate(input.to)) {
    throw new RangeError('Dates must look like 2026-12-31.');
  }
  const to = input.to > today ? today : input.to;
  if (input.from > to) throw new RangeError('The start date must not be after the end date.');
  const days = dayNumber(to) - dayNumber(input.from) + 1;
  if (days > MAX_RANGE_DAYS) throw new RangeError(`Choose at most ${MAX_RANGE_DAYS} days.`);
  return { from: input.from, to, days, custom: true };
}

/** One row per date of the range, zeros where there were no orders. */
export function fillRange(
  rows: DayRow[],
  from: string,
  to: string,
): Array<{ date: string; orders: number; gmv: number }> {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  return datesBetween(from, to).map((date) => {
    const r = byDay.get(date);
    return { date, orders: r?.orders ?? 0, gmv: round2(r?.gmv ?? 0) };
  });
}

/** SQL for "start of this IST date" and "start of the day after it", as UTC timestamps. $n is a date text. */
export const istStartOfSql = (param: string) =>
  `(((${param}::date)::timestamp AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'UTC')`;
export const istEndOfSql = (param: string) =>
  `((((${param}::date + 1))::timestamp AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'UTC')`;
