/**
 * Support tickets and feedback. Staff of the platform log them (for example after a phone call);
 * a restaurant-side "Help" form can post into the same tables later.
 */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import { clampInt, likeEscape } from './orders-rules';
import {
  FEEDBACK_STATUSES,
  FEEDBACK_TYPES,
  TICKET_ASSIGNEE_ROLES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  parseFeedbackReply,
  parseFeedbackStatus,
  parseMessage,
  parseNewFeedback,
  parseNewTicket,
  parseTicketPatch,
  resolveProblem,
} from './p1-rules';

interface TicketRow {
  id: string;
  number: number;
  restaurantId: string | null;
  restaurantName: string | null;
  subject: string;
  status: string;
  priority: string;
  assigneeId: string | null;
  assigneeName: string | null;
  resolution: string | null;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
  requesterName: string | null;
  source: string;
}

const TICKET_SELECT = `
  t.id, t.number, t."restaurantId", r.name AS "restaurantName", t.subject, t.status, t.priority,
  t."assigneeId", a.name AS "assigneeName", t.resolution, t."createdAt", t."updatedAt", t."resolvedAt",
  t."requesterName", t.source`;
const TICKET_FROM = `
  FROM platform_tickets t
  LEFT JOIN restaurants r ON r.id = t."restaurantId"
  LEFT JOIN platform_users a ON a.id = t."assigneeId"`;

