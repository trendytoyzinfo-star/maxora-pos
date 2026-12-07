import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformDashboardService } from './platform-dashboard.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';
import { DASHBOARD_ROLES } from './dashboard-rules';

// Every platform role opens the dashboard; the service leaves out the cards a role may not see.
@Controller('platform/dashboard')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
@PlatformRoles(...DASHBOARD_ROLES)
export class PlatformDashboardController {
  constructor(private readonly svc: PlatformDashboardService) {}

  @Get('extras')
  extras(@Req() req: Request) {
    return this.svc.extras((req.user as PlatformSessionUser).role);
  }
}
