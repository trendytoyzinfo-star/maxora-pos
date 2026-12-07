/**
 * Owners, signups and onboarding. All read from existing restaurant, user, menu, table and order data
 * (raw SQL, like the rest of the platform module). Nothing here reads guests, customers or bills.
 */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import { clampInt, likeEscape } from './orders-rules';
import {
  isStuck,
  parseBlock,
  parseOnboardingNote,
  stepsDone,
  ONBOARDING_STEP_KEYS,
  type OnboardingSteps,
} from './p1-rules';

/** One SQL piece per onboarding step, for a restaurant row aliased `r`. */
const STEP_SQL = `
  EXISTS (SELECT 1 FROM menu_items mi JOIN branches b ON b.id = mi."branchId"
          WHERE b."restaurantId" = r.id) AS "menu",
  EXISTS (SELECT 1 FROM tables t JOIN floors f ON f.id = t."floorId" JOIN branches b ON b.id = f."branchId"
          WHERE b."restaurantId" = r.id) AS "tables",
  (SELECT COUNT(*) FROM users u WHERE u."restaurantId" = r.id AND u."isActive" = true) > 1 AS "staff",
  EXISTS (SELECT 1 FROM orders o JOIN branches b ON b.id = o."branchId"
          WHERE b."restaurantId" = r.id AND o.status <> 'CANCELLED') AS "firstOrder"`;

const OWNER_SQL = `(SELECT u.name FROM users u JOIN roles ro ON ro.id = u."roleId"
                    WHERE u."restaurantId" = r.id AND ro.name = 'OWNER' ORDER BY u."createdAt" ASC LIMIT 1)`;
const OWNER_PHONE_SQL = `(SELECT u.phone FROM users u JOIN roles ro ON ro.id = u."roleId"
                    WHERE u."restaurantId" = r.id AND ro.name = 'OWNER' ORDER BY u."createdAt" ASC LIMIT 1)`;

interface StepRow extends OnboardingSteps {
  id: string;
  name: string;
  status: string;
  createdAt: Date;
  trialEndsAt: Date | null;
  planName: string | null;
  ownerName: string | null;
  ownerPhone: string | null;
}

