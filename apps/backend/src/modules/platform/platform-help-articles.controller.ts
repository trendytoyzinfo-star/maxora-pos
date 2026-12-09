import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformHelpArticlesService } from './platform-help-articles.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

function actor(req: Request): [string, string] {
  const f = req.headers['x-forwarded-for'];
  const ip = typeof f === 'string' ? f.split(',')[0].trim() : (req.socket?.remoteAddress ?? '0.0.0.0');
  return [(req.user as PlatformSessionUser).id, ip];
}

@Controller('platform/help-articles')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
@PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_AGENT')
export class PlatformHelpArticlesController {
  constructor(private readonly svc: PlatformHelpArticlesService) {}

  @Get() list(@Query('status') status?: string, @Query('category') category?: string, @Query('search') search?: string) {
    return this.svc.list(status, category, search);
  }
  @Get(':id') get(@Param('id') id: string) { return this.svc.get(id); }
  @Post() create(@Body() body: unknown, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.create(body, a, ip); }
  @Put(':id') update(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.update(id, body, a, ip); }
  @PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN') @Post(':id/publish') publish(@Param('id') id: string, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.publish(id, a, ip); }
  @PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN') @Post(':id/unpublish') unpublish(@Param('id') id: string, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.unpublish(id, a, ip); }
  @PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN') @Delete(':id') remove(@Param('id') id: string, @Req() req: Request) { const [a, ip] = actor(req); return this.svc.remove(id, a, ip); }
}
