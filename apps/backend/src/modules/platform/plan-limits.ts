/**
 * Plan limit enforcement used by the restaurant app when staff or tables are
 * added. A restaurant without a plan is never limited. A restricted (expired
 * trial) restaurant cannot add more, but nothing else stops working.
 */

import { ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import { trialState } from './plan-rules';

export type LimitedResource = 'staff' | 'tables';

const COUNT_SQL: Record<LimitedResource, string> = {
  staff: `SELECT COUNT(*) AS count FROM users
          WHERE "restaurantId" = $1 AND "isActive" = true`,
  tables: `SELECT COUNT(*) AS count FROM tables t
           JOIN floors f ON f.id = t."floorId"
           JOIN branches b ON b.id = f."branchId"
           WHERE b."restaurantId" = $1`,
};

export async function assertPlanAllows(
  prisma: PrismaService,
  restaurantId: string,
  resource: LimitedResource,
  adding = 1,
): Promise<void> {
  const rows = await prisma.$queryRawUnsafe<
    Array<{
      planName: string;
      maxStaff: number | null;
      maxTables: number | null;
      trialEndsAt: Date | null;
    }>
  >(
    `SELECT p.name AS "planName", p."maxStaff", p."maxTables", r."trialEndsAt"
     FROM restaurants r
     JOIN saas_plans p ON p.id = r."planId"
     WHERE r.id = $1`,
    restaurantId,
  );
  const plan = rows[0];
  if (!plan) return;

  if (trialState(plan.trialEndsAt) === 'RESTRICTED') {
    throw new ForbiddenException(
      `Your free trial has ended, so new ${resource} cannot be added. Contact Maxora support to activate your plan.`,
    );
  }

  const max = resource === 'staff' ? plan.maxStaff : plan.maxTables;
  if (max === null) return;

  const counted = await prisma.$queryRawUnsafe<Array<{ count: bigint }>>(
    COUNT_SQL[resource],
    restaurantId,
  );
  if (Number(counted[0]?.count ?? 0) + adding > max) {
    throw new ForbiddenException(
      `Your ${plan.planName} plan allows up to ${max} ${resource}. Contact Maxora support to upgrade.`,
    );
  }
}
