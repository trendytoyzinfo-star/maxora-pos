/**
 * Pure plan/trial rules — no database, no framework.
 */

export const GRACE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** NONE = not on a trial. */
export type TrialState = 'NONE' | 'TRIAL' | 'GRACE' | 'RESTRICTED';

export function trialState(
  trialEndsAt: Date | null,
  now: Date = new Date(),
): TrialState {
  if (!trialEndsAt) return 'NONE';
  const over = now.getTime() - trialEndsAt.getTime();
  if (over <= 0) return 'TRIAL';
  return over <= GRACE_DAYS * DAY_MS ? 'GRACE' : 'RESTRICTED';
}

export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY_MS);
}

export interface PlanInput {
  name: string;
  monthlyPriceInr: number;
  maxBranches: number | null;
  maxStaff: number | null;
  maxTables: number | null;
  trialDays: number;
  active: boolean;
}

function wholeNumber(value: unknown, field: string, min: number, max: number) {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new Error(`${field} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

/** Validates a full plan. Empty (null) limit means unlimited. */
export function parsePlan(body: unknown): PlanInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (name.length < 2 || name.length > 60) {
    throw new Error('Plan name must be 2 to 60 characters');
  }
  const limit = (key: string) =>
    b[key] === null || b[key] === undefined
      ? null
      : wholeNumber(b[key], key, 1, 100000);
  if (b.active !== undefined && typeof b.active !== 'boolean') {
    throw new Error('active must be true or false');
  }
  return {
    name,
    monthlyPriceInr: wholeNumber(b.monthlyPriceInr, 'monthlyPriceInr', 0, 10000000),
    maxBranches: limit('maxBranches'),
    maxStaff: limit('maxStaff'),
    maxTables: limit('maxTables'),
    trialDays: wholeNumber(b.trialDays ?? 0, 'trialDays', 0, 365),
    active: b.active ?? true,
  };
}
