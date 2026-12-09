import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { PlatformDevicesService } from './platform-devices.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

/** Read only. The platform team looks here to see why a restaurant's tablet or kitchen printer is not working. */
@Controller('platform')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
@PlatformRoles('SUPER_ADMIN', 'PLATFORM_ADMIN')
export class PlatformDevicesController {
  constructor(private readonly svc: PlatformDevicesService) {}

  @Get('devices')
  devices(@Query('status') status?: string, @Query('search') search?: string, @Query('skip') skip?: string, @Query('take') take?: string) {
    return this.svc.devices(status, search, skip, take);
  }

  @Get('printers')
  printers(@Query('status') status?: string, @Query('search') search?: string, @Query('skip') skip?: string, @Query('take') take?: string) {
    return this.svc.printers(status, search, skip, take);
  }
}
