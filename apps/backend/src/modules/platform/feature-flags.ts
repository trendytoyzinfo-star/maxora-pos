/**
 * Feature flag checks for the restaurant app.
 * Usage in a service:
 *   await assertFeatureEnabled(this.prisma, restaurantId, 'online-ordering');
 * An unknown flag key is treated as ENABLED, so a typo or a flag that was
 * never created cannot switch a working feature off.
 */

import { ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import { resolveFlags } from './feature-flag-rules';

export async function getRestaurantFlags(
  prisma: PrismaService,
  restaurantId: string,
): Promise<Record<string, boolean>> {
  const [flags, overrides] = await Promise.all([
    prisma.$queryRawUnsafe<Array<{ key: string; defaultEnabled: boolean }>>(
      `SELECT "key", "defaultEnabled" FROM feature_flags`,
    ),
    prisma.$queryRawUnsafe<Array<{ flagKey: string; enabled: boolean }>>(
      `SELECT "flagKey", enabled FROM restaurant_feature_flags WHERE "restaurantId" = $1`,
      restaurantId,
    ),
  ]);
  return resolveFlags(flags, overrides);
}

export async function isFeatureEnabled(
  prisma: PrismaService,
  restaurantId: string,
  key: string,
): Promise<boolean> {
  const flags = await getRestaurantFlags(prisma, restaurantId);
  return flags[key] ?? true;
}

export async function assertFeatureEnabled(
  prisma: PrismaService,
  restaurantId: string,
  key: string,
  featureName = 'This feature',
): Promise<void> {
  if (!(await isFeatureEnabled(prisma, restaurantId, key))) {
    throw new ForbiddenException(
      `${featureName} is not available on your plan. Contact Maxora support.`,
    );
  }
}
