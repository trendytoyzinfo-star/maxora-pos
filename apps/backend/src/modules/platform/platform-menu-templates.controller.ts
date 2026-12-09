import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformMenuTemplatesService } from './platform-menu-templates.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

function actor(req: Request): [string, string] {
  const f = req.headers['x-forwarded-for'];
  const ip = typeof f === 'string' ? f.split(',')[0].trim() : (req.socket?.remoteAddress ?? '0.0.0.0');
  return [(req.user as PlatformSessionUser).id, ip];
}

@Controller('platform/menu-templates')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
@PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN')
export class PlatformMenuTemplatesController {
  constructor(private readonly svc: PlatformMenuTemplatesService) {}

  @Get() list(@Query('status') status?: string) { return this.svc.list(status); }
  @Get(':id') get(@Param('id') id: string) { return this.svc.get(id); }
  @Post() create(@Body() body: unknown, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.create(body, a, ip); }
  @Put(':id') update(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.update(id, body, a, ip); }
  @Post(':id/publish') publish(@Param('id') id: string, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.publish(id, a, ip); }
  @Post(':id/unpublish') unpublish(@Param('id') id: string, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.unpublish(id, a, ip); }
  @Delete(':id') remove(@Param('id') id: string, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.remove(id, a, ip); }
}
