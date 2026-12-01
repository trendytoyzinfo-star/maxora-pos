/**
 * Used by the restaurant JWT strategy: a token that carries a support session
 * id is valid only while that session is open, unexpired, for the same
 * restaurant, and the restaurant is still active or on trial.
 */

import { UnauthorizedException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';

export interface SupportClaim {
  sessionId: string;
  platformUserId: string;
}

export async function resolveSupportClaim(
  prisma: PrismaService,
  sessionId: string,
  restaurantId: string,
): Promise<SupportClaim> {
  const rows = await prisma.$queryRawUnsafe<
    Array<{ platformUserId: string; restaurantStatus: string }>
  >(
    `SELECT s."platformUserId", r.status::text AS "restaurantStatus"
     FROM support_access_sessions s
     JOIN restaurants r ON r.id = s."restaurantId"
     WHERE s.id = $1 AND s."restaurantId" = $2
       AND s."endedAt" IS NULL AND s."expiresAt" > (NOW() AT TIME ZONE 'UTC')
     LIMIT 1`,
    sessionId,
    restaurantId,
  );
  const row = rows[0];
  if (!row || (row.restaurantStatus !== 'ACTIVE' && row.restaurantStatus !== 'TRIAL')) {
    throw new UnauthorizedException('Support access has ended');
  }
  return { sessionId, platformUserId: row.platformUserId };
}
