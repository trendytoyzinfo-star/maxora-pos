import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { Request } from 'express';
import { PlatformRestaurantsService } from './platform-restaurants.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';
import type { PlatformSessionUser, RestaurantStatus } from '@maxora/types';

// All roles that may read restaurant data
// Same roles as the Restaurants menu item. Analyst and Billing Manager do not see it, so the server refuses too.
const READ_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_AGENT'] as const;

// Roles that may write / mutate
const WRITE_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN'] as const;

const ALLOWED_SORTS = new Set(['name', 'createdAt', 'status']);

function getIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') return forwarded.split(',')[0].trim();
  return req.socket?.remoteAddress ?? '0.0.0.0';
}

@Controller('platform/restaurants')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard)
export class PlatformRestaurantsController {
  constructor(private readonly svc: PlatformRestaurantsService) {}

  // ── List ──────────────────────────────────────────────────────────────────

  @Get()
  @UseGuards(PlatformRolesGuard)
  @PlatformRoles(...READ_ROLES)
  list(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
    @Query('sort') sort?: string,
  ) {
    const safeSort = ALLOWED_SORTS.has(sort ?? '')
      ? (sort as 'name' | 'createdAt' | 'status')
      : undefined;
    const safeStatus = status as RestaurantStatus | undefined;
    return this.svc.list({
      search,
      status: safeStatus,
      skip: skip ? parseInt(skip, 10) : 0,
      take: take ? parseInt(take, 10) : 50,
      sort: safeSort,
    });
  }

  // ── Get one ───────────────────────────────────────────────────────────────

  @Get(':id')
  @UseGuards(PlatformRolesGuard)
  @PlatformRoles(...READ_ROLES)
  getOne(@Param('id') id: string) {
    return this.svc.getOne(id);
  }

  // ── Create ────────────────────────────────────────────────────────────────

  @Post()
  @UseGuards(PlatformRolesGuard)
  @PlatformRoles(...WRITE_ROLES)
  create(@Body() body: any, @Req() req: Request) {
    const actor = req.user as PlatformSessionUser;
    return this.svc.create(body, actor.id, getIp(req));
  }

  // ── Update ────────────────────────────────────────────────────────────────

  @Patch(':id')
  @UseGuards(PlatformRolesGuard)
  @PlatformRoles(...WRITE_ROLES)
  update(@Param('id') id: string, @Body() body: any, @Req() req: Request) {
    const actor = req.user as PlatformSessionUser;
    return this.svc.update(id, body, actor.id, getIp(req));
  }

  // ── Suspend ───────────────────────────────────────────────────────────────

  @Post(':id/suspend')
  @HttpCode(HttpStatus.OK)
  @UseGuards(PlatformRolesGuard)
  @PlatformRoles(...WRITE_ROLES)
  suspend(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @Req() req: Request,
  ) {
    const actor = req.user as PlatformSessionUser;
    return this.svc.suspend(id, body, actor.id, getIp(req));
  }

  // ── Reactivate ────────────────────────────────────────────────────────────

  @Post(':id/reactivate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(PlatformRolesGuard)
  @PlatformRoles(...WRITE_ROLES)
  reactivate(@Param('id') id: string, @Req() req: Request) {
    const actor = req.user as PlatformSessionUser;
    return this.svc.reactivate(id, actor.id, getIp(req));
  }

  // ── Soft delete ───────────────────────────────────────────────────────────

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @UseGuards(PlatformRolesGuard)
  @PlatformRoles('SUPER_ADMIN')
  softDelete(@Param('id') id: string, @Req() req: Request) {
    const actor = req.user as PlatformSessionUser;
    return this.svc.softDelete(id, actor.id, getIp(req));
  }
}
