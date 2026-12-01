/**
 * Support access: a platform admin opens a restaurant's app as its OWNER,
 * read-only, for SUPPORT_SESSION_MINUTES, with a written reason. Every start
 * and end is written to the platform audit log.
 * The restaurant token is signed with the restaurant JWT secret and carries
 * the session id (sup); JwtStrategy refuses it once the session is over.
 */

import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import {
  SUPPORT_SESSION_MINUTES,
  parseReason,
  supportStatus,
} from './support-access-rules';

interface SessionListRow {
  id: string;
  platformUserId: string;
  adminName: string | null;
  adminEmail: string | null;
  restaurantId: string;
  restaurantName: string | null;
  reason: string;
  mode: string;
  startedAt: Date;
  expiresAt: Date;
  endedAt: Date | null;
  endedReason: string | null;
}

@Injectable()
export class PlatformSupportAccessService {
  private readonly restaurantJwt: JwtService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
    config: ConfigService,
  ) {
    this.restaurantJwt = new JwtService({ secret: config.getOrThrow<string>('JWT_SECRET') });
  }

  async list(limit = 50) {
    const rows = await this.prisma.$queryRawUnsafe<SessionListRow[]>(
      `SELECT s.id, s."platformUserId", p.name AS "adminName", p.email AS "adminEmail",
              s."restaurantId", r.name AS "restaurantName", s.reason, s.mode,
              s."startedAt", s."expiresAt", s."endedAt", s."endedReason"
       FROM support_access_sessions s
       LEFT JOIN platform_users p ON p.id = s."platformUserId"
       LEFT JOIN restaurants r ON r.id = s."restaurantId"
       ORDER BY s."startedAt" DESC
       LIMIT $1`,
      Math.min(Math.max(limit, 1), 200),
    );
    return rows.map((r) => ({ ...r, status: supportStatus(r) }));
  }

  async start(restaurantId: string, body: unknown, actorId: string, ip?: string) {
    let reason: string;
    try {
      reason = parseReason(body);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }

    const restaurants = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; name: string; status: string }>
    >(`SELECT id, name, status::text AS status FROM restaurants WHERE id = $1 LIMIT 1`, restaurantId);
    const restaurant = restaurants[0];
    if (!restaurant || restaurant.status === 'DELETED') {
      throw new NotFoundException('Restaurant not found');
    }
    if (restaurant.status !== 'ACTIVE' && restaurant.status !== 'TRIAL') {
      throw new BadRequestException(
        'Support access is only available for active or trial restaurants',
      );
    }

    const owners = await this.prisma.$queryRawUnsafe<Array<{ id: string; name: string }>>(
      `SELECT u.id, u.name
       FROM users u JOIN roles ro ON ro.id = u."roleId" AND ro.name = 'OWNER'
       WHERE u."restaurantId" = $1 AND u."isActive" = TRUE
       ORDER BY u."createdAt" ASC LIMIT 1`,
      restaurantId,
    );
    const owner = owners[0];
    if (!owner) throw new BadRequestException('This restaurant has no active owner to view as');

    // One open session per admin: starting a new one closes the old one,
    // and that end is written to the audit log like any other.
    const open = await this.prisma.$queryRawUnsafe<Array<{ id: string; restaurantId: string }>>(
      `SELECT id, "restaurantId" FROM support_access_sessions
       WHERE "platformUserId" = $1 AND "endedAt" IS NULL AND "expiresAt" > (NOW() AT TIME ZONE 'UTC')`,
      actorId,
    );
    for (const prev of open) {
      await this.close(prev.id, { platformUserId: actorId, restaurantId: prev.restaurantId }, actorId, 'REPLACED', ip);
    }

    const id = randomUUID();
    const expiresAt = new Date(Date.now() + SUPPORT_SESSION_MINUTES * 60_000);
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO support_access_sessions
         (id, "platformUserId", "restaurantId", "asUserId", reason, mode, ip, "expiresAt")
       VALUES ($1, $2, $3, $4, $5, 'READ_ONLY', $6, $7::timestamp)`,
      id, actorId, restaurantId, owner.id, reason, ip ?? null, expiresAt,
    );

    const token = await this.restaurantJwt.signAsync(
      { sub: owner.id, sup: id, ms: Date.now() },
      { expiresIn: SUPPORT_SESSION_MINUTES * 60 },
    );

    await this.audit.record({
      actorId,
      action: 'SUPPORT_ACCESS_START',
      entity: 'Restaurant',
      entityId: restaurantId,
      after: { sessionId: id, reason, mode: 'READ_ONLY', asUser: owner.id, expiresAt },
      ip,
    });

    return { sessionId: id, token, expiresAt, restaurantName: restaurant.name };
  }

  /** Ended from the platform side. Support agents may only end their own sessions. */
  async end(sessionId: string, actor: { id: string; role: string }, ip?: string) {
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{ platformUserId: string; restaurantId: string }>
    >(
      `SELECT "platformUserId", "restaurantId" FROM support_access_sessions
       WHERE id = $1 AND "endedAt" IS NULL AND "expiresAt" > (NOW() AT TIME ZONE 'UTC') LIMIT 1`,
      sessionId,
    );
    const row = rows[0];
    if (!row) throw new NotFoundException('No active support session found');
    const canEndAny = actor.role === 'SUPER_ADMIN' || actor.role === 'PLATFORM_ADMIN';
    if (!canEndAny && row.platformUserId !== actor.id) {
      throw new ForbiddenException('You can only end your own support sessions');
    }
    await this.close(sessionId, row, actor.id, 'ENDED_BY_ADMIN', ip);
    return { ok: true };
  }

  /** Ended from the restaurant side (the banner's Exit button). */
  async exit(sessionId: string, ip?: string) {
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{ platformUserId: string; restaurantId: string }>
    >(
      `SELECT "platformUserId", "restaurantId" FROM support_access_sessions
       WHERE id = $1 AND "endedAt" IS NULL LIMIT 1`,
      sessionId,
    );
    const row = rows[0];
    if (row) await this.close(sessionId, row, row.platformUserId, 'EXITED', ip);
    return { ok: true };
  }

  private async close(
    sessionId: string,
    row: { platformUserId: string; restaurantId: string },
    actorId: string,
    endedReason: string,
    ip?: string,
  ) {
    await this.prisma.$executeRawUnsafe(
      `UPDATE support_access_sessions SET "endedAt" = (NOW() AT TIME ZONE 'UTC'), "endedReason" = $2 WHERE id = $1`,
      sessionId, endedReason,
    );
    await this.audit.record({
      actorId,
      action: 'SUPPORT_ACCESS_END',
      entity: 'Restaurant',
      entityId: row.restaurantId,
      after: { sessionId, endedReason },
      ip,
    });
  }
}
