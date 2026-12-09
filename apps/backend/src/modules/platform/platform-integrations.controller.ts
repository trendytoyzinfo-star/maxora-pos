import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformIntegrationsService } from './platform-integrations.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

function actor(req: Request): [string, string] {
  const f = req.headers['x-forwarded-for'];
  const ip = typeof f === 'string' ? f.split(',')[0].trim() : (req.socket?.remoteAddress ?? '0.0.0.0');
  return [(req.user as PlatformSessionUser).id, ip];
}

@Controller('platform/integrations')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
@PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN')
export class PlatformIntegrationsController {
  constructor(private readonly svc: PlatformIntegrationsService) {}

  @Get() overview() { return this.svc.overview(); }
  @Get('connections') connections(@Query('kind') kind?: string, @Query('state') state?: string, @Query('search') search?: string, @Query('skip') skip?: string, @Query('take') take?: string) {
    return this.svc.connections(kind, state, search, skip, take);
  }
  @Get('webhook-failures') webhookFailures(@Query('search') search?: string, @Query('skip') skip?: string, @Query('take') take?: string) {
    return this.svc.webhookFailures(search, skip, take);
  }
  @Post('connections/:kind/:id/enabled') setEnabled(@Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const [a, ip] = actor(req);
    return this.svc.setEnabled(kind.toUpperCase(), id, body, a, ip);
  }
}
