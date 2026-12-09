import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import { likeEscape } from './orders-rules';
import { isModerationStatus, parseDecision } from './moderation-rules';
import { pageOf } from './device-rules';

const NOW_UTC = `(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')`;

export interface PendingRow {
  menuItemId: string; itemName: string; description: string | null; imageUrl: string; addedAt: Date;
  branchName: string; restaurantId: string; restaurantName: string;
}
export interface ReviewRow {
  id: string; menuItemId: string; itemName: string; imageUrl: string; status: string; reason: string | null;
  reviewedByName: string | null; reviewedAt: Date; restaurantId: string; restaurantName: string; ownerSeenAt: Date | null;
}

const PENDING_FROM = `
  FROM menu_items mi
  JOIN branches b ON b.id = mi."branchId"
  JOIN restaurants r ON r.id = b."restaurantId"
 WHERE COALESCE(mi."imageUrl", '') <> '' AND r.status::text <> 'DELETED'
   AND mi."updatedAt" >= $1::timestamp
   AND ($2::text IS NULL OR mi.name ILIKE $2 OR r.name ILIKE $2)
   AND NOT EXISTS (SELECT 1 FROM platform_photo_reviews pr WHERE pr."menuItemId" = mi.id AND pr."imageUrl" = mi."imageUrl")`;

@Injectable()
export class PlatformModerationService {
  constructor(private readonly prisma: PrismaService, private readonly audit: PlatformAuditService) {}

  /** Photos saved before the feature went live are not queued. */
  private async since(): Promise<Date> {
    const r = await this.prisma.$queryRawUnsafe<Array<{ since: string | null }>>(`SELECT value->>'since' AS since FROM platform_settings WHERE key = 'moderation'`);
    const d = r[0]?.since ? new Date(r[0].since) : new Date(0);
    return Number.isNaN(d.getTime()) ? new Date(0) : d;
  }

  async list(status?: string, search?: string, skip?: unknown, take?: unknown) {
    const st = isModerationStatus(status) ? status : 'PENDING';
    const like = (search ?? '').trim() ? `%${likeEscape((search ?? '').trim().slice(0, 80))}%` : null;
    const since = await this.since();
    const pg = pageOf(skip, take);

    const [pc, ac, rc] = await Promise.all([
      this.prisma.$queryRawUnsafe<Array<{ n: number }>>(`SELECT COUNT(*)::int AS n ${PENDING_FROM}`, since, null),
      this.prisma.$queryRawUnsafe<Array<{ n: number }>>(`SELECT COUNT(*)::int AS n FROM platform_photo_reviews WHERE status = 'APPROVED'`),
      this.prisma.$queryRawUnsafe<Array<{ n: number }>>(`SELECT COUNT(*)::int AS n FROM platform_photo_reviews WHERE status = 'REJECTED'`),
    ]);
    const counts = { PENDING: pc[0].n, APPROVED: ac[0].n, REJECTED: rc[0].n };

    if (st === 'PENDING') {
      const total = (await this.prisma.$queryRawUnsafe<Array<{ n: number }>>(`SELECT COUNT(*)::int AS n ${PENDING_FROM}`, since, like))[0].n;
      const data = await this.prisma.$queryRawUnsafe<PendingRow[]>(
        `SELECT mi.id AS "menuItemId", mi.name AS "itemName", mi.description, mi."imageUrl", mi."updatedAt" AS "addedAt",
                b.name AS "branchName", r.id AS "restaurantId", r.name AS "restaurantName"
         ${PENDING_FROM} ORDER BY mi."updatedAt" ASC LIMIT ${pg.take} OFFSET ${pg.skip}`,
        since, like,
      );
      return { status: st, counts, total, skip: pg.skip, take: pg.take, data };
    }
    const where = `WHERE pr.status = $1 AND ($2::text IS NULL OR pr."itemName" ILIKE $2 OR r.name ILIKE $2)`;
    const total = (await this.prisma.$queryRawUnsafe<Array<{ n: number }>>(
      `SELECT COUNT(*)::int AS n FROM platform_photo_reviews pr JOIN restaurants r ON r.id = pr."restaurantId" ${where}`, st, like))[0].n;
    const data = await this.prisma.$queryRawUnsafe<ReviewRow[]>(
      `SELECT pr.id, pr."menuItemId", pr."itemName", pr."imageUrl", pr.status, pr.reason, pr."reviewedByName", pr."reviewedAt",
              pr."restaurantId", r.name AS "restaurantName", pr."ownerSeenAt"
         FROM platform_photo_reviews pr JOIN restaurants r ON r.id = pr."restaurantId" ${where}
        ORDER BY pr."reviewedAt" DESC LIMIT ${pg.take} OFFSET ${pg.skip}`, st, like);
    return { status: st, counts, total, skip: pg.skip, take: pg.take, data };
  }

