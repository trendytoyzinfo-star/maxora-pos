import { Body, Controller, Get, Param, Patch, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformGrowthService } from './platform-growth.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

export const GROWTH_READ_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_AGENT'] as const;
export const OWNER_BLOCK_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN'] as const;

function actor(req: Request): [string, string] {
  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : (req.socket?.remoteAddress ?? '0.0.0.0');
  return [(req.user as PlatformSessionUser).id, ip];
}

@Controller('platform')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
export class PlatformGrowthController {
  constructor(private readonly svc: PlatformGrowthService) {}

  @Get('owners')
  @PlatformRoles(...GROWTH_READ_ROLES)
  owners(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
  ) {
    return this.svc.owners({ search, status, skip, take });
  }

  @Patch('owners/:id/block')
  @PlatformRoles(...OWNER_BLOCK_ROLES)
  block(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.setOwnerBlocked(id, body, ...actor(req));
  }

  @Get('signups')
  @PlatformRoles(...GROWTH_READ_ROLES)
  signups(@Query('days') days?: string) {
    return this.svc.signups(days);
  }

  @Get('onboarding')
  @PlatformRoles(...GROWTH_READ_ROLES)
  onboarding(
    @Query('filter') filter?: string,
    @Query('search') search?: string,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
  ) {
    return this.svc.onboarding({ filter, search, skip, take });
  }

  @Put('onboarding/:restaurantId/note')
  @PlatformRoles(...GROWTH_READ_ROLES)
  note(@Param('restaurantId') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.setNote(id, body, ...actor(req));
  }
}
