import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { PlatformOrdersService } from './platform-orders.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

// Same roles as the sidebar item. Everything here is read-only.
export const ORDERS_READ_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'ANALYST'] as const;

@Controller('platform/orders')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
@PlatformRoles(...ORDERS_READ_ROLES)
export class PlatformOrdersController {
  constructor(private readonly svc: PlatformOrdersService) {}

  @Get('summary')
  summary() {
    return this.svc.summary();
  }

  // ?days=7|30|90, or a custom ?from=2026-12-01&to=2026-12-31 (IST dates)
  @Get('daily')
  daily(@Query('days') days?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.daily({ days, from, to });
  }

  @Get('restaurants')
  restaurants(
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('search') search?: string,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
  ) {
    return this.svc.restaurants({ days, from, to, search, skip, take });
  }
}