  /** Approve or reject the photo currently on a menu item. */
  async decide(menuItemId: string, body: unknown, actorId: string, ip?: string) {
    const p = parseDecision(body);
    if (!p.ok) throw new BadRequestException(p.error);
    const v = p.value;
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string; name: string; imageUrl: string | null; restaurantId: string }>>(
      `SELECT mi.id, mi.name, mi."imageUrl", b."restaurantId" FROM menu_items mi JOIN branches b ON b.id = mi."branchId" WHERE mi.id = $1`, menuItemId,
    );
    const item = rows[0];
    if (!item) throw new NotFoundException('Menu item not found');
    if (item.imageUrl !== v.imageUrl) throw new ConflictException('The photo changed or was removed since you opened this list. Refresh and look again.');
    const who = await this.prisma.$queryRawUnsafe<Array<{ name: string }>>(`SELECT name FROM platform_users WHERE id = $1`, actorId);
    const status = v.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_photo_reviews (id, "menuItemId", "restaurantId", "imageUrl", "itemName", status, reason, "reviewedById", "reviewedByName", "reviewedAt")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,${NOW_UTC})
       ON CONFLICT ("menuItemId", "imageUrl") DO UPDATE
         SET status = EXCLUDED.status, reason = EXCLUDED.reason, "itemName" = EXCLUDED."itemName", "reviewedById" = EXCLUDED."reviewedById",
             "reviewedByName" = EXCLUDED."reviewedByName", "reviewedAt" = EXCLUDED."reviewedAt", "ownerSeenAt" = NULL`,
      randomUUID(), menuItemId, item.restaurantId, v.imageUrl, item.name, status, v.reason, actorId, who[0]?.name ?? 'Maxora',
    );
    if (status === 'REJECTED') {
      // Take the photo off the menu. The address is kept in the review so it can be restored.
      await this.prisma.$executeRawUnsafe(`UPDATE menu_items SET "imageUrl" = NULL WHERE id = $1 AND "imageUrl" = $2`, menuItemId, v.imageUrl);
    }
    await this.audit.record({
      actorId, action: status === 'APPROVED' ? 'PHOTO_APPROVED' : 'PHOTO_REJECTED', entity: 'MenuPhoto', entityId: menuItemId,
      after: { item: item.name, restaurantId: item.restaurantId, reason: v.reason }, ip,
    });
    return { ok: true, status };
  }

  /** Undo a rejection: put the photo back (only if the item has no photo now) and mark it approved. */
  async restore(reviewId: string, actorId: string, ip?: string) {
    const r = await this.prisma.$queryRawUnsafe<Array<{ id: string; menuItemId: string; imageUrl: string; status: string; itemName: string }>>(
      `SELECT id, "menuItemId", "imageUrl", status, "itemName" FROM platform_photo_reviews WHERE id = $1`, reviewId,
    );
    const rv = r[0];
    if (!rv) throw new NotFoundException('Review not found');
    if (rv.status !== 'REJECTED') throw new BadRequestException('Only a rejected photo can be restored');
    const it = await this.prisma.$queryRawUnsafe<Array<{ imageUrl: string | null }>>(`SELECT "imageUrl" FROM menu_items WHERE id = $1`, rv.menuItemId);
    if (!it[0]) throw new NotFoundException('The menu item no longer exists');
    if (it[0].imageUrl) throw new ConflictException('The owner has already put a new photo on this item');
    await this.prisma.$executeRawUnsafe(`UPDATE menu_items SET "imageUrl" = $2 WHERE id = $1 AND COALESCE("imageUrl", '') = ''`, rv.menuItemId, rv.imageUrl);
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_photo_reviews SET status='APPROVED', reason=NULL, "reviewedAt"=${NOW_UTC}, "reviewedById"=$2 WHERE id=$1`, reviewId, actorId,
    );
    await this.audit.record({ actorId, action: 'PHOTO_RESTORED', entity: 'MenuPhoto', entityId: rv.menuItemId, after: { item: rv.itemName }, ip });
    return { ok: true };
  }

  // ── Restaurant app ───────────────────────────────────────────────────────

  async notices(restaurantId: string) {
    return this.prisma.$queryRawUnsafe<Array<{ id: string; itemName: string; reason: string | null; reviewedAt: Date }>>(
      `SELECT id, "itemName", reason, "reviewedAt" FROM platform_photo_reviews
        WHERE "restaurantId" = $1 AND status = 'REJECTED' AND "ownerSeenAt" IS NULL ORDER BY "reviewedAt" DESC LIMIT 50`, restaurantId,
    );
  }

  async dismissNotices(restaurantId: string) {
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_photo_reviews SET "ownerSeenAt" = ${NOW_UTC} WHERE "restaurantId" = $1 AND status = 'REJECTED' AND "ownerSeenAt" IS NULL`, restaurantId,
    );
    return { ok: true };
  }
}
