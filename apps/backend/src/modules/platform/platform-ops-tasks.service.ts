/** Ops tasks: the team's board. Raw SQL like the rest of the platform module; every change is audited. */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import { healthTaskTitle, parseNewTask, parseTaskPatch, type TaskPatch } from './ops-task-rules';
import { scoreRestaurant } from './health-rules';

const SELECT = `
  SELECT t.id, t.title, t.details, t.status, t.priority, t.source, t."restaurantId", t."assigneeId",
         t."dueAt", t."createdAt", t."updatedAt", t."doneAt",
         r.name AS "restaurantName", a.name AS "assigneeName", c.name AS "createdByName"
    FROM platform_ops_tasks t
    LEFT JOIN restaurants r ON r.id = t."restaurantId"
    LEFT JOIN platform_users a ON a.id = t."assigneeId"
    LEFT JOIN platform_users c ON c.id = t."createdBy"`;

@Injectable()
export class PlatformOpsTasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  private parse<T>(fn: () => T): T {
    try {
      return fn();
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  /** Open tasks all show; finished ones only for the last 30 days. */
  list() {
    return this.prisma.$queryRawUnsafe<unknown[]>(
      `${SELECT}
        WHERE t.status <> 'DONE' OR t."doneAt" >= NOW() - interval '30 days'
        ORDER BY CASE t.priority WHEN 'HIGH' THEN 0 WHEN 'NORMAL' THEN 1 ELSE 2 END, t."createdAt" DESC
        LIMIT 500`,
    );
  }

  async options() {
    const [restaurants, assignees] = await Promise.all([
      this.prisma.$queryRawUnsafe<Array<{ id: string; name: string; status: string }>>(
        `SELECT id, name, status::text AS status FROM restaurants WHERE status <> 'DELETED' ORDER BY name LIMIT 500`,
      ),
      this.prisma.$queryRawUnsafe<Array<{ id: string; name: string; role: string }>>(
        `SELECT id, name, role FROM platform_users WHERE status = 'ACTIVE' ORDER BY name ASC`,
      ),
    ]);
    return { restaurants, assignees };
  }

  private async get(id: string) {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(`${SELECT} WHERE t.id = $1`, id);
    if (!rows[0]) throw new NotFoundException('Task not found');
    return rows[0];
  }

  private async assertLinks(restaurantId: string | null, assigneeId: string | null) {
    if (restaurantId) {
      const r = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM restaurants WHERE id = $1 AND status <> 'DELETED'`,
        restaurantId,
      );
      if (!r[0]) throw new BadRequestException('Restaurant not found');
    }
    if (assigneeId) {
      const u = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM platform_users WHERE id = $1 AND status = 'ACTIVE'`,
        assigneeId,
      );
      if (!u[0]) throw new BadRequestException('That team member is not active');
    }
  }

