import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformOpsTasksService } from './platform-ops-tasks.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

// Same people as the sidebar item. The server enforces it as well.
export const OPS_TASK_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN'] as const;

function actor(req: Request): [string, string] {
  const f = req.headers['x-forwarded-for'];
  const ip = typeof f === 'string' ? f.split(',')[0].trim() : (req.socket?.remoteAddress ?? '0.0.0.0');
  return [(req.user as PlatformSessionUser).id, ip];
}

@Controller('platform/ops-tasks')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
export class PlatformOpsTasksController {
  constructor(private readonly svc: PlatformOpsTasksService) {}

  @Get() @PlatformRoles(...OPS_TASK_ROLES)
  list() {
    return this.svc.list();
  }

  // Declared before ':id' so "options" is not read as an id.
  @Get('options') @PlatformRoles(...OPS_TASK_ROLES)
  options() {
    return this.svc.options();
  }

  @Post() @PlatformRoles(...OPS_TASK_ROLES)
  create(@Body() body: unknown, @Req() req: Request) {
    return this.svc.create(body, ...actor(req));
  }

  @Post('from-health/:restaurantId') @HttpCode(HttpStatus.OK) @PlatformRoles(...OPS_TASK_ROLES)
  fromHealth(@Param('restaurantId') restaurantId: string, @Req() req: Request) {
    return this.svc.createFromHealth(restaurantId, ...actor(req));
  }

  @Patch(':id') @PlatformRoles(...OPS_TASK_ROLES)
  update(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.update(id, body, ...actor(req));
  }

  @Delete(':id') @PlatformRoles(...OPS_TASK_ROLES)
  remove(@Param('id') id: string, @Req() req: Request) {
    return this.svc.remove(id, ...actor(req));
  }
}