@Injectable()
export class PlatformGrowthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  // ── Owners ───────────────────────────────────────────────────────────────

  async owners(q: { search?: string; status?: string; skip?: unknown; take?: unknown }) {
    const take = clampInt(q.take, 25, 1, 100);
    const skip = clampInt(q.skip, 0, 0, 1_000_000);
    const params: unknown[] = [];
    let where = `ro.name = 'OWNER' AND r.status <> 'DELETED'`;
    const search = (q.search ?? '').trim();
    if (search) {
      params.push(`%${likeEscape(search)}%`);
      where += ` AND (u.name ILIKE $${params.length} OR u.email ILIKE $${params.length}
                  OR u.phone ILIKE $${params.length} OR r.name ILIKE $${params.length})`;
    }
    if (q.status === 'blocked') where += ` AND u."isActive" = false`;
    if (q.status === 'active') where += ` AND u."isActive" = true`;
    params.push(take, skip);
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string; name: string; email: string | null; phone: string | null; isActive: boolean;
        createdAt: Date; restaurantId: string; restaurantName: string; restaurantStatus: string;
        restaurantCount: number; total: number;
      }>
    >(
      `SELECT u.id, u.name, u.email, u.phone, u."isActive", u."createdAt",
              r.id AS "restaurantId", r.name AS "restaurantName", r.status AS "restaurantStatus",
              (SELECT COUNT(*)::int FROM users u2 JOIN roles ro2 ON ro2.id = u2."roleId"
                WHERE ro2.name = 'OWNER' AND u2.phone IS NOT NULL AND u2.phone = u.phone) AS "restaurantCount",
              COUNT(*) OVER()::int AS total
         FROM users u
         JOIN roles ro ON ro.id = u."roleId"
         JOIN restaurants r ON r.id = u."restaurantId"
        WHERE ${where}
        ORDER BY u."createdAt" DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      ...params,
    );
    return { total: rows[0]?.total ?? 0, rows: rows.map(({ total: _t, ...r }) => r) };
  }

  async setOwnerBlocked(id: string, body: unknown, actorId: string, ip?: string) {
    const parsed = parseBlock(body);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    const found = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; name: string; isActive: boolean; restaurantId: string }>
    >(
      `SELECT u.id, u.name, u."isActive", u."restaurantId" FROM users u
         JOIN roles ro ON ro.id = u."roleId" WHERE u.id = $1 AND ro.name = 'OWNER'`,
      id,
    );
    const owner = found[0];
    if (!owner) throw new NotFoundException('Owner not found');
    const { blocked, reason } = parsed.value;
    // Blocking also signs the owner out everywhere; unblocking leaves sessions alone.
    await this.prisma.$executeRawUnsafe(
      blocked
        ? `UPDATE users SET "isActive" = false, "sessionsValidFrom" = NOW() WHERE id = $1`
        : `UPDATE users SET "isActive" = true WHERE id = $1`,
      id,
    );
    await this.audit.record({
      actorId,
      action: blocked ? 'OWNER_BLOCKED' : 'OWNER_UNBLOCKED',
      entity: 'User',
      entityId: id,
      before: { isActive: owner.isActive },
      after: { isActive: !blocked, reason, restaurantId: owner.restaurantId },
      ip,
    });
    return { id, isActive: !blocked };
  }

  // ── Signups ──────────────────────────────────────────────────────────────

  async signups(rawDays: unknown) {
    const days = clampInt(rawDays, 7, 1, 90);
    const rows = await this.prisma.$queryRawUnsafe<StepRow[]>(
      `SELECT r.id, r.name, r.status, r."createdAt", r."trialEndsAt",
              (SELECT p.name FROM saas_plans p WHERE p.id = r."planId") AS "planName",
              ${OWNER_SQL} AS "ownerName", ${OWNER_PHONE_SQL} AS "ownerPhone",
              ${STEP_SQL}
         FROM restaurants r
        WHERE r.status <> 'DELETED' AND r."createdAt" >= NOW() - ($1::int * interval '1 day')
        ORDER BY r."createdAt" DESC
        LIMIT 300`,
      days,
    );
    const funnel = {
      registered: rows.length,
      menu: rows.filter((r) => r.menu).length,
      tables: rows.filter((r) => r.tables).length,
      staff: rows.filter((r) => r.staff).length,
      firstOrder: rows.filter((r) => r.firstOrder).length,
    };
    const now = Date.now();
    return {
      days,
      funnel,
      rows: rows.map((r) => ({
        ...r,
        trialEndsSoon:
          r.status === 'TRIAL' && !!r.trialEndsAt &&
          r.trialEndsAt.getTime() >= now && r.trialEndsAt.getTime() - now < 3 * 24 * 3600 * 1000,
      })),
    };
  }

  // ── Onboarding tracker ───────────────────────────────────────────────────

  async onboarding(q: { filter?: string; search?: string; skip?: unknown; take?: unknown }) {
    const take = clampInt(q.take, 25, 1, 100);
    const skip = clampInt(q.skip, 0, 0, 1_000_000);
    const params: unknown[] = [];
    let where = `r.status <> 'DELETED'`;
    const search = (q.search ?? '').trim();
    if (search) {
      params.push(`%${likeEscape(search)}%`);
      where += ` AND r.name ILIKE $${params.length}`;
    }
    const all = await this.prisma.$queryRawUnsafe<Array<StepRow & { note: string | null }>>(
      `SELECT r.id, r.name, r.status, r."createdAt", r."trialEndsAt",
              NULL::text AS "planName",
              ${OWNER_SQL} AS "ownerName", ${OWNER_PHONE_SQL} AS "ownerPhone",
              (SELECT n.note FROM platform_onboarding_notes n WHERE n."restaurantId" = r.id) AS note,
              ${STEP_SQL}
         FROM restaurants r
        WHERE ${where}
        ORDER BY r."createdAt" DESC
        LIMIT 500`,
      ...params,
    );
    const now = new Date();
    const enriched = all.map((r) => ({
      ...r,
      done: stepsDone(r),
      totalSteps: ONBOARDING_STEP_KEYS.length,
      stuck: isStuck(r, r.createdAt, now),
    }));
    const counts = {
      all: enriched.length,
      stuck: enriched.filter((r) => r.stuck).length,
      incomplete: enriched.filter((r) => r.done < r.totalSteps).length,
      done: enriched.filter((r) => r.done === r.totalSteps).length,
    };
    const filter = q.filter ?? 'incomplete';
    const picked = enriched.filter((r) =>
      filter === 'stuck' ? r.stuck
      : filter === 'done' ? r.done === r.totalSteps
      : filter === 'all' ? true
      : r.done < r.totalSteps,
    );
    return { counts, total: picked.length, rows: picked.slice(skip, skip + take) };
  }

  async setNote(restaurantId: string, body: unknown, actorId: string, ip?: string) {
    const parsed = parseOnboardingNote(body);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    const exists = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM restaurants WHERE id = $1 AND status <> 'DELETED'`,
      restaurantId,
    );
    if (!exists[0]) throw new NotFoundException('Restaurant not found');
    const note = parsed.value;
    if (note === '') {
      await this.prisma.$executeRawUnsafe(`DELETE FROM platform_onboarding_notes WHERE "restaurantId" = $1`, restaurantId);
    } else {
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO platform_onboarding_notes ("restaurantId", note, "updatedById", "updatedAt")
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT ("restaurantId") DO UPDATE SET note = $2, "updatedById" = $3, "updatedAt" = NOW()`,
        restaurantId, note, actorId,
      );
    }
    await this.audit.record({
      actorId, action: 'ONBOARDING_NOTE', entity: 'Restaurant', entityId: restaurantId,
      after: { note }, ip,
    });
    return { restaurantId, note };
  }
}
