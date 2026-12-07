import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { PlatformHealthService } from './platform-health.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

@Controller('platform/health-scores')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
export class PlatformHealthController {
  constructor(private readonly svc: PlatformHealthService) {}

  @Get() @PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN', 'ANALYST')
  list(@Query('band') band?: string, @Query('search') search?: string) {
    return this.svc.list(band, search);
  }
}
