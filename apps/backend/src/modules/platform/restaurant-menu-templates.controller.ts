import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { SessionUser } from '@maxora/types';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PlatformMenuTemplatesService } from './platform-menu-templates.service';

/** Restaurant app: starter menus from Maxora. Importing only adds; it never changes or removes anything. */
@ApiTags('menu-templates')
@Controller('v1/menu-templates')
export class RestaurantMenuTemplatesController {
  constructor(private readonly svc: PlatformMenuTemplatesService) {}

  @Auth() @Get() list(@CurrentUser() user: SessionUser) { return this.svc.published(user.restaurantId); }
  @Auth() @Get(':id') one(@Param('id') id: string) { return this.svc.publishedOne(id); }
  @Auth() @Post(':id/import') import(@Param('id') id: string, @Body() body: { branchId?: unknown }, @CurrentUser() user: SessionUser) {
    return this.svc.importInto(id, body?.branchId, user);
  }
}
