/** Health scores: one row per restaurant, computed live from the last 7 days. Read only. */

import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { FORMULA, scoreRestaurant, type HealthBand } from './health-rules';
import { likeEscape } from './orders-rules';

interface Row {
  id: string;
  name: string;
  status: string;
  billingStatus: string;
  trialEndsAt: Date | null;
  createdAt: Date;
  orders7: number;
  ordersPrev7: number;
  openTickets: number;
  urgentTickets: number;
  ownerBlocked: boolean;
}

@Injectable()
export class PlatformHealthService {
  constructor(private readonly prisma: PrismaService) {}

  async list(band?: string, search?: string, now: Date = new Date()) {
    const like = search?.trim() ? `%${likeEscape(search.trim().slice(0, 80))}%` : null;
    const rows = await this.prisma.$queryRawUnsafe<Row[]>(
      `SELECT r.id, r.name, r.status::text AS status, r."billingStatus", r."trialEndsAt", r."createdAt",
         (SELECT COUNT(*)::int FROM orders o JOIN branches b ON b.id = o."branchId"
           WHERE b."restaurantId" = r.id AND o.status::text <> 'CANCELLED'
             AND o."createdAt" >= NOW() - interval '7 days') AS "orders7",
         (SELECT COUNT(*)::int FROM orders o JOIN branches b ON b.id = o."branchId"
           WHERE b."restaurantId" = r.id AND o.status::text <> 'CANCELLED'
             AND o."createdAt" >= NOW() - interval '14 days' AND o."createdAt" < NOW() - interval '7 days') AS "ordersPrev7",
         (SELECT COUNT(*)::int FROM platform_tickets t
           WHERE t."restaurantId" = r.id AND t.status <> 'RESOLVED') AS "openTickets",
         (SELECT COUNT(*)::int FROM platform_tickets t
           WHERE t."restaurantId" = r.id AND t.status <> 'RESOLVED' AND t.priority = 'URGENT') AS "urgentTickets",
         EXISTS (SELECT 1 FROM users u JOIN roles ro ON ro.id = u."roleId"
           WHERE u."restaurantId" = r.id AND ro.name = 'OWNER' AND u."isActive" = false) AS "ownerBlocked"
       FROM restaurants r
       WHERE r.status::text <> 'DELETED' AND ($1::text IS NULL OR r.name ILIKE $1)
       ORDER BY r.name ASC LIMIT 2000`,
      like,
    );
    const scored = rows.map((r) => {
      const s = scoreRestaurant(r, now);
      return {
        id: r.id,
        name: r.name,
        status: r.status,
        orders7: r.orders7,
        ordersPrev7: r.ordersPrev7,
        openTickets: r.openTickets,
        score: s.score,
        band: s.band,
        reasons: s.reasons,
      };
    });
    const summary = { total: scored.length, healthy: 0, watch: 0, atRisk: 0 };
    for (const r of scored) {
      if (r.band === 'HEALTHY') summary.healthy++;
      else if (r.band === 'WATCH') summary.watch++;
      else summary.atRisk++;
    }
    const wanted = (['HEALTHY', 'WATCH', 'AT_RISK'] as HealthBand[]).includes(band as HealthBand) ? band : null;
    const data = (wanted ? scored.filter((r) => r.band === wanted) : scored).sort(
      (a, b) => a.score - b.score || a.name.localeCompare(b.name),
    );
    return { summary, formula: FORMULA, data };
  }
}
