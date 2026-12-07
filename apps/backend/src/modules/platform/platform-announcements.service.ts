/**
 * Announcements (admin side). Raw SQL, like the rest of the platform module.
 * Every create, edit, publish, expire and delete is audited.
 */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import {
  assertPublishable,
  audienceSize,
  canDelete,
  canEdit,
  canExpire,
  canPublish,
  deriveStatus,
  parseAnnouncement,
  parseExpireReason,
  type AnnouncementInput,
  type AnnouncementStatus,
} from './announcement-rules';

interface Row {
  id: string;
  title: string;
  body: string;
  severity: string;
  audience: string;
  planIds: string[];
  restaurantIds: string[];
  status: 'DRAFT' | 'PUBLISHED';
  startsAt: Date | null;
  endsAt: Date | null;
  publishedAt: Date | null;
  expiredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdByName: string | null;
}

const SELECT = `
  SELECT a.id, a.title, a.body, a.severity, a.audience, a."planIds", a."restaurantIds", a.status,
         a."startsAt", a."endsAt", a."publishedAt", a."expiredAt", a."createdAt", a."updatedAt",
         u.name AS "createdByName"
    FROM platform_announcements a LEFT JOIN platform_users u ON u.id = a."createdBy"`;

@Injectable()
export class PlatformAnnouncementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  private shape(r: Row, now: Date, totals: { all: number; byPlan: Record<string, number> }) {
    const status = deriveStatus(r, now);
    return { ...r, displayStatus: status, audienceCount: audienceSize(r, totals) };
  }

  private async totals() {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ planId: string | null; n: number }>>(
      `SELECT "planId", COUNT(*)::int AS n FROM restaurants WHERE status <> 'DELETED' GROUP BY "planId"`,
    );
    const byPlan: Record<string, number> = {};
    let all = 0;
    for (const r of rows) {
      all += r.n;
      if (r.planId) byPlan[r.planId] = r.n;
    }
    return { all, byPlan };
  }

  async list(status?: string, now: Date = new Date()) {
    if (status && !['DRAFT', 'SCHEDULED', 'LIVE', 'EXPIRED'].includes(status)) {
      throw new BadRequestException('Unknown status');
    }
    const [rows, totals] = await Promise.all([
      this.prisma.$queryRawUnsafe<Row[]>(`${SELECT} ORDER BY a."createdAt" DESC LIMIT 300`),
      this.totals(),
    ]);
    const all = rows.map((r) => this.shape(r, now, totals));
    const counts = { DRAFT: 0, SCHEDULED: 0, LIVE: 0, EXPIRED: 0 } as Record<AnnouncementStatus, number>;
    for (const a of all) counts[a.displayStatus]++;
    return { counts, data: status ? all.filter((a) => a.displayStatus === status) : all };
  }

  async get(id: string, now: Date = new Date()) {
    const rows = await this.prisma.$queryRawUnsafe<Row[]>(`${SELECT} WHERE a.id = $1`, id);
    if (!rows[0]) throw new NotFoundException('Announcement not found');
    return this.shape(rows[0], now, await this.totals());
  }

  /** Plans and restaurants for the audience pickers. */
  async options() {
    const [plans, restaurants] = await Promise.all([
      this.prisma.$queryRawUnsafe<Array<{ id: string; name: string }>>(`SELECT id, name FROM saas_plans ORDER BY name`),
      this.prisma.$queryRawUnsafe<Array<{ id: string; name: string; status: string }>>(
        `SELECT id, name, status::text AS status FROM restaurants WHERE status <> 'DELETED' ORDER BY name LIMIT 500`,
      ),
    ]);
    return { plans, restaurants };
  }

  /** Plan and restaurant ids must exist, so an audience is never silently empty. */
  private async checkAudience(input: AnnouncementInput) {
    if (input.audience === 'PLAN') {
      const found = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM saas_plans WHERE id = ANY($1::text[])`, input.planIds,
      );
      if (found.length !== input.planIds.length) throw new BadRequestException('One of the chosen plans does not exist');
    }
    if (input.audience === 'RESTAURANTS') {
      const found = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM restaurants WHERE id = ANY($1::text[]) AND status <> 'DELETED'`, input.restaurantIds,
      );
      if (found.length !== input.restaurantIds.length) throw new BadRequestException('One of the chosen restaurants does not exist');
    }
  }

  async create(body: unknown, actorId: string, ip?: string) {
    const input = this.parse(() => parseAnnouncement(body));
    await this.checkAudience(input);
    const id = randomUUID();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_announcements
         (id, title, body, severity, audience, "planIds", "restaurantIds", "startsAt", "endsAt", "createdBy")
       VALUES ($1,$2,$3,$4,$5,$6::text[],$7::text[],$8,$9,$10)`,
      id, input.title, input.body, input.severity, input.audience, input.planIds, input.restaurantIds,
      input.startsAt, input.endsAt, actorId,
    );
    await this.audit.record({ actorId, action: 'ANNOUNCEMENT_CREATE', entity: 'Announcement', entityId: id, after: this.summary(input), ip });
    return this.get(id);
  }

  async update(id: string, body: unknown, actorId: string, ip?: string) {
    const cur = await this.get(id);
    if (!canEdit(cur.displayStatus)) throw new BadRequestException('An expired announcement cannot be edited');
    const input = this.parse(() => parseAnnouncement(body));
    await this.checkAudience(input);
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_announcements
          SET title=$2, body=$3, severity=$4, audience=$5, "planIds"=$6::text[], "restaurantIds"=$7::text[],
              "startsAt"=$8, "endsAt"=$9, "updatedAt"=NOW()
        WHERE id=$1`,
      id, input.title, input.body, input.severity, input.audience, input.planIds, input.restaurantIds,
      input.startsAt, input.endsAt,
    );
    // The text changed, so people who closed the old banner should see the new one.
    if (cur.status === 'PUBLISHED') {
      await this.prisma.$executeRawUnsafe(`DELETE FROM platform_announcement_dismissals WHERE "announcementId" = $1`, id);
    }
    await this.audit.record({
      actorId, action: 'ANNOUNCEMENT_UPDATE', entity: 'Announcement', entityId: id,
      before: this.summary(cur), after: this.summary(input), ip,
    });
    return this.get(id);
  }

  async publish(id: string, actorId: string, ip?: string, now: Date = new Date()) {
    const cur = await this.get(id, now);
    if (!canPublish(cur.displayStatus)) throw new BadRequestException('Only a draft can be published');
    this.parse(() => assertPublishable(cur, now));
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_announcements
          SET status='PUBLISHED', "publishedAt"=NOW(), "startsAt"=COALESCE("startsAt", NOW()), "updatedAt"=NOW()
        WHERE id=$1 AND status='DRAFT'`,
      id,
    );
    await this.audit.record({
      actorId, action: 'ANNOUNCEMENT_PUBLISH', entity: 'Announcement', entityId: id,
      before: { status: 'DRAFT' }, after: { status: 'PUBLISHED', audience: cur.audience, reaches: cur.audienceCount }, ip,
    });
    return this.get(id);
  }

  async expire(id: string, body: unknown, actorId: string, ip?: string) {
    const reason = this.parse(() => parseExpireReason(body));
    const cur = await this.get(id);
    if (!canExpire(cur.displayStatus)) throw new BadRequestException('Only a scheduled or live announcement can be expired');
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_announcements SET "expiredAt"=NOW(), "updatedAt"=NOW() WHERE id=$1 AND "expiredAt" IS NULL`,
      id,
    );
    await this.audit.record({
      actorId, action: 'ANNOUNCEMENT_EXPIRE', entity: 'Announcement', entityId: id,
      before: { status: cur.displayStatus }, after: { status: 'EXPIRED', reason }, ip,
    });
    return this.get(id);
  }

  async remove(id: string, actorId: string, ip?: string) {
    const cur = await this.get(id);
    if (!canDelete(cur.displayStatus)) throw new BadRequestException('Only a draft can be deleted. Expire a published one instead.');
    await this.prisma.$executeRawUnsafe(`DELETE FROM platform_announcements WHERE id=$1 AND status='DRAFT'`, id);
    await this.audit.record({
      actorId, action: 'ANNOUNCEMENT_DELETE', entity: 'Announcement', entityId: id, before: this.summary(cur), ip,
    });
    return { ok: true };
  }

  private summary(a: { title: string; severity: string; audience: string; planIds: string[]; restaurantIds: string[]; startsAt: Date | null; endsAt: Date | null }) {
    return {
      title: a.title, severity: a.severity, audience: a.audience,
      planIds: a.planIds, restaurantIds: a.restaurantIds, startsAt: a.startsAt, endsAt: a.endsAt,
    };
  }

  private parse<T>(fn: () => T): T {
    try {
      return fn();
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }
}
