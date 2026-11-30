/**
 * Feature flags: platform-wide definitions and per-restaurant overrides.
 * Raw SQL, matching the rest of the platform module. Flags are never deleted
 * (turn the default off instead), and the key cannot change after creation.
 */

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import {
  effectiveEnabled,
  parseFlag,
  parseOverride,
  type FlagInput,
} from './feature-flag-rules';

export interface FlagRow extends FlagInput {
  createdAt?: Date;
}

const FLAG_COLUMNS = `"key", name, description, "defaultEnabled"`;

@Injectable()
export class PlatformFlagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  list() {
    return this.prisma.$queryRawUnsafe<Array<FlagRow & { overrideCount: number }>>(
      `SELECT ${FLAG_COLUMNS},
         (SELECT COUNT(*)::int FROM restaurant_feature_flags o WHERE o."flagKey" = f."key") AS "overrideCount"
       FROM feature_flags f ORDER BY f."createdAt" ASC, f."key" ASC`,
    );
  }

  async create(body: unknown, actorId: string, ip?: string) {
    const flag = this.parse(body);
    const existing = await this.prisma.$queryRawUnsafe<Array<{ key: string }>>(
      `SELECT "key" FROM feature_flags WHERE "key" = $1 LIMIT 1`,
      flag.key,
    );
    if (existing[0]) throw new BadRequestException('A flag with this key already exists');
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO feature_flags (${FLAG_COLUMNS}) VALUES ($1, $2, $3, $4::boolean)`,
      flag.key, flag.name, flag.description, flag.defaultEnabled,
    );
    await this.audit.record({
      actorId, action: 'FLAG_CREATE', entity: 'FeatureFlag', entityId: flag.key, after: flag, ip,
    });
    return flag;
  }

  /** Partial update of name, description and default. The key never changes. */
  async update(key: string, body: unknown, actorId: string, ip?: string) {
    const before = await this.findFlag(key);
    const flag = this.parse({ ...before, ...(body as object), key });
    await this.prisma.$executeRawUnsafe(
      `UPDATE feature_flags SET name = $2, description = $3, "defaultEnabled" = $4::boolean WHERE "key" = $1`,
      key, flag.name, flag.description, flag.defaultEnabled,
    );
    await this.audit.record({
      actorId, action: 'FLAG_UPDATE', entity: 'FeatureFlag', entityId: key, before, after: flag, ip,
    });
    return flag;
  }

  /** Every flag with this restaurant's override and the resulting value. */
  async forRestaurant(restaurantId: string) {
    await this.assertRestaurant(restaurantId);
    const rows = await this.prisma.$queryRawUnsafe<
      Array<FlagRow & { override: boolean | null }>
    >(
      `SELECT f."key", f.name, f.description, f."defaultEnabled", o.enabled AS override
       FROM feature_flags f
       LEFT JOIN restaurant_feature_flags o ON o."flagKey" = f."key" AND o."restaurantId" = $1
       ORDER BY f."createdAt" ASC, f."key" ASC`,
      restaurantId,
    );
    return rows.map((r) => ({
      ...r,
      effective: effectiveEnabled(r.defaultEnabled, r.override),
    }));
  }

  /** enabled: true/false sets an override, null removes it. */
  async setOverride(
    restaurantId: string,
    key: string,
    body: unknown,
    actorId: string,
    ip?: string,
  ) {
    let enabled: boolean | null;
    try {
      enabled = parseOverride(body);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    await this.assertRestaurant(restaurantId);
    await this.findFlag(key);
    const prev = await this.prisma.$queryRawUnsafe<Array<{ enabled: boolean }>>(
      `SELECT enabled FROM restaurant_feature_flags WHERE "restaurantId" = $1 AND "flagKey" = $2`,
      restaurantId, key,
    );
    const before = { override: prev[0]?.enabled ?? null };

    if (enabled === null) {
      await this.prisma.$executeRawUnsafe(
        `DELETE FROM restaurant_feature_flags WHERE "restaurantId" = $1 AND "flagKey" = $2`,
        restaurantId, key,
      );
    } else {
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO restaurant_feature_flags ("restaurantId", "flagKey", enabled, "updatedAt")
         VALUES ($1, $2, $3::boolean, NOW())
         ON CONFLICT ("restaurantId", "flagKey")
         DO UPDATE SET enabled = EXCLUDED.enabled, "updatedAt" = NOW()`,
        restaurantId, key, enabled,
      );
    }
    await this.audit.record({
      actorId, action: 'RESTAURANT_FLAG_SET', entity: 'Restaurant', entityId: restaurantId,
      before: { flag: key, ...before }, after: { flag: key, override: enabled }, ip,
    });
    return { ok: true };
  }

  private parse(body: unknown): FlagInput {
    try {
      return parseFlag(body);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  private async findFlag(key: string): Promise<FlagInput> {
    const rows = await this.prisma.$queryRawUnsafe<FlagInput[]>(
      `SELECT ${FLAG_COLUMNS} FROM feature_flags WHERE "key" = $1 LIMIT 1`,
      key,
    );
    if (!rows[0]) throw new NotFoundException('Flag not found');
    return rows[0];
  }

  private async assertRestaurant(id: string) {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM restaurants WHERE id = $1 AND status <> 'DELETED' LIMIT 1`,
      id,
    );
    if (!rows[0]) throw new NotFoundException('Restaurant not found');
  }
}
