import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformAnnouncementsService } from './platform-announcements.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

// Same people as the sidebar item. The server enforces it as well.
export const ANNOUNCEMENT_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN'] as const;

function actor(req: Request): [string, string] {
  const f = req.headers['x-forwarded-for'];
  const ip = typeof f === 'string' ? f.split(',')[0].trim() : (req.socket?.remoteAddress ?? '0.0.0.0');
  return [(req.user as PlatformSessionUser).id, ip];
}

@Controller('platform/announcements')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
export class PlatformAnnouncementsController {
  constructor(private readonly svc: PlatformAnnouncementsService) {}

  @Get() @PlatformRoles(...ANNOUNCEMENT_ROLES)
  list(@Query('status') status?: string) {
    return this.svc.list(status);
  }

  // Declared before ':id' so "options" is not read as an id.
  @Get('options') @PlatformRoles(...ANNOUNCEMENT_ROLES)
  options() {
    return this.svc.options();
  }

  @Get(':id') @PlatformRoles(...ANNOUNCEMENT_ROLES)
  get(@Param('id') id: string) {
    return this.svc.get(id);
  }

  @Post() @PlatformRoles(...ANNOUNCEMENT_ROLES)
  create(@Body() body: unknown, @Req() req: Request) {
    return this.svc.create(body, ...actor(req));
  }

  @Put(':id') @PlatformRoles(...ANNOUNCEMENT_ROLES)
  update(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.update(id, body, ...actor(req));
  }

  @Post(':id/publish') @HttpCode(HttpStatus.OK) @PlatformRoles(...ANNOUNCEMENT_ROLES)
  publish(@Param('id') id: string, @Req() req: Request) {
    return this.svc.publish(id, ...actor(req));
  }

  @Post(':id/expire') @HttpCode(HttpStatus.OK) @PlatformRoles(...ANNOUNCEMENT_ROLES)
  expire(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.expire(id, body, ...actor(req));
  }

  @Delete(':id') @PlatformRoles(...ANNOUNCEMENT_ROLES)
  remove(@Param('id') id: string, @Req() req: Request) {
    return this.svc.remove(id, ...actor(req));
  }
}
