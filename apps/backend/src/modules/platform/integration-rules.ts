/** Integrations: how a connection is judged and how a disable request is checked. Pure functions. */

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
export type ConnectionKind = 'INTEGRATION' | 'GATEWAY';
export type ConnectionState = 'OK' | 'ERROR' | 'SETUP' | 'DISABLED';

export const CONNECTION_KINDS: ConnectionKind[] = ['INTEGRATION', 'GATEWAY'];
export const CONNECTION_STATES: ConnectionState[] = ['ERROR', 'SETUP', 'DISABLED', 'OK'];
export const WEBHOOK_WINDOW_DAYS = 7;

export const isKind = (v: unknown): v is ConnectionKind => CONNECTION_KINDS.includes(v as ConnectionKind);
export const isState = (v: unknown): v is ConnectionState => CONNECTION_STATES.includes(v as ConnectionState);

/** A delivery platform (Zomato, Swiggy...) uses its status; a payment gateway uses its last test and error. */
export function connectionState(c: { kind: ConnectionKind; enabled: boolean; status: string; keysSet: boolean; lastError: string | null; lastTestOk: boolean | null }): ConnectionState {
  if (!c.enabled) return 'DISABLED';
  if (c.kind === 'INTEGRATION') {
    if (c.status === 'DISABLED') return 'DISABLED';
    if (c.status === 'SYNC_ERROR' || c.status === 'AUTH_EXPIRED') return 'ERROR';
    if (c.status === 'CONNECTED') return 'OK';
    return 'SETUP';
  }
  if (c.lastTestOk === false || (c.lastError ?? '').trim() !== '') return 'ERROR';
  if (!c.keysSet) return 'SETUP';
  return 'OK';
}

export interface Toggle { enabled: boolean; reason: string }

/** Switching a restaurant's connection on or off always needs a written reason, kept in the audit log. */
export function parseToggle(body: unknown): Result<Toggle> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (typeof b.enabled !== 'boolean') return { ok: false, error: 'Say whether to switch it on or off' };
  const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
  if (reason.length < 5) return { ok: false, error: 'Write a reason of at least 5 characters' };
  if (reason.length > 200) return { ok: false, error: 'Reason can be at most 200 characters' };
  return { ok: true, value: { enabled: b.enabled, reason } };
}

/** Only the site (scheme and host) of a webhook address is shown, because paths and query strings often hold secrets. */
export function safeOrigin(url: string): string {
  try { return new URL(url).origin; } catch { return 'invalid address'; }
}
