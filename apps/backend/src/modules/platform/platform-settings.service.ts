/** Company, default and email settings. One row per group in platform_settings. */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import { SETTINGS_DEFAULTS, isSettingsGroup, parseSettings } from './p1-rules';

@Injectable()
export class PlatformSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  /** Stored values laid over the defaults, so a new install still returns every field. */
  async getAll() {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ key: string; value: Record<string, unknown>; updatedAt: Date }>>(
      `SELECT key, value, "updatedAt" FROM platform_settings`,
    );
    const stored = new Map(rows.map((r) => [r.key, r]));
    const pick = <K extends keyof typeof SETTINGS_DEFAULTS>(k: K) => ({
      ...SETTINGS_DEFAULTS[k],
      ...(stored.get(k)?.value ?? {}),
    });
    return {
      company: pick('company'),
      defaults: pick('defaults'),
      email: pick('email'),
      updatedAt: Object.fromEntries(rows.map((r) => [r.key, r.updatedAt])),
    };
  }

  async update(group: string, body: unknown, actorId: string, ip?: string) {
    if (!isSettingsGroup(group)) throw new NotFoundException('Unknown settings group');
    const parsed = parseSettings(group, body);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    const before = (await this.getAll())[group];
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_settings (key, value, "updatedById", "updatedAt")
       VALUES ($1, $2::jsonb, $3, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, "updatedById" = $3, "updatedAt" = NOW()`,
      group, JSON.stringify(parsed.value), actorId,
    );
    await this.audit.record({
      actorId, action: 'SETTINGS_UPDATED', entity: 'Settings', entityId: group,
      before: before as object, after: parsed.value as object, ip,
    });
    return { group, value: parsed.value };
  }
}
