/**
 * Extra data for the Super Admin dashboard: billing of the last 6 months, the restaurants with the
 * lowest health scores, and the open ops tasks. Read-only. A card the person's role may not open is returned as null.
 */

import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformHealthService } from './platform-health.service';
import {
  ATTENTION_LIMIT,
  BILLING_ROLES,
  HEALTH_ROLES,
  TASK_LIMIT,
  TASK_ROLES,
  canSee,
  lastMonths,
  mergeBilling,
  type MonthRow,
} from './dashboard-rules';

const NOW_UTC = `(now() AT TIME ZONE 'UTC')`;
const MONTHS = 6;

@Injectable()
export class PlatformDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly health: PlatformHealthService,
  ) {}

  async extras(role: string, now: Date = new Date()) {
    // One after the other: the queries are small, and the order stays the same on every run.
    const billing = canSee(BILLING_ROLES, role) ? await this.billing(now) : null;
    const attention = canSee(HEALTH_ROLES, role) ? await this.attention(now) : null;
    const tasks = canSee(TASK_ROLES, role) ? await this.tasks() : null;
    return { billing, attention, tasks };
  }

  /** Invoiced (with GST) and collected per month, for the last 6 months. */
  private async billing(now: Date) {
    const months = lastMonths(MONTHS, now);
    const start = `${months[0]}-01`;
    const billed = await this.prisma.$queryRawUnsafe<MonthRow[]>(
      `SELECT to_char("periodStart", 'YYYY-MM') AS month, (COALESCE(SUM("totalPaise"), 0) / 100.0)::float8 AS amount
       FROM saas_invoices
       WHERE status <> 'VOID' AND "periodStart" >= $1::date
       GROUP BY 1`,
      start,
    );
    const collected = await this.prisma.$queryRawUnsafe<MonthRow[]>(
      `SELECT to_char((p."receivedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month,
              (COALESCE(SUM(p."amountPaise"), 0) / 100.0)::float8 AS amount
       FROM saas_payments p
       JOIN saas_invoices i ON i.id = p."invoiceId"
       WHERE i.status <> 'VOID' AND p."receivedAt" >= $1::date
       GROUP BY 1`,
      start,
    );
    const rows = mergeBilling(months, billed ?? [], collected ?? []);
    return {
      months: rows,
      totals: {
        billed: Math.round(rows.reduce((n, r) => n + r.billed, 0) * 100) / 100,
        collected: Math.round(rows.reduce((n, r) => n + r.collected, 0) * 100) / 100,
      },
    };
  }

  /** Restaurants that are not Healthy, lowest score first. */
  private async attention(now: Date) {
    const { summary, data } = await this.health.list(undefined, undefined, now);
    return {
      summary,
      items: data
        .filter((r) => r.band !== 'HEALTHY')
        .slice(0, ATTENTION_LIMIT)
        .map((r) => ({
          id: r.id,
          name: r.name,
          score: r.score,
          band: r.band,
          reason: r.reasons[0]?.label ?? null,
        })),
    };
  }

  /** Open tasks (not done): urgent ones first, then the soonest due. */
  private async tasks() {
    const counts = await this.prisma.$queryRawUnsafe<Array<{ open: number; overdue: number }>>(
      `SELECT COUNT(*)::int AS open,
              COUNT(*) FILTER (WHERE "dueAt" IS NOT NULL AND "dueAt" < ${NOW_UTC})::int AS overdue
       FROM platform_ops_tasks WHERE status <> 'DONE'`,
    );
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; title: string; priority: string; status: string; dueAt: Date | null; restaurantName: string | null }>
    >(
      `SELECT t.id, t.title, t.priority, t.status, t."dueAt", r.name AS "restaurantName"
       FROM platform_ops_tasks t
       LEFT JOIN restaurants r ON r.id = t."restaurantId"
       WHERE t.status <> 'DONE'
       ORDER BY (t.priority = 'HIGH') DESC, t."dueAt" ASC NULLS LAST, t."createdAt" ASC
       LIMIT ${TASK_LIMIT}`,
    );
    return {
      open: counts[0]?.open ?? 0,
      overdue: counts[0]?.overdue ?? 0,
      items: rows.map((t) => ({
        id: t.id,
        title: t.title,
        priority: t.priority,
        status: t.status,
        dueAt: t.dueAt ? new Date(t.dueAt).toISOString() : null,
        restaurant: t.restaurantName,
      })),
    };
  }
}
