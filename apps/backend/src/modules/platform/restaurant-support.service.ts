/**
 * Restaurant side of support: owners and staff raise tickets and send feedback, and read Maxora's replies.
 * Same tables as the admin panel. Internal notes are never returned here.
 */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { SessionUser } from '@maxora/types';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CUSTOMER_STATUS_LABEL,
  MAX_OPEN_TICKETS_PER_USER,
  canSeeAllTickets,
  parseCustomerFeedback,
  parseCustomerMessage,
  parseCustomerTicket,
} from './p1-rules';

export interface MyTicket {
  id: string;
  number: number;
  subject: string;
  status: string;
  statusLabel: string;
  requesterName: string | null;
  resolution: string | null;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
}

@Injectable()
export class RestaurantSupportService {
  constructor(private readonly prisma: PrismaService) {}

  /** SQL condition and params for "tickets this person may see". */
  private scope(user: SessionUser): { where: string; params: unknown[] } {
    return canSeeAllTickets(user.roleName)
      ? { where: `t."restaurantId" = $1`, params: [user.restaurantId] }
      : { where: `t."restaurantId" = $1 AND t."requesterId" = $2`, params: [user.restaurantId, user.id] };
  }

  private label(t: Omit<MyTicket, 'statusLabel'>): MyTicket {
    return { ...t, statusLabel: CUSTOMER_STATUS_LABEL[t.status] ?? t.status };
  }

  async listTickets(user: SessionUser) {
    const s = this.scope(user);
    const rows = await this.prisma.$queryRawUnsafe<Array<Omit<MyTicket, 'statusLabel'>>>(
      `SELECT t.id, t.number, t.subject, t.status, t."requesterName", t.resolution,
              t."createdAt", t."updatedAt", t."resolvedAt"
         FROM platform_tickets t
        WHERE ${s.where}
        ORDER BY (t.status = 'RESOLVED') ASC, t."updatedAt" DESC
        LIMIT 100`,
      ...s.params,
    );
    return rows.map((r) => this.label(r));
  }

