/** Integrations: platform-level health of delivery platforms, payment gateways, webhooks and API keys. Never shows a key or secret. */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import { likeEscape } from './orders-rules';
import { pageOf } from './device-rules';
import { WEBHOOK_WINDOW_DAYS, connectionState, isKind, isState, parseToggle, safeOrigin, type ConnectionKind, type ConnectionState } from './integration-rules';

const NOW_UTC = `(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')`;
const ROW_CAP = 5000;

export interface ConnectionRow {
  kind: ConnectionKind; id: string; restaurantId: string; restaurantName: string; provider: string; enabled: boolean;
  status: string; keysSet: boolean; lastError: string | null; lastTestOk: boolean | null; lastOkAt: Date | null; checkedAt: Date | null;
}
export interface FailureRow {
  id: string; restaurantId: string; restaurantName: string; endpointUrl: string; event: string; status: string;
  attempts: number; lastStatusCode: number | null; lastError: string | null; createdAt: Date;
}

const CONNECTIONS_SQL = `
  SELECT 'INTEGRATION'::text AS kind, c.id, c."restaurantId", r.name AS "restaurantName", c.provider, c.enabled,
         c.status::text AS status, (COALESCE(c."credentialsEnc", '') <> '') AS "keysSet", c."lastError",
         NULL::boolean AS "lastTestOk", c."lastSuccessAt" AS "lastOkAt", c."lastSyncAt" AS "checkedAt"
    FROM integration_connections c JOIN restaurants r ON r.id = c."restaurantId" WHERE r.status::text <> 'DELETED'
  UNION ALL
  SELECT 'GATEWAY'::text, g.id, g."restaurantId", r.name, g.provider, g.enabled,
         g.mode::text, (COALESCE(array_length(g."testKeys", 1), 0) + COALESCE(array_length(g."liveKeys", 1), 0)) > 0, g."lastError",
         g."lastTestOk", NULL::timestamp, g."lastTestedAt"
    FROM payment_gateway_connections g JOIN restaurants r ON r.id = g."restaurantId" WHERE r.status::text <> 'DELETED'`;

