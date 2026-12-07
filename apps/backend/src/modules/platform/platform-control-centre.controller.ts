import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformControlCentreService } from './platform-control-centre.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

function actor(req: Request): [string, string] {
  const f = req.headers['x-forwarded-for'];
  const ip = typeof f === 'string' ? f.split(',')[0].trim() : (req.socket?.remoteAddress ?? '0.0.0.0');
  return [(req.user as PlatformSessionUser).id, ip];
}

@Controller('platform/control-centre')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
export class PlatformControlCentreController {
  constructor(private readonly svc: PlatformControlCentreService) {}

  @Get('search') @PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_AGENT')
  search(@Query('q') q?: string) {
    return this.svc.search(q);
  }

  @Get('status') @PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_AGENT')
  status() {
    return this.svc.status();
  }

  // Changes billing, so only the two admin roles; Support Agent can search and look but not extend.
  @Post('restaurants/:id/extend-trial') @HttpCode(HttpStatus.OK) @PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN')
  extendTrial(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.extendTrial(id, body, ...actor(req));
  }
}