  async getTicket(user: SessionUser, id: string) {
    const s = this.scope(user);
    const rows = await this.prisma.$queryRawUnsafe<Array<Omit<MyTicket, 'statusLabel'>>>(
      `SELECT t.id, t.number, t.subject, t.status, t."requesterName", t.resolution,
              t."createdAt", t."updatedAt", t."resolvedAt"
         FROM platform_tickets t
        WHERE ${s.where} AND t.id = $${s.params.length + 1}`,
      ...s.params, id,
    );
    if (!rows[0]) throw new NotFoundException('Ticket not found');
    // Internal notes (kind NOTE) stay inside Maxora. Support staff appear only as "Maxora Support".
    const messages = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; fromSupport: boolean; authorName: string; body: string; createdAt: Date }>
    >(
      `SELECT m.id, (m."authorType" = 'PLATFORM') AS "fromSupport",
              CASE WHEN m."authorType" = 'PLATFORM' THEN 'Maxora Support' ELSE COALESCE(m."authorName", 'You') END AS "authorName",
              m.body, m."createdAt"
         FROM platform_ticket_messages m
        WHERE m."ticketId" = $1 AND m.kind = 'REPLY'
        ORDER BY m."createdAt" ASC`,
      id,
    );
    return { ...this.label(rows[0]), messages };
  }

  async createTicket(user: SessionUser, body: unknown) {
    const parsed = parseCustomerTicket(body);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    const open = await this.prisma.$queryRawUnsafe<Array<{ n: number }>>(
      `SELECT COUNT(*)::int AS n FROM platform_tickets
        WHERE "requesterId" = $1 AND status <> 'RESOLVED'`,
      user.id,
    );
    if ((open[0]?.n ?? 0) >= MAX_OPEN_TICKETS_PER_USER) {
      throw new BadRequestException('You already have several open tickets. Please wait for a reply or add to an existing one.');
    }
    const id = randomUUID();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_tickets (id, "restaurantId", subject, source, "requesterId", "requesterName")
       VALUES ($1, $2, $3, 'RESTAURANT', $4, $5)`,
      id, user.restaurantId, parsed.value.subject, user.id, user.name,
    );
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_ticket_messages (id, "ticketId", kind, body, "authorType", "authorName")
       VALUES ($1, $2, 'REPLY', $3, 'RESTAURANT', $4)`,
      randomUUID(), id, parsed.value.message, user.name,
    );
    return this.getTicket(user, id);
  }

  /** A reply on a resolved ticket reopens it, so the team sees it again. */
  async addMessage(user: SessionUser, id: string, body: unknown) {
    const parsed = parseCustomerMessage(body);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    await this.getTicket(user, id); // also checks the person may see it
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_ticket_messages (id, "ticketId", kind, body, "authorType", "authorName")
       VALUES ($1, $2, 'REPLY', $3, 'RESTAURANT', $4)`,
      randomUUID(), id, parsed.value, user.name,
    );
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_tickets
          SET "updatedAt" = NOW(),
              status = CASE WHEN status = 'RESOLVED' THEN 'OPEN' ELSE status END,
              "resolvedAt" = CASE WHEN status = 'RESOLVED' THEN NULL ELSE "resolvedAt" END
        WHERE id = $1`,
      id,
    );
    return this.getTicket(user, id);
  }

  /** How the restaurant can reach Maxora: the company phone and email set by the Super Admin in Settings. */
  async info() {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ value: { phone?: string; email?: string } }>>(
      `SELECT value FROM platform_settings WHERE key = 'company'`,
    );
    const v = rows[0]?.value ?? {};
    return { replyWithinHours: 24, phone: v.phone ? String(v.phone) : '', email: v.email ? String(v.email) : '' };
  }

  /**
   * Things the person has not seen yet: replies from Maxora on their tickets, tickets that were resolved,
   * and replies to their feedback. "Seen" is one marker per person (see markSeen).
   */
  async notifications(user: SessionUser) {
    const s = this.scope(user);
    const seen = `COALESCE((SELECT "seenAt" FROM platform_support_seen WHERE "userId" = $${s.params.length + 1}), TIMESTAMP '1970-01-01')`;
    const params = [...s.params, user.id];
    const replied = await this.prisma.$queryRawUnsafe<Array<{ id: string; number: number; subject: string; eventAt: Date }>>(
      `SELECT t.id, t.number, t.subject, MAX(m."createdAt") AS "eventAt"
         FROM platform_tickets t
         JOIN platform_ticket_messages m ON m."ticketId" = t.id AND m.kind = 'REPLY' AND m."authorType" = 'PLATFORM'
        WHERE ${s.where} AND m."createdAt" > ${seen}
        GROUP BY t.id, t.number, t.subject
        ORDER BY "eventAt" DESC LIMIT 20`,
      ...params,
    );
    const resolved = await this.prisma.$queryRawUnsafe<Array<{ id: string; number: number; subject: string; eventAt: Date }>>(
      `SELECT t.id, t.number, t.subject, t."resolvedAt" AS "eventAt"
         FROM platform_tickets t
        WHERE ${s.where} AND t.status = 'RESOLVED' AND t."resolvedAt" > ${seen}
        ORDER BY "eventAt" DESC LIMIT 20`,
      ...params,
    );
    const all = canSeeAllTickets(user.roleName);
    const fbParams = [user.restaurantId, user.id];
    const feedback = await this.prisma.$queryRawUnsafe<Array<{ id: string; message: string; eventAt: Date }>>(
      `SELECT f.id, f.message, f."repliedAt" AS "eventAt"
         FROM platform_feedback f
        WHERE f."restaurantId" = $1 ${all ? '' : 'AND f."senderId" = $2'}
          AND f."repliedAt" > COALESCE((SELECT "seenAt" FROM platform_support_seen WHERE "userId" = $2), TIMESTAMP '1970-01-01')
        ORDER BY "eventAt" DESC LIMIT 20`,
      ...fbParams,
    );
    const items = new Map<string, { kind: 'ticket' | 'feedback'; id: string; title: string; event: string; at: Date }>();
    for (const t of replied) items.set(`t${t.id}`, { kind: 'ticket', id: t.id, title: `Ticket #${t.number}: ${t.subject}`, event: 'Maxora Support replied', at: t.eventAt });
    for (const t of resolved) {
      const prev = items.get(`t${t.id}`);
      if (!prev) items.set(`t${t.id}`, { kind: 'ticket', id: t.id, title: `Ticket #${t.number}: ${t.subject}`, event: 'Your ticket was resolved', at: t.eventAt });
      else if (t.eventAt > prev.at) prev.event = 'Your ticket was resolved';
    }
    for (const f of feedback) {
      items.set(`f${f.id}`, { kind: 'feedback', id: f.id, title: f.message.replace(/\s+/g, ' ').slice(0, 70), event: 'Maxora replied to your feedback', at: f.eventAt });
    }
    const list = [...items.values()].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 10);
    return { count: list.length, items: list };
  }

  /** Mark everything up to `upTo` as seen (default: now). Never moves the marker backwards. */
  async markSeen(user: SessionUser, body: unknown) {
    const raw = (body && typeof body === 'object' ? (body as { upTo?: unknown }).upTo : undefined) as unknown;
    let upTo: Date | null = null;
    if (typeof raw === 'string') {
      const d = new Date(raw);
      if (!Number.isNaN(d.getTime()) && d.getTime() <= Date.now() + 60_000) upTo = d;
    }
    // Without a usable time we use the database clock, the same one that stamps every reply.
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_support_seen ("userId", "seenAt") VALUES ($1, COALESCE($2::timestamp, CURRENT_TIMESTAMP))
       ON CONFLICT ("userId") DO UPDATE SET "seenAt" = GREATEST(platform_support_seen."seenAt", EXCLUDED."seenAt")`,
      user.id, upTo,
    );
    return { ok: true };
  }

  async listFeedback(user: SessionUser) {
    const all = canSeeAllTickets(user.roleName);
    return this.prisma.$queryRawUnsafe<
      Array<{ id: string; type: string; rating: number | null; message: string; status: string; senderName: string | null; reply: string | null; repliedAt: Date | null; createdAt: Date }>
    >(
      `SELECT id, type, rating, message, status, "senderName", reply, "repliedAt", "createdAt"
         FROM platform_feedback
        WHERE "restaurantId" = $1 ${all ? '' : 'AND "senderId" = $2'}
        ORDER BY "createdAt" DESC LIMIT 100`,
      ...(all ? [user.restaurantId] : [user.restaurantId, user.id]),
    );
  }

  async createFeedback(user: SessionUser, body: unknown) {
    const parsed = parseCustomerFeedback(body);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    const recent = await this.prisma.$queryRawUnsafe<Array<{ n: number }>>(
      `SELECT COUNT(*)::int AS n FROM platform_feedback
        WHERE "senderId" = $1 AND "createdAt" > NOW() - interval '1 hour'`,
      user.id,
    );
    if ((recent[0]?.n ?? 0) >= 5) throw new BadRequestException('You have sent a lot of feedback just now. Please try again in an hour.');
    const id = randomUUID();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_feedback (id, "restaurantId", type, rating, message, source, "senderId", "senderName")
       VALUES ($1, $2, $3, $4, $5, 'RESTAURANT', $6, $7)`,
      id, user.restaurantId, parsed.value.type, parsed.value.rating, parsed.value.message, user.id, user.name,
    );
    return { id };
  }
}
