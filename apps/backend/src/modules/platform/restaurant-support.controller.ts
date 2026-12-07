import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { SessionUser } from '@maxora/types';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RestaurantSupportService } from './restaurant-support.service';

/** Restaurant app: owners and staff raise tickets and send feedback to Maxora, and read the replies. */
@ApiTags('support')
@Controller('v1/support')
export class RestaurantSupportController {
  constructor(private readonly svc: RestaurantSupportService) {}

  @Auth()
  @Get('info')
  info() {
    return this.svc.info();
  }

  @Auth()
  @Get('notifications')
  notifications(@CurrentUser() user: SessionUser) {
    return this.svc.notifications(user);
  }

  @Auth()
  @Post('seen')
  seen(@CurrentUser() user: SessionUser, @Body() body: unknown) {
    return this.svc.markSeen(user, body);
  }

  @Auth()
  @Get('tickets')
  tickets(@CurrentUser() user: SessionUser) {
    return this.svc.listTickets(user);
  }

  @Auth()
  @Post('tickets')
  createTicket(@CurrentUser() user: SessionUser, @Body() body: unknown) {
    return this.svc.createTicket(user, body);
  }

  @Auth()
  @Get('tickets/:id')
  ticket(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.svc.getTicket(user, id);
  }

  @Auth()
  @Post('tickets/:id/messages')
  reply(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body() body: unknown) {
    return this.svc.addMessage(user, id, body);
  }

  @Auth()
  @Get('feedback')
  feedback(@CurrentUser() user: SessionUser) {
    return this.svc.listFeedback(user);
  }

  @Auth()
  @Post('feedback')
  createFeedback(@CurrentUser() user: SessionUser, @Body() body: unknown) {
    return this.svc.createFeedback(user, body);
  }
}
