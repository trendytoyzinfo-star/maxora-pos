/**
 * Pure support-access rules — no database, no framework.
 * Support access is READ-ONLY and short. Only the methods and paths below are
 * allowed while a support token is in use.
 */

export const SUPPORT_SESSION_MINUTES = 30;
export const SUPPORT_COOKIE = 'maxora_support';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Allowed even though they are POSTs: leaving support mode and signing out. */
const ALLOWED_WRITES = ['/v1/support/exit', '/v1/auth/logout'];

/**
 * Even reading these would hand over secrets or controls, so they are closed
 * to support access: API keys, backups, system update and 2FA.
 */
const BLOCKED_PREFIXES = [
  '/v1/integration-api-keys',
  '/v1/staff-api-keys',
  '/v1/backups',
  '/v1/system',
  '/v1/auth/2fa',
];

export function parseReason(body: unknown): string {
  const reason = (body as { reason?: unknown } | undefined)?.reason;
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (text.length < 10 || text.length > 500) {
    throw new Error('Reason is required: 10 to 500 characters');
  }
  return text;
}

function normalize(url: string): string {
  const path = url.split('?')[0] ?? '';
  return path.replace(/^\/api(?=\/)/, '').replace(/\/+$/, '');
}

export function supportRequestAllowed(method: string, url: string): boolean {
  const path = normalize(url);
  if (BLOCKED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
    return false;
  }
  if (READ_METHODS.has(method.toUpperCase())) return true;
  return ALLOWED_WRITES.includes(path);
}

export type SupportStatus = 'ACTIVE' | 'ENDED' | 'EXPIRED';

export function supportStatus(
  row: { endedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): SupportStatus {
  if (row.endedAt) return 'ENDED';
  return row.expiresAt.getTime() <= now.getTime() ? 'EXPIRED' : 'ACTIVE';
}

/**
 * Value of the readable cookie the restaurant app uses to show its banner.
 * Plain JSON on purpose: Express URL-encodes cookie values itself, so
 * encoding here as well would encode twice and the banner could not read it.
 */
export function supportCookieValue(info: {
  sessionId: string;
  restaurantName: string;
  expiresAt: Date;
}): string {
  return JSON.stringify({
    id: info.sessionId,
    restaurant: info.restaurantName,
    expiresAt: info.expiresAt.toISOString(),
  });
}
