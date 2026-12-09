import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformModerationService } from './platform-moderation.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

function actor(req: Request): [string, string] {
  const f = req.headers['x-forwarded-for'];
  const ip = typeof f === 'string' ? f.split(',')[0].trim() : (req.socket?.remoteAddress ?? '0.0.0.0');
  return [(req.user as PlatformSessionUser).id, ip];
}

@Controller('platform/moderation')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
@PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN')
export class PlatformModerationController {
  constructor(private readonly svc: PlatformModerationService) {}

  @Get() list(@Query('status') status?: string, @Query('search') search?: string, @Query('skip') skip?: string, @Query('take') take?: string) {
    return this.svc.list(status, search, skip, take);
  }
  @Post('items/:id/decide') decide(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.decide(id, body, a, ip); }
  @Post('reviews/:id/restore') restore(@Param('id') id: string, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.restore(id, a, ip); }
}
