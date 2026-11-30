import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformFlagsService } from './platform-flags.service';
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
export class PlatformFlagsController {
  constructor(private readonly svc: PlatformFlagsService) {}

  @Get('flags')
  @PlatformRoles(...READ_ROLES)
  list() {
    return this.svc.list();
  }

  @Post('flags')
  @PlatformRoles(...WRITE_ROLES)
  create(@Body() body: unknown, @Req() req: Request) {
    return this.svc.create(body, ...actor(req));
  }

  @Patch('flags/:key')
  @PlatformRoles(...WRITE_ROLES)
  update(@Param('key') key: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.update(key, body, ...actor(req));
  }

  @Get('restaurants/:id/flags')
  @PlatformRoles(...READ_ROLES)
  forRestaurant(@Param('id') id: string) {
    return this.svc.forRestaurant(id);
  }

  @Put('restaurants/:id/flags/:key')
  @PlatformRoles(...WRITE_ROLES)
  setOverride(
    @Param('id') id: string,
    @Param('key') key: string,
    @Body() body: unknown,
    @Req() req: Request,
  ) {
    return this.svc.setOverride(id, key, body, ...actor(req));
  }
}
