import { Body, Controller, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { PlatformTicketsService } from './platform-tickets.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';

export const TICKET_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_AGENT'] as const;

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
@PlatformRoles(...TICKET_ROLES)
export class PlatformTicketsController {
  constructor(private readonly svc: PlatformTicketsService) {}

  @Get('support-summary')
  summary() {
    return this.svc.summary();
  }

  @Get('tickets')
  list(
    @Req() req: Request,
    @Query('status') status?: string,
    @Query('priority') priority?: string,
    @Query('assignee') assignee?: string,
    @Query('search') search?: string,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
  ) {
    return this.svc.list({ status, priority, assignee, search, skip, take }, actor(req)[0]);
  }

  // Declared before tickets/:id so "assignees" is not read as an id.
  @Get('tickets/assignees')
  assignees() {
    return this.svc.assignees();
  }

  @Get('tickets/:id')
  get(@Param('id') id: string) {
    return this.svc.get(id);
  }

  @Post('tickets')
  create(@Body() body: unknown, @Req() req: Request) {
    return this.svc.create(body, ...actor(req));
  }

  @Patch('tickets/:id')
  patch(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.patch(id, body, ...actor(req));
  }

  @Post('tickets/:id/messages')
  message(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.addMessage(id, body, actor(req)[0]);
  }

  @Get('feedback')
  feedback(
    @Query('type') type?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
  ) {
    return this.svc.listFeedback({ type, status, search, skip, take });
  }

  @Post('feedback')
  createFeedback(@Body() body: unknown, @Req() req: Request) {
    return this.svc.createFeedback(body, ...actor(req));
  }

  @Patch('feedback/:id')
  feedbackStatus(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.setFeedbackStatus(id, body, ...actor(req));
  }

  @Put('feedback/:id/reply')
  feedbackReply(@Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.replyFeedback(id, body, ...actor(req));
  }

  @Post('feedback/:id/ticket')
  feedbackTicket(@Param('id') id: string, @Req() req: Request) {
    return this.svc.feedbackToTicket(id, ...actor(req));
  }
}
