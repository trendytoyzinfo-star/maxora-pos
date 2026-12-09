import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformRunbooksService } from './platform-runbooks.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

function actor(req: Request): [string, string] {
  const f = req.headers['x-forwarded-for'];
  const ip = typeof f === 'string' ? f.split(',')[0].trim() : (req.socket?.remoteAddress ?? '0.0.0.0');
  return [(req.user as PlatformSessionUser).id, ip];
}

/** Everyone on the support side can read, edit and record drills. Only admins archive. */
@Controller('platform/runbooks')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
@PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_AGENT')
export class PlatformRunbooksController {
  constructor(private readonly svc: PlatformRunbooksService) {}

  @Get() list(@Query('status') status?: string, @Query('search') search?: string) { return this.svc.list(status, search); }
  @Get(':id') get(@Param('id') id: string) { return this.svc.get(id); }
  @Post() create(@Body() body: unknown, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.create(body, a, ip); }
  @Put(':id') update(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.update(id, body, a, ip); }
  @Post(':id/restore/:version') restore(@Param('id') id: string, @Param('version', ParseIntPipe) version: number, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.restore(id, version, a, ip); }
  @Post(':id/drills') drill(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.recordDrill(id, body, a, ip); }
  @PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN') @Post(':id/archive') archive(@Param('id') id: string, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.setArchived(id, true, a, ip); }
  @PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN') @Post(':id/unarchive') unarchive(@Param('id') id: string, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.setArchived(id, false, a, ip); }
}
