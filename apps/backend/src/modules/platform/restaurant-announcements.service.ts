/**
 * Announcements (restaurant side): what the logged-in user's restaurant should
 * see right now, and closing a banner. Uses the database clock so "live" means
 * the same thing here as on the admin page.
 */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { SessionUser } from '@maxora/types';
import { PrismaService } from '../../prisma/prisma.service';
import { bySeverity, isDismissible, isVisibleTo } from './announcement-rules';

interface LiveRow {
  id: string;
  title: string;
  body: string;
  severity: string;
  audience: string;
  planIds: string[];
  restaurantIds: string[];
  startsAt: Date | null;
}

const LIVE = `
  FROM platform_announcements a
 WHERE a.status = 'PUBLISHED' AND a."expiredAt" IS NULL
   AND (a."startsAt" IS NULL OR a."startsAt" <= NOW())
   AND (a."endsAt" IS NULL OR a."endsAt" > NOW())`;

@Injectable()
export class RestaurantAnnouncementsService {
  constructor(private readonly prisma: PrismaService) {}

  private async restaurant(user: SessionUser) {
    const r = await this.prisma.$queryRawUnsafe<Array<{ id: string; planId: string | null }>>(
      `SELECT id, "planId" FROM restaurants WHERE id = $1`, user.restaurantId,
    );
    return r[0] ?? { id: user.restaurantId, planId: null };
  }

  async active(user: SessionUser) {
    const rest = await this.restaurant(user);
    const rows = await this.prisma.$queryRawUnsafe<LiveRow[]>(
      `SELECT a.id, a.title, a.body, a.severity, a.audience, a."planIds", a."restaurantIds", a."startsAt" ${LIVE}
          AND NOT EXISTS (SELECT 1 FROM platform_announcement_dismissals d
                           WHERE d."announcementId" = a.id AND d."userId" = $1)
        ORDER BY a."startsAt" DESC NULLS LAST LIMIT 30`,
      user.id,
    );
    const items = rows
      .filter((a) => isVisibleTo(a, rest))
      .sort(bySeverity)
      .slice(0, 5)
      .map((a) => ({ id: a.id, title: a.title, body: a.body, severity: a.severity, startsAt: a.startsAt, dismissible: isDismissible(a.severity) }));
    return { items };
  }

  async dismiss(user: SessionUser, id: string) {
    const rest = await this.restaurant(user);
    const rows = await this.prisma.$queryRawUnsafe<LiveRow[]>(
      `SELECT a.id, a.title, a.body, a.severity, a.audience, a."planIds", a."restaurantIds", a."startsAt" ${LIVE} AND a.id = $1`,
      id,
    );
    const a = rows[0];
    if (!a || !isVisibleTo(a, rest)) throw new NotFoundException('Announcement not found');
    if (!isDismissible(a.severity)) throw new BadRequestException('This announcement cannot be closed');
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_announcement_dismissals ("announcementId", "userId") VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      id, user.id,
    );
    return { ok: true };
  }
}