@Injectable()
export class PlatformTicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  /** Numbers for the sidebar badges: tickets nobody has picked up yet, new feedback, urgent ones. */
  async summary() {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ newTickets: number; urgent: number; newFeedback: number }>>(
      `SELECT
         (SELECT COUNT(*)::int FROM platform_tickets WHERE status = 'OPEN') AS "newTickets",
         (SELECT COUNT(*)::int FROM platform_tickets WHERE status <> 'RESOLVED' AND priority IN ('HIGH','URGENT')) AS "urgent",
         (SELECT COUNT(*)::int FROM platform_feedback WHERE status = 'NEW') AS "newFeedback"`,
    );
    return rows[0] ?? { newTickets: 0, urgent: 0, newFeedback: 0 };
  }

  // ── Tickets ──────────────────────────────────────────────────────────────

  async list(
    q: { status?: string; priority?: string; assignee?: string; search?: string; skip?: unknown; take?: unknown },
    me: string,
  ) {
    const take = clampInt(q.take, 25, 1, 100);
    const skip = clampInt(q.skip, 0, 0, 1_000_000);
    const params: unknown[] = [];
    const where: string[] = ['TRUE'];
    if (q.status && (TICKET_STATUSES as readonly string[]).includes(q.status)) {
      params.push(q.status); where.push(`t.status = $${params.length}`);
    } else if (q.status === 'ACTIVE') {
      where.push(`t.status <> 'RESOLVED'`);
    }
    if (q.priority && (TICKET_PRIORITIES as readonly string[]).includes(q.priority)) {
      params.push(q.priority); where.push(`t.priority = $${params.length}`);
    }
    if (q.assignee === 'me') { params.push(me); where.push(`t."assigneeId" = $${params.length}`); }
    if (q.assignee === 'unassigned') where.push(`t."assigneeId" IS NULL`);
    const search = (q.search ?? '').trim();
    if (search) {
      params.push(`%${likeEscape(search)}%`);
      let clause = `t.subject ILIKE $${params.length} OR r.name ILIKE $${params.length} OR t."requesterName" ILIKE $${params.length}`;
      const digits = search.replace(/\D/g, '');
      if (digits && digits.length <= 9) {
        params.push(Number(digits));
        clause += ` OR t.number = $${params.length}`;
      }
      where.push(`(${clause})`);
    }
    params.push(take, skip);
    const rows = await this.prisma.$queryRawUnsafe<Array<TicketRow & { total: number }>>(
      `SELECT ${TICKET_SELECT}, COUNT(*) OVER()::int AS total ${TICKET_FROM}
        WHERE ${where.join(' AND ')}
        ORDER BY (t.status = 'RESOLVED') ASC,
                 CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END,
                 t."updatedAt" DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      ...params,
    );
    const counts = await this.prisma.$queryRawUnsafe<Array<{ status: string; n: number }>>(
      `SELECT status, COUNT(*)::int AS n FROM platform_tickets GROUP BY status`,
    );
    return {
      total: rows[0]?.total ?? 0,
      counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
      rows: rows.map(({ total: _t, ...r }) => r),
    };
  }

  async get(id: string) {
    const rows = await this.prisma.$queryRawUnsafe<TicketRow[]>(
      `SELECT ${TICKET_SELECT} ${TICKET_FROM} WHERE t.id = $1`, id,
    );
    if (!rows[0]) throw new NotFoundException('Ticket not found');
    const messages = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; kind: string; body: string; createdAt: Date; authorId: string | null; authorName: string | null; authorType: string }>
    >(
      `SELECT m.id, m.kind, m.body, m."createdAt", m."authorId", m."authorType", COALESCE(u.name, m."authorName") AS "authorName"
         FROM platform_ticket_messages m LEFT JOIN platform_users u ON u.id = m."authorId"
        WHERE m."ticketId" = $1 ORDER BY m."createdAt" ASC`,
      id,
    );
    return { ...rows[0], messages };
  }

  /** People a ticket can be assigned to (active, with a support-capable role). */
  assignees() {
    return this.prisma.$queryRawUnsafe<Array<{ id: string; name: string; role: string }>>(
      `SELECT id, name, role FROM platform_users
        WHERE status = 'ACTIVE' AND role = ANY($1::text[]) ORDER BY name ASC`,
      [...TICKET_ASSIGNEE_ROLES],
    );
  }

  private async assertRestaurant(restaurantId: string | null) {
    if (!restaurantId) return;
    const r = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM restaurants WHERE id = $1`, restaurantId,
    );
    if (!r[0]) throw new BadRequestException('That restaurant does not exist.');
  }

  private async assertAssignee(assigneeId: string | null) {
    if (!assigneeId) return;
    const ok = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM platform_users WHERE id = $1 AND status = 'ACTIVE' AND role = ANY($2::text[])`,
      assigneeId, [...TICKET_ASSIGNEE_ROLES],
    );
    if (!ok[0]) throw new BadRequestException('That person cannot be assigned tickets.');
  }

  async create(body: unknown, actorId: string, ip?: string) {
    const parsed = parseNewTicket(body);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    const t = parsed.value;
    await this.assertRestaurant(t.restaurantId);
    const id = randomUUID();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_tickets (id, "restaurantId", subject, priority, "createdById")
       VALUES ($1, $2, $3, $4, $5)`,
      id, t.restaurantId, t.subject, t.priority, actorId,
    );
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_ticket_messages (id, "ticketId", "authorId", kind, body) VALUES ($1, $2, $3, 'REPLY', $4)`,
      randomUUID(), id, actorId, t.message,
    );
    await this.audit.record({
      actorId, action: 'TICKET_CREATED', entity: 'Ticket', entityId: id,
      after: { subject: t.subject, priority: t.priority, restaurantId: t.restaurantId }, ip,
    });
    return this.get(id);
  }

  async patch(id: string, body: unknown, actorId: string, ip?: string) {
    const parsed = parseTicketPatch(body);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    const patch = parsed.value;
    const before = await this.get(id);
    const problem = resolveProblem(before.status, patch);
    if (problem) throw new BadRequestException(problem);
    if (patch.assigneeId !== undefined) await this.assertAssignee(patch.assigneeId);

    const sets: string[] = [`"updatedAt" = NOW()`];
    const params: unknown[] = [id];
    const add = (col: string, v: unknown) => { params.push(v); sets.push(`${col} = $${params.length}`); };
    if (patch.priority !== undefined) add('priority', patch.priority);
    if (patch.assigneeId !== undefined) add('"assigneeId"', patch.assigneeId);
    if (patch.status !== undefined) {
      add('status', patch.status);
      if (patch.status === 'RESOLVED') {
        sets.push(`"resolvedAt" = NOW()`);
        if (before.status !== 'RESOLVED') add('resolution', patch.resolution ?? '');
      } else {
        sets.push(`"resolvedAt" = NULL`);
      }
    }
    await this.prisma.$executeRawUnsafe(`UPDATE platform_tickets SET ${sets.join(', ')} WHERE id = $1`, ...params);
    const resolving = patch.status === 'RESOLVED' && before.status !== 'RESOLVED';
    await this.audit.record({
      actorId,
      action: resolving ? 'TICKET_RESOLVED' : 'TICKET_UPDATED',
      entity: 'Ticket', entityId: id,
      before: { status: before.status, priority: before.priority, assigneeId: before.assigneeId },
      after: patch as object, ip,
    });
    return this.get(id);
  }

  async addMessage(id: string, body: unknown, actorId: string) {
    const parsed = parseMessage(body);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    await this.get(id);
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_ticket_messages (id, "ticketId", "authorId", kind, body) VALUES ($1, $2, $3, $4, $5)`,
      randomUUID(), id, actorId, parsed.value.kind, parsed.value.body,
    );
    await this.prisma.$executeRawUnsafe(`UPDATE platform_tickets SET "updatedAt" = NOW() WHERE id = $1`, id);
    return this.get(id);
  }

  // ── Feedback ─────────────────────────────────────────────────────────────

  async listFeedback(q: { type?: string; status?: string; search?: string; skip?: unknown; take?: unknown }) {
    const take = clampInt(q.take, 25, 1, 100);
    const skip = clampInt(q.skip, 0, 0, 1_000_000);
    const params: unknown[] = [];
    const where: string[] = ['TRUE'];
    if (q.type && (FEEDBACK_TYPES as readonly string[]).includes(q.type)) { params.push(q.type); where.push(`f.type = $${params.length}`); }
    if (q.status && (FEEDBACK_STATUSES as readonly string[]).includes(q.status)) { params.push(q.status); where.push(`f.status = $${params.length}`); }
    const search = (q.search ?? '').trim();
    if (search) {
      params.push(`%${likeEscape(search)}%`);
      where.push(`(f.message ILIKE $${params.length} OR r.name ILIKE $${params.length} OR f."senderName" ILIKE $${params.length})`);
    }
    params.push(take, skip);
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string; restaurantId: string | null; restaurantName: string | null; type: string; rating: number | null;
        message: string; status: string; ticketId: string | null; createdAt: Date; total: number;
        senderName: string | null; source: string; reply: string | null; repliedAt: Date | null;
      }>
    >(
      `SELECT f.id, f."restaurantId", r.name AS "restaurantName", f.type, f.rating, f.message, f.status,
              f."ticketId", f."createdAt", f."senderName", f.source, f.reply, f."repliedAt", COUNT(*) OVER()::int AS total
         FROM platform_feedback f LEFT JOIN restaurants r ON r.id = f."restaurantId"
        WHERE ${where.join(' AND ')}
        ORDER BY (f.status = 'NEW') DESC, f."createdAt" DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      ...params,
    );
    const counts = await this.prisma.$queryRawUnsafe<Array<{ status: string; n: number }>>(
      `SELECT status, COUNT(*)::int AS n FROM platform_feedback GROUP BY status`,
    );
    return {
      total: rows[0]?.total ?? 0,
      counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
      rows: rows.map(({ total: _t, ...r }) => r),
    };
  }

  async createFeedback(body: unknown, actorId: string, ip?: string) {
    const parsed = parseNewFeedback(body);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    const f = parsed.value;
    await this.assertRestaurant(f.restaurantId);
    const id = randomUUID();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_feedback (id, "restaurantId", type, rating, message, "createdById")
       VALUES ($1, $2, $3, $4, $5, $6)`,
      id, f.restaurantId, f.type, f.rating, f.message, actorId,
    );
    await this.audit.record({
      actorId, action: 'FEEDBACK_CREATED', entity: 'Feedback', entityId: id,
      after: { type: f.type, rating: f.rating, restaurantId: f.restaurantId }, ip,
    });
    return { id };
  }

  private async findFeedback(id: string) {
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; restaurantId: string | null; type: string; message: string; status: string; ticketId: string | null }>
    >(`SELECT id, "restaurantId", type, message, status, "ticketId" FROM platform_feedback WHERE id = $1`, id);
    if (!rows[0]) throw new NotFoundException('Feedback not found');
    return rows[0];
  }

  async setFeedbackStatus(id: string, body: unknown, actorId: string, ip?: string) {
    const parsed = parseFeedbackStatus(body);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    const before = await this.findFeedback(id);
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_feedback SET status = $2, "updatedAt" = NOW() WHERE id = $1`, id, parsed.value,
    );
    await this.audit.record({
      actorId, action: 'FEEDBACK_STATUS', entity: 'Feedback', entityId: id,
      before: { status: before.status }, after: { status: parsed.value }, ip,
    });
    return { id, status: parsed.value };
  }

  /** Reply to feedback. The restaurant sees it on its Help page. Sending again edits the reply. */
  async replyFeedback(id: string, body: unknown, actorId: string, ip?: string) {
    const parsed = parseFeedbackReply(body);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    const before = await this.findFeedback(id);
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_feedback SET reply = $2, "repliedAt" = NOW(), "repliedById" = $3, "updatedAt" = NOW() WHERE id = $1`,
      id, parsed.value, actorId,
    );
    await this.audit.record({
      actorId, action: 'FEEDBACK_REPLIED', entity: 'Feedback', entityId: id,
      before: { replied: before.status }, after: { reply: parsed.value }, ip,
    });
    return { id, reply: parsed.value };
  }

  /** Turn a piece of feedback into a ticket (once). */
  async feedbackToTicket(id: string, actorId: string, ip?: string) {
    const f = await this.findFeedback(id);
    if (f.ticketId) throw new BadRequestException('This feedback already has a ticket.');
    const subject = `${f.type === 'BUG' ? 'Bug' : 'Feedback'}: ${f.message.replace(/\s+/g, ' ').slice(0, 90)}`;
    const ticket = await this.create(
      { restaurantId: f.restaurantId, subject, message: f.message, priority: f.type === 'BUG' ? 'HIGH' : 'NORMAL' },
      actorId, ip,
    );
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_feedback SET "ticketId" = $2, "updatedAt" = NOW() WHERE id = $1`, id, ticket.id,
    );
    return { id, ticketId: ticket.id };
  }
}
