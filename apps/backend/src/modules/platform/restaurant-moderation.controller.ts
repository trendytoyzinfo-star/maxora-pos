import { Controller, Get, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { SessionUser } from '@maxora/types';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PlatformModerationService } from './platform-moderation.service';

/** Restaurant app: menu photos Maxora removed, with the reason. */
@ApiTags('content-review')
@Controller('v1/content-review')
export class RestaurantModerationController {
  constructor(private readonly svc: PlatformModerationService) {}

  @Auth() @Get('notices') notices(@CurrentUser() user: SessionUser) { return this.svc.notices(user.restaurantId); }
  @Auth() @Post('notices/dismiss') dismiss(@CurrentUser() user: SessionUser) { return this.svc.dismissNotices(user.restaurantId); }
}
