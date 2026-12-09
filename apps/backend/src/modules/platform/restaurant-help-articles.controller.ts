import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { PlatformHelpArticlesService } from './platform-help-articles.service';

/** Restaurant app: guides the Maxora team has published. */
@ApiTags('help-articles')
@Controller('v1/help-articles')
export class RestaurantHelpArticlesController {
  constructor(private readonly svc: PlatformHelpArticlesService) {}

  @Auth() @Get() list(@Query('search') search?: string) { return this.svc.published(search); }
  @Auth() @Get(':slug') one(@Param('slug') slug: string) { return this.svc.publishedBySlug(slug); }
}
