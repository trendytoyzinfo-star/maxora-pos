import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformPlansService } from './platform-plans.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

const READ_ROLES = [
  'SUPER_ADMIN',
  'PLATFORM_ADMIN',
  'SUPPORT_AGENT',
  'BILLING_MANAGER',
  'ANALYST',
] as const;
const WRITE_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN'] as const;
// Plans and a restaurant's plan: not for Analyst (not in their menu).
const PLAN_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_AGENT', 'BILLING_MANAGER'] as const;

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
export class PlatformPlansController {
  constructor(private readonly svc: PlatformPlansService) {}

  @Get('kpi')
  @PlatformRoles(...READ_ROLES)
  kpi() {
    return this.svc.kpi();
  }

  @Get('plans')
  @PlatformRoles(...PLAN_ROLES)
  list() {
    return this.svc.list();
  }

  @Post('plans')
  @PlatformRoles(...WRITE_ROLES)
  create(@Body() body: unknown, @Req() req: Request) {
    return this.svc.create(body, ...actor(req));
  }

  @Patch('plans/:id')
  @PlatformRoles(...WRITE_ROLES)
  update(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.update(id, body, ...actor(req));
  }

  @Get('restaurants/:id/subscription')
  @PlatformRoles(...PLAN_ROLES)
  subscription(@Param('id') id: string) {
    return this.svc.subscription(id);
  }

  @Put('restaurants/:id/plan')
  @PlatformRoles(...WRITE_ROLES)
  assign(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.assign(id, body, ...actor(req));
  }

  @Post('restaurants/:id/trial/extend')
  @HttpCode(HttpStatus.OK)
  @PlatformRoles(...WRITE_ROLES)
  extend(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.extendTrial(id, body, ...actor(req));
  }

  @Post('restaurants/:id/trial/end')
  @HttpCode(HttpStatus.OK)
  @PlatformRoles(...WRITE_ROLES)
  end(@Param('id') id: string, @Req() req: Request) {
    return this.svc.endTrial(id, ...actor(req));
  }
}
