import { Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformSettingsService } from './platform-settings.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

export const SETTINGS_READ_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN'] as const;
export const SETTINGS_WRITE_ROLES = ['SUPER_ADMIN'] as const;

function actor(req: Request): [string, string] {
  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : (req.socket?.remoteAddress ?? '0.0.0.0');
  return [(req.user as PlatformSessionUser).id, ip];
}

@Controller('platform/settings')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
export class PlatformSettingsController {
  constructor(private readonly svc: PlatformSettingsService) {}

  @Get()
  @PlatformRoles(...SETTINGS_READ_ROLES)
  all() {
    return this.svc.getAll();
  }

  @Put(':group')
  @PlatformRoles(...SETTINGS_WRITE_ROLES)
  update(@Param('group') group: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.update(group, body, ...actor(req));
  }
}
