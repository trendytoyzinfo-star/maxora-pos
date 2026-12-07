import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';
import { PlatformTeamService } from './platform-team.service';

// Platform Admin may look at the team; only a Super Admin may change it. Same as the sidebar.
export const TEAM_READ_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN'] as const;
export const TEAM_WRITE_ROLES = ['SUPER_ADMIN'] as const;

type AuthedReq = Request & { user: PlatformSessionUser };

function getIp(req: Request): string | undefined {
  return (req.ip ?? req.socket?.remoteAddress) || undefined;
}

@Controller('platform/team')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
@PlatformRoles(...TEAM_READ_ROLES)
export class PlatformTeamController {
  constructor(private readonly svc: PlatformTeamService) {}

  @Get()
  list() {
    return this.svc.list();
  }

  @Post()
  @PlatformRoles(...TEAM_WRITE_ROLES)
  create(@Body() body: unknown, @Req() req: AuthedReq) {
    return this.svc.create(body, req.user, getIp(req));
  }

  @Patch(':id/role')
  @PlatformRoles(...TEAM_WRITE_ROLES)
  setRole(@Param('id') id: string, @Body() body: { role?: string }, @Req() req: AuthedReq) {
    return this.svc.setRole(id, String(body?.role ?? ''), req.user, getIp(req));
  }

  @Post(':id/suspend')
  @PlatformRoles(...TEAM_WRITE_ROLES)
  suspend(@Param('id') id: string, @Req() req: AuthedReq) {
    return this.svc.suspend(id, req.user, getIp(req));
  }

  @Post(':id/reactivate')
  @PlatformRoles(...TEAM_WRITE_ROLES)
  reactivate(@Param('id') id: string, @Req() req: AuthedReq) {
    return this.svc.reactivate(id, req.user, getIp(req));
  }

  @Delete(':id')
  @PlatformRoles(...TEAM_WRITE_ROLES)
  remove(@Param('id') id: string, @Req() req: AuthedReq) {
    return this.svc.remove(id, req.user, getIp(req));
  }

  @Post(':id/reset-password')
  @PlatformRoles(...TEAM_WRITE_ROLES)
  resetPassword(@Param('id') id: string, @Req() req: AuthedReq) {
    return this.svc.resetPassword(id, req.user, getIp(req));
  }
}
