/** Devices and printers: a live, read only look at every POS device and every branch printer. */

import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  BACKLOG_AT, STALE_HOURS, deviceStatus, isDeviceStatus, isPrinterStatus, pageOf, printerStatus,
  type DeviceStatus, type PrinterStatus,
} from './device-rules';

const NOW_UTC = `(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')`;
const ROW_CAP = 5000;

export interface DeviceRow {
  id: string; restaurantId: string; restaurantName: string; userName: string | null; name: string;
  platform: string | null; appVersion: string | null; enrolledAt: Date; lastSeenAt: Date; lastSyncAt: Date | null;
  pendingCount: number; failedCount: number; lastError: string | null; revokedAt: Date | null;
}
export interface PrinterRow {
  branchId: string; branchName: string; restaurantId: string; restaurantName: string; connection: string;
  host: string | null; port: number; paperWidthMm: number; columns: number | null;
  failures24h: number; lastError: string | null; lastErrorAt: Date | null;
}

const matches = (hay: Array<string | null | undefined>, needle: string) =>
  hay.some((h) => (h ?? '').toLowerCase().includes(needle));

@Injectable()
export class PlatformDevicesService {
  constructor(private readonly prisma: PrismaService) {}

  async devices(status?: string, search?: string, skip?: unknown, take?: unknown, now: Date = new Date()) {
    const rows = await this.prisma.$queryRawUnsafe<DeviceRow[]>(
      `SELECT d.id, d."restaurantId", r.name AS "restaurantName", u.name AS "userName", d.name, d.platform, d."appVersion",
              d."enrolledAt", d."lastSeenAt", d."lastSyncAt", d."pendingCount", d."failedCount", d."lastError", d."revokedAt"
         FROM pos_devices d
         JOIN restaurants r ON r.id = d."restaurantId"
         LEFT JOIN users u ON u.id = d."userId"
        WHERE r.status::text <> 'DELETED'
        ORDER BY d."lastSeenAt" DESC LIMIT ${ROW_CAP}`,
    );
    const all = rows.map((d) => ({ ...d, status: deviceStatus(d, now) as DeviceStatus }));
    const summary = {
      total: all.length,
      active: all.filter((d) => d.status !== 'REVOKED').length,
      offline: all.filter((d) => d.status === 'OFFLINE').length,
      errors: all.filter((d) => d.status === 'ERRORS').length,
      backlog: all.filter((d) => d.status === 'BACKLOG').length,
      revoked: all.filter((d) => d.status === 'REVOKED').length,
      pendingChanges: all.filter((d) => d.status !== 'REVOKED').reduce((n, d) => n + d.pendingCount, 0),
    };
    const needle = (search ?? '').trim().toLowerCase();
    let list = all;
    if (needle) list = list.filter((d) => matches([d.restaurantName, d.name, d.userName, d.platform, d.appVersion], needle));
    if (isDeviceStatus(status)) list = list.filter((d) => d.status === status);
    // Problems first, then most recently seen.
    const rank: Record<DeviceStatus, number> = { ERRORS: 0, OFFLINE: 1, BACKLOG: 2, OK: 3, REVOKED: 4 };
    list = [...list].sort((a, b) => rank[a.status] - rank[b.status] || b.lastSeenAt.getTime() - a.lastSeenAt.getTime());
    const p = pageOf(skip, take);
    return {
      summary, rules: { staleHours: STALE_HOURS, backlogAt: BACKLOG_AT },
      total: list.length, skip: p.skip, take: p.take, data: list.slice(p.skip, p.skip + p.take),
    };
  }

  async printers(status?: string, search?: string, skip?: unknown, take?: unknown) {
    const rows = await this.prisma.$queryRawUnsafe<PrinterRow[]>(
      `SELECT b.id AS "branchId", b.name AS "branchName", r.id AS "restaurantId", r.name AS "restaurantName",
              b."printerConnection" AS connection, b."printerHost" AS host, b."printerPort" AS port,
              b."printerPaperWidthMm" AS "paperWidthMm", b."printerColumns" AS columns,
              COALESCE(f.failures, 0)::int AS failures24h, f."lastError", f."lastErrorAt"
         FROM branches b
         JOIN restaurants r ON r.id = b."restaurantId"
         LEFT JOIN LATERAL (
           SELECT COUNT(*) AS failures,
                  (ARRAY_AGG(k."lastPrintError" ORDER BY k."createdAt" DESC))[1] AS "lastError",
                  MAX(k."createdAt") AS "lastErrorAt"
             FROM kots k JOIN orders o ON o.id = k."orderId"
            WHERE o."branchId" = b.id AND k."lastPrintError" IS NOT NULL AND k."printedAt" IS NULL
              AND k."createdAt" >= ${NOW_UTC} - interval '24 hours'
         ) f ON TRUE
        WHERE r.status::text <> 'DELETED'
        ORDER BY r.name, b.name LIMIT ${ROW_CAP}`,
    );
    const all = rows.map((p) => ({ ...p, status: printerStatus(p) as PrinterStatus }));
    const summary = {
      total: all.length,
      network: all.filter((p) => p.connection === 'NETWORK').length,
      usb: all.filter((p) => p.connection !== 'NETWORK').length,
      errors: all.filter((p) => p.status === 'ERRORS').length,
      incomplete: all.filter((p) => p.status === 'INCOMPLETE').length,
      failedPrints24h: all.reduce((n, p) => n + p.failures24h, 0),
    };
    const needle = (search ?? '').trim().toLowerCase();
    let list = all;
    if (needle) list = list.filter((p) => matches([p.restaurantName, p.branchName, p.host], needle));
    if (isPrinterStatus(status)) list = list.filter((p) => p.status === status);
    const rank: Record<PrinterStatus, number> = { ERRORS: 0, INCOMPLETE: 1, OK: 2 };
    list = [...list].sort((a, b) => rank[a.status] - rank[b.status] || b.failures24h - a.failures24h);
    const pg = pageOf(skip, take);
    return { summary, total: list.length, skip: pg.skip, take: pg.take, data: list.slice(pg.skip, pg.skip + pg.take) };
  }
}
