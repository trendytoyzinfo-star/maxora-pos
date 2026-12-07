/**
 * Control centre: one search box over restaurants and owners, an "extend trial" shortcut and a system status
 * panel. Suspend and support access reuse the existing endpoints, so their checks and audit stay in one place.
 */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import { extendedTrialEnd, parseExtendTrial, searchTerm } from './control-centre-rules';

@Injectable()
export class PlatformControlCentreService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  async search(q: unknown) {
    const term = searchTerm(q);
    if (!term) return { restaurants: [], owners: [] };
    const like = `%${term}%`;
    const [restaurants, owners] = await Promise.all([
      this.prisma.$queryRawUnsafe<unknown[]>(
        `SELECT r.id, r.name, r.status::text AS status, r."trialEndsAt", r."billingStatus"
           FROM restaurants r
          WHERE r.status <> 'DELETED' AND (r.name ILIKE $1 OR r.id = $2)
          ORDER BY r.name ASC LIMIT 8`,
        like, String(q).trim(),
      ),
      this.prisma.$queryRawUnsafe<unknown[]>(
        `SELECT u.id, u.name, u.email, u.phone, u."isActive", r.id AS "restaurantId", r.name AS "restaurantName"
           FROM users u JOIN roles ro ON ro.id = u."roleId" JOIN restaurants r ON r.id = u."restaurantId"
          WHERE ro.name = 'OWNER' AND r.status <> 'DELETED'
            AND (u.name ILIKE $1 OR u.email ILIKE $1 OR u.phone ILIKE $1)
          ORDER BY u.name ASC LIMIT 8`,
        like,
      ),
    ]);
    return { restaurants, owners };
  }

  async extendTrial(restaurantId: string, body: unknown, actorId: string, ip?: string) {
    let input: { days: number; reason: string };
    try {
      input = parseExtendTrial(body);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string; status: string; trialEndsAt: Date | null }>>(
      `SELECT id, status::text AS status, "trialEndsAt" FROM restaurants WHERE id = $1`,
      restaurantId,
    );
    const r = rows[0];
    if (!r || r.status === 'DELETED') throw new NotFoundException('Restaurant not found');
    if (r.status !== 'TRIAL') throw new BadRequestException('Only a restaurant on a trial can have its trial extended');
    const next = extendedTrialEnd(r.trialEndsAt, new Date(), input.days);
    await this.prisma.$executeRawUnsafe(`UPDATE restaurants SET "trialEndsAt" = $1 WHERE id = $2`, next, restaurantId);
    await this.audit.record({
      actorId, action: 'RESTAURANT_TRIAL_EXTEND', entity: 'Restaurant', entityId: restaurantId,
      before: { trialEndsAt: r.trialEndsAt }, after: { trialEndsAt: next, days: input.days, reason: input.reason }, ip,
    });
    return { trialEndsAt: next.toISOString() };
  }

  /** Cheap counts and a database ping. Each part answers on its own, so one failure does not hide the rest. */
  async status() {
    const t0 = Date.now();
    let db: { ok: boolean; ms: number; error?: string };
    try {
      await this.prisma.$queryRawUnsafe(`SELECT 1`);
      db = { ok: true, ms: Date.now() - t0 };
    } catch (e) {
      db = { ok: false, ms: Date.now() - t0, error: (e as Error).message };
    }
    const safe = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn();
      } catch {
        return fallback;
      }
    };
    const [restaurants, support, billing, sessions, live] = await Promise.all([
      safe(
        () => this.prisma.$queryRawUnsafe<Array<{ status: string; n: number }>>(
          `SELECT status::text AS status, COUNT(*)::int AS n FROM restaurants WHERE status <> 'DELETED' GROUP BY status`),
        [],
      ),
      safe(
        () => this.prisma.$queryRawUnsafe<Array<{ newTickets: number; urgent: number }>>(
          `SELECT COUNT(*) FILTER (WHERE status = 'OPEN')::int AS "newTickets",
                  COUNT(*) FILTER (WHERE status <> 'RESOLVED' AND priority = 'URGENT')::int AS urgent
             FROM platform_tickets`),
        [{ newTickets: 0, urgent: 0 }],
      ),
      safe(
        () => this.prisma.$queryRawUnsafe<Array<{ overdue: number; grace: number }>>(
          `SELECT COUNT(*) FILTER (WHERE "billingStatus" = 'OVERDUE')::int AS overdue,
                  COUNT(*) FILTER (WHERE "billingStatus" = 'GRACE')::int AS grace
             FROM restaurants WHERE status <> 'DELETED'`),
        [{ overdue: 0, grace: 0 }],
      ),
      safe(
        () => this.prisma.$queryRawUnsafe<Array<{ n: number }>>(
          `SELECT COUNT(*)::int AS n FROM support_access_sessions WHERE "endedAt" IS NULL AND "expiresAt" > (NOW() AT TIME ZONE 'UTC')`),
        [{ n: 0 }],
      ),
      safe(
        () => this.prisma.$queryRawUnsafe<Array<{ n: number }>>(
          `SELECT COUNT(*)::int AS n FROM platform_announcements
            WHERE status = 'PUBLISHED' AND "expiredAt" IS NULL
              AND ("startsAt" IS NULL OR "startsAt" <= NOW()) AND ("endsAt" IS NULL OR "endsAt" > NOW())`),
        [{ n: 0 }],
      ),
    ]);
    const by: Record<string, number> = {};
    for (const r of restaurants) by[r.status] = r.n;
    return {
      checkedAt: new Date().toISOString(),
      db,
      server: { uptimeSeconds: Math.round(process.uptime()), node: process.version, memoryMb: Math.round(process.memoryUsage().rss / 1048576) },
      restaurants: { total: Object.values(by).reduce((s, n) => s + n, 0), active: by.ACTIVE ?? 0, trial: by.TRIAL ?? 0, suspended: by.SUSPENDED ?? 0 },
      support: { newTickets: support[0]?.newTickets ?? 0, urgent: support[0]?.urgent ?? 0, liveAccessSessions: sessions[0]?.n ?? 0 },
      billing: { overdue: billing[0]?.overdue ?? 0, grace: billing[0]?.grace ?? 0 },
      liveAnnouncements: live[0]?.n ?? 0,
    };
  }
}