@Injectable()
export class PlatformIntegrationsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: PlatformAuditService) {}

  async overview() {
    const [integ, gate, hooks, keys, attention] = await Promise.all([
      this.prisma.$queryRawUnsafe<Array<{ provider: string; restaurants: number; connected: number; errors: number }>>(
        `SELECT c.provider, COUNT(*) FILTER (WHERE c.enabled AND c.status::text <> 'DISABLED')::int AS restaurants,
                COUNT(*) FILTER (WHERE c.enabled AND c.status::text = 'CONNECTED')::int AS connected,
                COUNT(*) FILTER (WHERE c.enabled AND c.status::text IN ('SYNC_ERROR', 'AUTH_EXPIRED'))::int AS errors
           FROM integration_connections c JOIN restaurants r ON r.id = c."restaurantId" WHERE r.status::text <> 'DELETED' GROUP BY c.provider`),
      this.prisma.$queryRawUnsafe<Array<{ provider: string; restaurants: number; live: number; errors: number }>>(
        `SELECT g.provider, COUNT(*) FILTER (WHERE g.enabled)::int AS restaurants,
                COUNT(*) FILTER (WHERE g.enabled AND g.mode::text = 'LIVE')::int AS live,
                COUNT(*) FILTER (WHERE g.enabled AND (g."lastTestOk" = false OR COALESCE(g."lastError", '') <> ''))::int AS errors
           FROM payment_gateway_connections g JOIN restaurants r ON r.id = g."restaurantId" WHERE r.status::text <> 'DELETED' GROUP BY g.provider`),
      this.prisma.$queryRawUnsafe<Array<{ endpoints: number; restaurants: number; failed: number; retrying: number }>>(
        `SELECT (SELECT COUNT(*) FROM webhook_endpoints e WHERE e."isActive")::int AS endpoints,
                (SELECT COUNT(DISTINCT e."restaurantId") FROM webhook_endpoints e WHERE e."isActive")::int AS restaurants,
                (SELECT COUNT(*) FROM webhook_deliveries d WHERE d.status::text = 'FAILED' AND d."createdAt" >= ${NOW_UTC} - interval '${WEBHOOK_WINDOW_DAYS} days')::int AS failed,
                (SELECT COUNT(*) FROM webhook_deliveries d WHERE d.status::text = 'PENDING' AND d.attempts > 0)::int AS retrying`),
      this.prisma.$queryRawUnsafe<Array<{ active: number; restaurants: number; usedRecently: number }>>(
        `SELECT COUNT(*) FILTER (WHERE k."revokedAt" IS NULL AND (k."expiresAt" IS NULL OR k."expiresAt" > ${NOW_UTC}))::int AS active,
                COUNT(DISTINCT k."restaurantId") FILTER (WHERE k."revokedAt" IS NULL AND (k."expiresAt" IS NULL OR k."expiresAt" > ${NOW_UTC}))::int AS restaurants,
                COUNT(*) FILTER (WHERE k."revokedAt" IS NULL AND k."lastUsedAt" >= ${NOW_UTC} - interval '7 days')::int AS "usedRecently"
           FROM integration_api_keys k`),
      this.prisma.$queryRawUnsafe<Array<{ payments: number; refunds: number }>>(
        `SELECT (SELECT COUNT(*) FROM gateway_payments WHERE status::text = 'NEEDS_REVIEW')::int AS payments,
                (SELECT COUNT(*) FROM gateway_refunds WHERE status::text = 'NEEDS_REVIEW')::int AS refunds`),
    ]);
    const rows = [
      ...integ.map((i) => ({ kind: 'Delivery or other platform', name: i.provider, restaurants: i.restaurants, errors: i.errors, note: `${i.connected} connected` })),
      ...gate.map((g) => ({ kind: 'Payment gateway', name: g.provider, restaurants: g.restaurants, errors: g.errors, note: `${g.live} in live mode` })),
      { kind: 'Webhooks', name: 'Outbound webhooks', restaurants: hooks[0].restaurants, errors: hooks[0].failed, note: `${hooks[0].endpoints} endpoints, ${hooks[0].retrying} retrying` },
      { kind: 'API keys', name: 'Integration API keys', restaurants: keys[0].restaurants, errors: 0, note: `${keys[0].active} active, ${keys[0].usedRecently} used in 7 days` },
    ].sort((a, b) => b.errors - a.errors || b.restaurants - a.restaurants || a.name.localeCompare(b.name));
    return {
      webhookWindowDays: WEBHOOK_WINDOW_DAYS,
      attention: { paymentsToReview: attention[0].payments, refundsToReview: attention[0].refunds },
      totals: { errors: rows.reduce((n, r) => n + r.errors, 0), webhookFailures: hooks[0].failed },
      data: rows,
    };
  }

  async connections(kind?: string, state?: string, search?: string, skip?: unknown, take?: unknown) {
    const all = (await this.prisma.$queryRawUnsafe<ConnectionRow[]>(`${CONNECTIONS_SQL} LIMIT ${ROW_CAP}`)).map((c) => ({ ...c, state: connectionState(c) as ConnectionState }));
    const needle = (search ?? '').trim().toLowerCase();
    let list = all;
    if (isKind(kind)) list = list.filter((c) => c.kind === kind);
    if (needle) list = list.filter((c) => c.restaurantName.toLowerCase().includes(needle) || c.provider.toLowerCase().includes(needle));
    const counts = { ERROR: 0, SETUP: 0, DISABLED: 0, OK: 0 };
    for (const c of list) counts[c.state]++;
    if (isState(state)) list = list.filter((c) => c.state === state);
    const rank: Record<ConnectionState, number> = { ERROR: 0, SETUP: 1, DISABLED: 2, OK: 3 };
    list = [...list].sort((a, b) => rank[a.state] - rank[b.state] || a.restaurantName.localeCompare(b.restaurantName));
    const p = pageOf(skip, take);
    return { counts, total: list.length, skip: p.skip, take: p.take, data: list.slice(p.skip, p.skip + p.take) };
  }

  /** Switch one connection on or off. Credentials are never touched. The owner can still switch it back on from the restaurant app. */
  async setEnabled(kind: string, id: string, body: unknown, actorId: string, ip?: string) {
    if (!isKind(kind)) throw new NotFoundException('Unknown connection type');
    const p = parseToggle(body);
    if (!p.ok) throw new BadRequestException(p.error);
    const table = kind === 'INTEGRATION' ? 'integration_connections' : 'payment_gateway_connections';
    const found = await this.prisma.$queryRawUnsafe<Array<{ id: string; provider: string; restaurantId: string; enabled: boolean }>>(
      `SELECT id, provider, "restaurantId", enabled FROM ${table} WHERE id = $1`, id,
    );
    const row = found[0];
    if (!row) throw new NotFoundException('Connection not found');
    if (row.enabled === p.value.enabled) throw new BadRequestException(p.value.enabled ? 'It is already on' : 'It is already off');
    await this.prisma.$executeRawUnsafe(`UPDATE ${table} SET enabled = $2, "updatedAt" = ${NOW_UTC} WHERE id = $1`, id, p.value.enabled);
    await this.audit.record({
      actorId, action: p.value.enabled ? 'INTEGRATION_ENABLED' : 'INTEGRATION_DISABLED', entity: kind === 'INTEGRATION' ? 'IntegrationConnection' : 'GatewayConnection',
      entityId: id, before: { enabled: row.enabled }, after: { enabled: p.value.enabled, provider: row.provider, restaurantId: row.restaurantId, reason: p.value.reason }, ip,
    });
    return { ok: true, enabled: p.value.enabled };
  }

  async webhookFailures(search?: string, skip?: unknown, take?: unknown) {
    const like = (search ?? '').trim() ? `%${likeEscape((search ?? '').trim().slice(0, 80))}%` : null;
    const where = `WHERE d.status::text = 'FAILED' AND d."createdAt" >= ${NOW_UTC} - interval '${WEBHOOK_WINDOW_DAYS} days'
                     AND r.status::text <> 'DELETED' AND ($1::text IS NULL OR r.name ILIKE $1 OR d.event ILIKE $1 OR e.url ILIKE $1)`;
    const from = `FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id = d."endpointId" JOIN restaurants r ON r.id = e."restaurantId"`;
    const total = (await this.prisma.$queryRawUnsafe<Array<{ n: number }>>(`SELECT COUNT(*)::int AS n ${from} ${where}`, like))[0].n;
    const pg = pageOf(skip, take);
    const rows = await this.prisma.$queryRawUnsafe<Array<Omit<FailureRow, 'endpointUrl'> & { url: string }>>(
      `SELECT d.id, r.id AS "restaurantId", r.name AS "restaurantName", e.url, d.event, d.status::text AS status, d.attempts,
              d."lastStatusCode", d."lastError", d."createdAt" ${from} ${where} ORDER BY d."createdAt" DESC LIMIT ${pg.take} OFFSET ${pg.skip}`, like,
    );
    return {
      windowDays: WEBHOOK_WINDOW_DAYS, total, skip: pg.skip, take: pg.take,
      data: rows.map(({ url, ...rest }) => ({ ...rest, endpoint: safeOrigin(url) })),
    };
  }
}
