import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { SessionUser } from '@maxora/types';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { getRestaurantFlags } from './feature-flags';

/** Restaurant app: which flags are on for the logged-in restaurant. */
@ApiTags('features')
@Controller('v1/features')
export class FeaturesController {
  constructor(private readonly prisma: PrismaService) {}

  @Auth()
  @Get()
  flags(@CurrentUser() user: SessionUser) {
    return getRestaurantFlags(this.prisma, user.restaurantId);
  }
}
