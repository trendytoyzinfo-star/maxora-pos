import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformBillingService } from './platform-billing.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

// Support agents have no billing access at all.
export const BILLING_READ_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'BILLING_MANAGER', 'ANALYST'] as const;
export const BILLING_WRITE_ROLES = ['SUPER_ADMIN', 'BILLING_MANAGER'] as const;

function actor(req: Request): [string, string] {
  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : (req.socket?.remoteAddress ?? '0.0.0.0');
  return [(req.user as PlatformSessionUser).id, ip];
}

@Controller('platform/billing')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
export class PlatformBillingController {
  constructor(private readonly svc: PlatformBillingService) {}

  @Get('summary')
  @PlatformRoles(...BILLING_READ_ROLES)
  summary() {
    return this.svc.summary();
  }

  @Get('invoices')
  @PlatformRoles(...BILLING_READ_ROLES)
  list(
    @Query('status') status?: string,
    @Query('restaurantId') restaurantId?: string,
    @Query('month') month?: string,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
  ) {
    return this.svc.listInvoices({
      status,
      restaurantId,
      month,
      skip: skip ? Number(skip) : undefined,
      take: take ? Number(take) : undefined,
    });
  }

  @Post('invoices')
  @PlatformRoles(...BILLING_WRITE_ROLES)
  create(@Body() body: unknown, @Req() req: Request) {
    return this.svc.createInvoice(body, ...actor(req));
  }

  @Get('invoices/:id')
  @PlatformRoles(...BILLING_READ_ROLES)
  detail(@Param('id') id: string) {
    return this.svc.getInvoice(id);
  }

  @Post('invoices/:id/payments')
  @PlatformRoles(...BILLING_WRITE_ROLES)
  pay(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.recordPayment(id, body, ...actor(req));
  }

  @Post('invoices/:id/void')
  @PlatformRoles(...BILLING_WRITE_ROLES)
  voidInvoice(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.voidInvoice(id, body, ...actor(req));
  }

  @Get('restaurants/:id')
  @PlatformRoles(...BILLING_READ_ROLES)
  restaurant(@Param('id') id: string) {
    return this.svc.restaurantInvoices(id);
  }
}
