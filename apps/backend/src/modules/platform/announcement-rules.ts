/**
 * Pure rules for announcements: validation, the status worked out from dates,
 * and who can see one. No database and no clock (the caller passes `now`).
 */

export const SEVERITIES = ['INFO', 'WARNING', 'CRITICAL'] as const;
export const AUDIENCES = ['ALL', 'PLAN', 'RESTAURANTS'] as const;
export type Severity = (typeof SEVERITIES)[number];
export type Audience = (typeof AUDIENCES)[number];
export type AnnouncementStatus = 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'EXPIRED';

export const MAX_PLANS = 20;
export const MAX_RESTAURANTS = 300;

export interface AnnouncementInput {
  title: string;
  body: string;
  severity: Severity;
  audience: Audience;
  planIds: string[];
  restaurantIds: string[];
  startsAt: Date | null;
  endsAt: Date | null;
}

const text = (v: unknown, field: string, min: number, max: number) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) throw new Error(`${field} must be ${min} to ${max} characters`);
  return s;
};

const ids = (v: unknown, field: string, max: number): string[] => {
  if (!Array.isArray(v)) throw new Error(`${field} must be a list`);
  const out = [...new Set(v.map((x) => (typeof x === 'string' ? x.trim() : '')))].filter(Boolean);
  if (out.length === 0) throw new Error(`Choose at least one ${field === 'planIds' ? 'plan' : 'restaurant'}`);
  if (out.length > max) throw new Error(`Too many ${field} (at most ${max})`);
  return out;
};

const date = (v: unknown, field: string): Date | null => {
  if (v === undefined || v === null || v === '') return null;
  const d = typeof v === 'string' || typeof v === 'number' ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) throw new Error(`${field} is not a valid date`);
  return d;
};

export function parseAnnouncement(body: unknown): AnnouncementInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const severity = (b.severity ?? 'INFO') as Severity;
  if (!SEVERITIES.includes(severity)) throw new Error('severity must be INFO, WARNING or CRITICAL');
  const audience = (b.audience ?? 'ALL') as Audience;
  if (!AUDIENCES.includes(audience)) throw new Error('audience must be ALL, PLAN or RESTAURANTS');

  const startsAt = date(b.startsAt, 'startsAt');
  const endsAt = date(b.endsAt, 'endsAt');
  if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
    throw new Error('The end time must be after the start time');
  }
  return {
    title: text(b.title, 'title', 3, 120),
    body: text(b.body, 'message', 1, 1000),
    severity,
    audience,
    planIds: audience === 'PLAN' ? ids(b.planIds, 'planIds', MAX_PLANS) : [],
    restaurantIds: audience === 'RESTAURANTS' ? ids(b.restaurantIds, 'restaurantIds', MAX_RESTAURANTS) : [],
    startsAt,
    endsAt,
  };
}

export interface StatusFields {
  status: 'DRAFT' | 'PUBLISHED';
  startsAt: Date | null;
  endsAt: Date | null;
  expiredAt: Date | null;
}

/** Draft, scheduled, live or expired, from what is stored and the current time. */
export function deriveStatus(a: StatusFields, now: Date): AnnouncementStatus {
  if (a.status === 'DRAFT') return 'DRAFT';
  if (a.expiredAt) return 'EXPIRED';
  if (a.endsAt && a.endsAt.getTime() <= now.getTime()) return 'EXPIRED';
  if (a.startsAt && a.startsAt.getTime() > now.getTime()) return 'SCHEDULED';
  return 'LIVE';
}

/** Anything that is not expired can still be edited (every edit is audited). */
export const canEdit = (s: AnnouncementStatus) => s !== 'EXPIRED';
export const canPublish = (s: AnnouncementStatus) => s === 'DRAFT';
export const canExpire = (s: AnnouncementStatus) => s === 'SCHEDULED' || s === 'LIVE';
export const canDelete = (s: AnnouncementStatus) => s === 'DRAFT';
/** A critical notice must stay on screen, so it cannot be closed. */
export const isDismissible = (severity: string) => severity !== 'CRITICAL';

/** Publishing something whose end time has already passed would expire it at once. */
export function assertPublishable(a: { endsAt: Date | null }, now: Date) {
  if (a.endsAt && a.endsAt.getTime() <= now.getTime()) {
    throw new Error('The end time is already in the past. Edit it before publishing.');
  }
}

export function parseExpireReason(body: unknown): string | null {
  const r = ((body ?? {}) as Record<string, unknown>).reason;
  if (r === undefined || r === null || r === '') return null;
  if (typeof r !== 'string' || r.trim().length > 300) throw new Error('reason must be at most 300 characters');
  return r.trim();
}

export interface AudienceFields {
  audience: string;
  planIds: string[];
  restaurantIds: string[];
}

/** Does this restaurant belong to the announcement's audience? */
export function isVisibleTo(a: AudienceFields, restaurant: { id: string; planId: string | null }): boolean {
  switch (a.audience) {
    case 'ALL': return true;
    case 'PLAN': return !!restaurant.planId && a.planIds.includes(restaurant.planId);
    case 'RESTAURANTS': return a.restaurantIds.includes(restaurant.id);
    default: return false;
  }
}

/** How many restaurants an announcement reaches (for the "this will show to N" line). */
export function audienceSize(
  a: AudienceFields,
  totals: { all: number; byPlan: Record<string, number> },
): number {
  if (a.audience === 'ALL') return totals.all;
  if (a.audience === 'PLAN') return a.planIds.reduce((n, p) => n + (totals.byPlan[p] ?? 0), 0);
  return a.restaurantIds.length;
}

const SEVERITY_ORDER: Record<string, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };
export const bySeverity = (a: { severity: string }, b: { severity: string }) =>
  (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3);
