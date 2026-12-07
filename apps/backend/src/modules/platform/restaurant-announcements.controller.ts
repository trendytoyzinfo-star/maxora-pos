import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { SessionUser } from '@maxora/types';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RestaurantAnnouncementsService } from './restaurant-announcements.service';

/** Restaurant app: announcements from Maxora for the signed-in user's restaurant. */
@ApiTags('announcements')
@Controller('v1/announcements')
export class RestaurantAnnouncementsController {
  constructor(private readonly svc: RestaurantAnnouncementsService) {}

  @Auth()
  @Get('active')
  active(@CurrentUser() user: SessionUser) {
    return this.svc.active(user);
  }

  @Auth()
  @Post(':id/dismiss')
  @HttpCode(HttpStatus.OK)
  dismiss(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.svc.dismiss(user, id);
  }
}
