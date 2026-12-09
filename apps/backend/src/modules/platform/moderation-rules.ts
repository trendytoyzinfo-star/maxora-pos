/** Photo moderation: checking an admin's decision. Pure functions, no database. */

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
export const MODERATION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];
export const isModerationStatus = (v: unknown): v is ModerationStatus => MODERATION_STATUSES.includes(v as ModerationStatus);

export interface Decision { decision: 'APPROVE' | 'REJECT'; imageUrl: string; reason: string | null }

/** Reject needs a reason the owner can read and act on. */
export function parseDecision(body: unknown): Result<Decision> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (b.decision !== 'APPROVE' && b.decision !== 'REJECT') return { ok: false, error: 'Decision must be APPROVE or REJECT' };
  const imageUrl = typeof b.imageUrl === 'string' ? b.imageUrl : '';
  if (!imageUrl) return { ok: false, error: 'Missing photo address. Refresh the page and try again.' };
  const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
  if (b.decision === 'REJECT') {
    if (reason.length < 5) return { ok: false, error: 'Write a reason of at least 5 characters. The owner will see it.' };
    if (reason.length > 300) return { ok: false, error: 'Reason can be at most 300 characters' };
    return { ok: true, value: { decision: 'REJECT', imageUrl, reason } };
  }
  return { ok: true, value: { decision: 'APPROVE', imageUrl, reason: null } };
}
