/** Devices and printers: how a row is judged. Pure functions, no database. */

export const STALE_HOURS = 24; // a phone or tablet not heard from for this long counts as offline
export const BACKLOG_AT = 100; // this many unsynced changes waiting on one device is worth a look

export type DeviceStatus = 'REVOKED' | 'OFFLINE' | 'ERRORS' | 'BACKLOG' | 'OK';
export type PrinterStatus = 'ERRORS' | 'INCOMPLETE' | 'OK';

export const DEVICE_STATUSES: DeviceStatus[] = ['REVOKED', 'OFFLINE', 'ERRORS', 'BACKLOG', 'OK'];
export const PRINTER_STATUSES: PrinterStatus[] = ['ERRORS', 'INCOMPLETE', 'OK'];

export function deviceStatus(
  d: { revokedAt: Date | null; lastSeenAt: Date; failedCount: number; pendingCount: number; lastError: string | null },
  now: Date = new Date(),
): DeviceStatus {
  if (d.revokedAt) return 'REVOKED';
  if (now.getTime() - d.lastSeenAt.getTime() > STALE_HOURS * 3_600_000) return 'OFFLINE';
  if (d.failedCount > 0 || (d.lastError ?? '').trim() !== '') return 'ERRORS';
  if (d.pendingCount >= BACKLOG_AT) return 'BACKLOG';
  return 'OK';
}

export function printerStatus(p: { connection: string; host: string | null; failures24h: number }): PrinterStatus {
  if (p.failures24h > 0) return 'ERRORS';
  if (p.connection === 'NETWORK' && !(p.host ?? '').trim()) return 'INCOMPLETE';
  return 'OK';
}

export const isDeviceStatus = (v: unknown): v is DeviceStatus => DEVICE_STATUSES.includes(v as DeviceStatus);
export const isPrinterStatus = (v: unknown): v is PrinterStatus => PRINTER_STATUSES.includes(v as PrinterStatus);

/** Pages are small on purpose: 1 to 100 rows, default 25. */
export function pageOf(skip: unknown, take: unknown): { skip: number; take: number } {
  const t = Number(take);
  const s = Number(skip);
  return {
    take: Number.isInteger(t) && t >= 1 && t <= 100 ? t : 25,
    skip: Number.isInteger(s) && s >= 0 ? s : 0,
  };
}