  async create(body: unknown, actorId: string, ip?: string) {
    const t = this.parse(() => parseNewTask(body));
    await this.assertLinks(t.restaurantId, t.assigneeId);
    // One open check-in task per restaurant is enough: a second click opens the same one.
    if (t.source === 'HEALTH' && t.restaurantId) {
      const dup = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM platform_ops_tasks WHERE "restaurantId" = $1 AND source = 'HEALTH' AND status <> 'DONE' LIMIT 1`,
        t.restaurantId,
      );
      if (dup[0]) return { ...(await this.get(dup[0].id)), duplicate: true };
    }
    const id = randomUUID();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_ops_tasks (id, title, details, priority, source, "restaurantId", "assigneeId", "dueAt", "createdBy")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      id, t.title, t.details, t.priority, t.source, t.restaurantId, t.assigneeId, t.dueAt, actorId,
    );
    await this.audit.record({
      actorId, action: 'OPS_TASK_CREATE', entity: 'OpsTask', entityId: id,
      after: { title: t.title, priority: t.priority, restaurantId: t.restaurantId, assigneeId: t.assigneeId, source: t.source },
      ip,
    });
    return this.get(id);
  }

  /** A task for an at-risk restaurant: the title and score come from the server, not the browser. */
  async createFromHealth(restaurantId: string, actorId: string, ip?: string) {
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; name: string; status: string; billingStatus: string; trialEndsAt: Date | null; createdAt: Date }>
    >(
      `SELECT id, name, status::text AS status, "billingStatus", "trialEndsAt", "createdAt"
         FROM restaurants WHERE id = $1 AND status <> 'DELETED'`,
      restaurantId,
    );
    const r = rows[0];
    if (!r) throw new NotFoundException('Restaurant not found');
    const f = await this.prisma.$queryRawUnsafe<Array<{ orders7: number; ordersPrev7: number; openTickets: number; urgentTickets: number; ownerBlocked: boolean }>>(
      `SELECT
         (SELECT COUNT(*)::int FROM orders o JOIN branches b ON b.id = o."branchId"
           WHERE b."restaurantId" = $1 AND o.status::text <> 'CANCELLED' AND o."createdAt" >= NOW() - interval '7 days') AS "orders7",
         (SELECT COUNT(*)::int FROM orders o JOIN branches b ON b.id = o."branchId"
           WHERE b."restaurantId" = $1 AND o.status::text <> 'CANCELLED'
             AND o."createdAt" >= NOW() - interval '14 days' AND o."createdAt" < NOW() - interval '7 days') AS "ordersPrev7",
         (SELECT COUNT(*)::int FROM platform_tickets WHERE "restaurantId" = $1 AND status <> 'RESOLVED') AS "openTickets",
         (SELECT COUNT(*)::int FROM platform_tickets WHERE "restaurantId" = $1 AND status <> 'RESOLVED' AND priority = 'URGENT') AS "urgentTickets",
         EXISTS (SELECT 1 FROM users u JOIN roles ro ON ro.id = u."roleId"
           WHERE u."restaurantId" = $1 AND ro.name = 'OWNER' AND u."isActive" = false) AS "ownerBlocked"`,
      restaurantId,
    );
    const s = scoreRestaurant({ ...r, ...f[0] });
    return this.create(
      { title: healthTaskTitle(r.name, s.score), details: s.reasons.map((x) => `${x.label} (${x.points})`).join('\n'), priority: s.score < 50 ? 'HIGH' : 'NORMAL', restaurantId, source: 'HEALTH' },
      actorId,
      ip,
    );
  }

  async update(id: string, body: unknown, actorId: string, ip?: string) {
    const before = await this.get(id);
    const p: TaskPatch = this.parse(() => parseTaskPatch(body));
    if ('assigneeId' in p) await this.assertLinks(null, p.assigneeId ?? null);
    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (col: string, val: unknown) => {
      params.push(val);
      sets.push(`"${col}" = ${params.length}`);
    };
    if (p.title !== undefined) add('title', p.title);
    if (p.details !== undefined) add('details', p.details);
    if (p.priority !== undefined) add('priority', p.priority);
    if ('assigneeId' in p) add('assigneeId', p.assigneeId ?? null);
    if ('dueAt' in p) add('dueAt', p.dueAt ?? null);
    if (p.status !== undefined) {
      add('status', p.status);
      sets.push(p.status === 'DONE' ? `"doneAt" = NOW()` : `"doneAt" = NULL`);
    }
    sets.push(`"updatedAt" = NOW()`);
    await this.prisma.$executeRawUnsafe(`UPDATE platform_ops_tasks SET ${sets.join(', ')} WHERE id = $1`, ...params);
    await this.audit.record({
      actorId, action: 'OPS_TASK_UPDATE', entity: 'OpsTask', entityId: id,
      before: { title: before.title, status: before.status, priority: before.priority, assigneeId: before.assigneeId },
      after: { ...p, dueAt: p.dueAt ? p.dueAt.toISOString() : p.dueAt },
      ip,
    });
    return this.get(id);
  }

  async remove(id: string, actorId: string, ip?: string) {
    const t = await this.get(id);
    await this.prisma.$executeRawUnsafe(`DELETE FROM platform_ops_tasks WHERE id = $1`, id);
    await this.audit.record({
      actorId, action: 'OPS_TASK_DELETE', entity: 'OpsTask', entityId: id,
      before: { title: t.title, status: t.status, restaurantId: t.restaurantId }, ip,
    });
    return { deleted: true };
  }
}
