/**
 * Health score of a restaurant, 0 to 100, from the last 7 days. Pure rules, no database.
 * It starts at 100 and loses points for each problem. The same list is shown on the page.
 */

export type HealthBand = 'HEALTHY' | 'WATCH' | 'AT_RISK';

export interface HealthFacts {
  status: string; // TRIAL | ACTIVE | SUSPENDED
  billingStatus: string; // CURRENT | GRACE | OVERDUE
  trialEndsAt: Date | null;
  createdAt: Date;
  /** Orders (not cancelled) in the last 7 days, and in the 7 days before that. */
  orders7: number;
  ordersPrev7: number;
  /** Tickets that are not resolved yet, and how many of them are urgent. */
  openTickets: number;
  urgentTickets: number;
  ownerBlocked: boolean;
}

export interface HealthReason {
  label: string;
  points: number; // negative
}

export const HEALTHY_FROM = 75;
export const WATCH_FROM = 50;

/** Shown on the page so nobody has to guess how the number is made. */
export const FORMULA: string[] = [
  'Starts at 100.',
  'No orders in the last 7 days: -40 (-10 if the restaurant joined in the last 7 days).',
  'Fewer than 10 orders: -20. Fewer than 30 orders: -10.',
  'Orders fell by half or more compared with the 7 days before (when that was 10 or more): -15.',
  'Each unresolved ticket: -5 (at most -15). Any urgent unresolved ticket: -10.',
  'Billing overdue: -15. Billing in grace: -10.',
  'Trial has ended: -15. Owner account blocked: -20. Restaurant suspended: -50.',
  `${HEALTHY_FROM} and above is Healthy, ${WATCH_FROM} to ${HEALTHY_FROM - 1} is Watch, below ${WATCH_FROM} is At risk.`,
];

const DAY = 86_400_000;

export function bandFor(score: number): HealthBand {
  return score >= HEALTHY_FROM ? 'HEALTHY' : score >= WATCH_FROM ? 'WATCH' : 'AT_RISK';
}

export function scoreRestaurant(f: HealthFacts, now: Date = new Date()) {
  const reasons: HealthReason[] = [];
  const lose = (label: string, points: number) => reasons.push({ label, points: -points });

  if (f.status === 'SUSPENDED') lose('Suspended', 50);

  const isNew = now.getTime() - f.createdAt.getTime() < 7 * DAY;
  if (f.orders7 === 0) lose(isNew ? 'No orders yet (new restaurant)' : 'No orders in 7 days', isNew ? 10 : 40);
  else if (f.orders7 < 10) lose('Fewer than 10 orders in 7 days', 20);
  else if (f.orders7 < 30) lose('Fewer than 30 orders in 7 days', 10);

  if (f.ordersPrev7 >= 10 && f.orders7 > 0 && f.orders7 <= f.ordersPrev7 / 2) {
    lose('Orders fell by half or more', 15);
  }

  if (f.openTickets > 0) lose(`${f.openTickets} unresolved ticket${f.openTickets > 1 ? 's' : ''}`, Math.min(f.openTickets * 5, 15));
  if (f.urgentTickets > 0) lose('Urgent ticket unresolved', 10);

  if (f.billingStatus === 'OVERDUE') lose('Billing overdue', 15);
  else if (f.billingStatus === 'GRACE') lose('Billing in grace period', 10);

  if (f.status === 'TRIAL' && f.trialEndsAt && f.trialEndsAt.getTime() < now.getTime()) lose('Trial has ended', 15);
  if (f.ownerBlocked) lose('Owner account blocked', 20);

  const score = Math.max(0, Math.min(100, 100 + reasons.reduce((s, r) => s + r.points, 0)));
  return { score, band: bandFor(score), reasons };
}
