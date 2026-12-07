/**
 * SaaS plans, restaurant plan assignment and trials.
 * Raw SQL, matching the rest of the platform module.
 */

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import { IST_DAY_START_SQL } from './orders-rules';
import {
  GRACE_DAYS,
  addDays,
  parsePlan,
  trialState,
  type PlanInput,
} from './plan-rules';

export interface PlanRow extends PlanInput {
  id: string;
}

interface RestaurantPlanRow {
  id: string;
  status: string;
  planId: string | null;
  trialEndsAt: Date | null;
}

const PLAN_COLUMNS = `id, name, "monthlyPriceInr", "maxBranches", "maxStaff", "maxTables", "trialDays", active`;

@Injectable()
export class PlatformPlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  // ── Plans ────────────────────────────────────────────────────────────────

  list() {
    return this.prisma.$queryRawUnsafe<Array<PlanRow & { restaurantCount: number }>>(
      `SELECT ${PLAN_COLUMNS},
         (SELECT COUNT(*)::int FROM restaurants r
          WHERE r."planId" = saas_plans.id AND r.status <> 'DELETED') AS "restaurantCount"
       FROM saas_plans ORDER BY active DESC, "monthlyPriceInr" ASC, name ASC`,
    );
  }

  async create(body: unknown, actorId: string, ip?: string) {
    const plan = this.parse(body);
    await this.assertNameFree(plan.name);
    const id = randomUUID();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO saas_plans (${PLAN_COLUMNS})
       VALUES ($1, $2, $3::int, $4::int, $5::int, $6::int, $7::int, $8::boolean)`,
      id, ...this.values(plan),
    );
    await this.audit.record({
      actorId, action: 'PLAN_CREATE', entity: 'SaasPlan', entityId: id, after: plan, ip,
    });
    return { id, ...plan };
  }

  /** Partial update; deactivating is `{ active: false }`. Plans are never deleted. */
  async update(id: string, body: unknown, actorId: string, ip?: string) {
    const before = await this.findPlan(id);
    const plan = this.parse({ ...before, ...(body as object) });
    await this.assertNameFree(plan.name, id);
    await this.prisma.$executeRawUnsafe(
      `UPDATE saas_plans SET name = $2, "monthlyPriceInr" = $3::int, "maxBranches" = $4::int,
         "maxStaff" = $5::int, "maxTables" = $6::int, "trialDays" = $7::int, active = $8::boolean
       WHERE id = $1`,
      id, ...this.values(plan),
    );
    await this.audit.record({
      actorId, action: 'PLAN_UPDATE', entity: 'SaasPlan', entityId: id, before, after: plan, ip,
    });
    return { id, ...plan };
  }

  // ── Restaurant subscription ──────────────────────────────────────────────

  async subscription(restaurantId: string) {
    const r = await this.findRestaurant(restaurantId);
    const plan = r.planId ? await this.findPlan(r.planId) : null;
    const usage = await this.prisma.$queryRawUnsafe<
      Array<{ branches: number; staff: number; tables: number }>
    >(
      `SELECT
        (SELECT COUNT(*)::int FROM branches WHERE "restaurantId" = $1) AS branches,
        (SELECT COUNT(*)::int FROM users WHERE "restaurantId" = $1 AND "isActive" = true) AS staff,
        (SELECT COUNT(*)::int FROM tables t
           JOIN floors f ON f.id = t."floorId"
           JOIN branches b ON b.id = f."branchId"
          WHERE b."restaurantId" = $1) AS tables`,
      restaurantId,
    );
    return {
      plan,
      status: r.status,
      trialState: trialState(r.trialEndsAt),
      trialEndsAt: r.trialEndsAt?.toISOString() ?? null,
      graceDays: GRACE_DAYS,
      usage: usage[0]!,
    };
  }

  async assign(restaurantId: string, body: unknown, actorId: string, ip?: string) {
    const { planId, startTrial } = (body ?? {}) as {
      planId?: unknown;
      startTrial?: unknown;
    };
    if (planId !== null && typeof planId !== 'string') {
      throw new BadRequestException('planId is required (use null to remove the plan)');
    }
    const r = await this.findRestaurant(restaurantId);
    this.assertNotDeleted(r);

    let status = r.status;
    let trialEndsAt = r.trialEndsAt;

    if (planId === null) {
      trialEndsAt = null;
      if (status === 'TRIAL') status = 'ACTIVE';
    } else {
      const plan = await this.findPlan(planId);
      if (!plan.active && planId !== r.planId) {
        throw new BadRequestException('This plan is deactivated');
      }
      if (startTrial === true) {
        if (status !== 'ACTIVE') {
          throw new BadRequestException('A trial can only be started for an active restaurant');
        }
        if (plan.trialDays < 1) {
          throw new BadRequestException('This plan has no trial days');
        }
        status = 'TRIAL';
        trialEndsAt = addDays(new Date(), plan.trialDays);
      }
    }

    await this.save(restaurantId, planId, status, trialEndsAt);
    await this.audit.record({
      actorId, action: 'RESTAURANT_PLAN_CHANGE', entity: 'Restaurant', entityId: restaurantId,
      before: { planId: r.planId, status: r.status, trialEndsAt: r.trialEndsAt },
      after: { planId, status, trialEndsAt },
      ip,
    });
    return { ok: true };
  }

  async extendTrial(restaurantId: string, body: unknown, actorId: string, ip?: string) {
    const days = (body as { days?: unknown } | undefined)?.days;
    if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 90) {
      throw new BadRequestException('days must be a whole number from 1 to 90');
    }
    const r = await this.findOnTrial(restaurantId);
    // Extend from today if the trial already ended, otherwise from its end date.
    const from = new Date(Math.max(Date.now(), r.trialEndsAt!.getTime()));
    const trialEndsAt = addDays(from, days);
    await this.save(restaurantId, r.planId, r.status, trialEndsAt);
    await this.audit.record({
      actorId, action: 'RESTAURANT_TRIAL_EXTEND', entity: 'Restaurant', entityId: restaurantId,
      before: { trialEndsAt: r.trialEndsAt }, after: { trialEndsAt, days }, ip,
    });
    return { ok: true };
  }

  /** Ends the trial and makes the restaurant a regular active customer. */
  async endTrial(restaurantId: string, actorId: string, ip?: string) {
    const r = await this.findOnTrial(restaurantId);
    await this.save(restaurantId, r.planId, 'ACTIVE', null);
    await this.audit.record({
      actorId, action: 'RESTAURANT_TRIAL_END', entity: 'Restaurant', entityId: restaurantId,
      before: { trialEndsAt: r.trialEndsAt }, after: { status: 'ACTIVE' }, ip,
    });
    return { ok: true };
  }

  // ── Dashboard ────────────────────────────────────────────────────────────

  async kpi() {
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{ live: number; trials: number; expired: number; openTickets?: number }>
    >(
      `SELECT
        COUNT(*) FILTER (WHERE status = 'ACTIVE')::int AS live,
        COUNT(*) FILTER (WHERE status = 'TRIAL' AND ("trialEndsAt" IS NULL OR "trialEndsAt" >= $1::timestamp))::int AS trials,
        COUNT(*) FILTER (WHERE status = 'TRIAL' AND "trialEndsAt" < $1::timestamp)::int AS expired,
        (SELECT COUNT(*)::int FROM platform_tickets WHERE status <> 'RESOLVED') AS "openTickets"
       FROM restaurants`,
      new Date(),
    );
    // MRR: monthly price (GST-exclusive, INR) of active restaurants with a priced plan.
    const mrr = await this.prisma.$queryRawUnsafe<Array<{ total: number; late: number }>>(
      `SELECT
        COALESCE(SUM(p."monthlyPriceInr") FILTER (WHERE r.status = 'ACTIVE'), 0)::int AS total,
        COUNT(*) FILTER (WHERE r."billingStatus" IN ('OVERDUE','GRACE') AND r.status <> 'DELETED')::int AS late
       FROM restaurants r LEFT JOIN saas_plans p ON p.id = r."planId"`,
    );
    // Orders placed since midnight IST today (not cancelled), across all restaurants that are not deleted.
    const orders = await this.prisma.$queryRawUnsafe<Array<{ n: number }>>(
      `SELECT COUNT(*) FILTER (WHERE o.status <> 'CANCELLED')::int AS n
       FROM orders o
       JOIN branches b ON b.id = o."branchId"
       JOIN restaurants r ON r.id = b."restaurantId"
       WHERE r.status::text <> 'DELETED' AND o."createdAt" >= ${IST_DAY_START_SQL}`,
    );
    return {
      liveRestaurants: rows[0]?.live ?? 0,
      trials: rows[0]?.trials ?? 0,
      graceRestricted: (rows[0]?.expired ?? 0) + (mrr[0]?.late ?? 0),
      mrr: mrr[0]?.total ?? 0,
      ordersToday: orders[0]?.n ?? 0,
      // Tickets that are not resolved yet (Open or Pending)
      openTickets: rows[0]?.openTickets ?? 0,
    };
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  private parse(body: unknown): PlanInput {
    try {
      return parsePlan(body);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  private values(p: PlanInput) {
    return [p.name, p.monthlyPriceInr, p.maxBranches, p.maxStaff, p.maxTables, p.trialDays, p.active];
  }

  private async assertNameFree(name: string, exceptId = '') {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM saas_plans WHERE LOWER(name) = LOWER($1) AND id <> $2 LIMIT 1`,
      name, exceptId,
    );
    if (rows[0]) throw new BadRequestException('A plan with this name already exists');
  }

  private async findPlan(id: string): Promise<PlanRow> {
    const rows = await this.prisma.$queryRawUnsafe<PlanRow[]>(
      `SELECT ${PLAN_COLUMNS} FROM saas_plans WHERE id = $1 LIMIT 1`,
      id,
    );
    if (!rows[0]) throw new NotFoundException('Plan not found');
    return rows[0];
  }

  private async findRestaurant(id: string): Promise<RestaurantPlanRow> {
    const rows = await this.prisma.$queryRawUnsafe<RestaurantPlanRow[]>(
      `SELECT id, status::text AS status, "planId", "trialEndsAt" FROM restaurants WHERE id = $1 LIMIT 1`,
      id,
    );
    if (!rows[0]) throw new NotFoundException('Restaurant not found');
    return rows[0];
  }

  private async findOnTrial(id: string) {
    const r = await this.findRestaurant(id);
    if (r.status !== 'TRIAL' || !r.trialEndsAt) {
      throw new BadRequestException('Restaurant is not on a trial');
    }
    return r;
  }

  private assertNotDeleted(r: RestaurantPlanRow) {
    if (r.status === 'DELETED') {
      throw new BadRequestException('Cannot change a deleted restaurant');
    }
  }

  private async save(id: string, planId: string | null, status: string, trialEndsAt: Date | null) {
    await this.prisma.$executeRawUnsafe(
      `UPDATE restaurants SET "planId" = $2, status = $3::"RestaurantStatus", "trialEndsAt" = $4::timestamp WHERE id = $1`,
      id, planId, status, trialEndsAt,
    );
  }
}
