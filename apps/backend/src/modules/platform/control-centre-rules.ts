/** Rules for the Control centre shortcuts. No database. */

export const MAX_EXTEND_DAYS = 60;

export function parseExtendTrial(body: unknown): { days: number; reason: string } {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const days = Number(b.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_EXTEND_DAYS) {
    throw new Error(`Days must be a whole number from 1 to ${MAX_EXTEND_DAYS}`);
  }
  const reason = typeof b.reason === 'string' ? b.reason.replace(/\s+/g, ' ').trim() : '';
  if (reason.length < 5 || reason.length > 300) throw new Error('Give a reason of 5 to 300 characters');
  return { days, reason };
}

/** Counted from today when the trial already ended, or from its end date when it is still running. */
export function extendedTrialEnd(current: Date | null, now: Date, days: number): Date {
  const from = current && current.getTime() > now.getTime() ? current : now;
  return new Date(from.getTime() + days * 86_400_000);
}

/** A search box entry: trimmed, at least 2 characters, LIKE characters escaped. */
export function searchTerm(q: unknown): string | null {
  const t = typeof q === 'string' ? q.trim().slice(0, 80) : '';
  if (t.length < 2) return null;
  return t.replace(/[\\%_]/g, (c) => `\\${c}`);
}
