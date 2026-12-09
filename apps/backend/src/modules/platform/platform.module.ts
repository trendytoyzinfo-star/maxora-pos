import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PlatformAuthController } from './platform-auth.controller';
import { PlatformAuthService } from './platform-auth.service';
import { PlatformAuditService } from './platform-audit.service';
import { PlatformTwoFactorService } from './platform-two-factor.service';
import { PlatformJwtStrategy } from './platform-jwt.strategy';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRawDb } from './platform-raw-db.service';
import { PlatformRestaurantsService } from './platform-restaurants.service';
import { PlatformRestaurantsController } from './platform-restaurants.controller';
import { PlatformPlansService } from './platform-plans.service';
import { PlatformPlansController } from './platform-plans.controller';
import { PlatformFlagsService } from './platform-flags.service';
import { PlatformFlagsController } from './platform-flags.controller';
import { FeaturesController } from './features.controller';
import { PlatformBillingService } from './platform-billing.service';
import { PlatformBillingController } from './platform-billing.controller';
import { PlatformOrdersService } from './platform-orders.service';
import { PlatformOrdersController } from './platform-orders.controller';
import { PlatformTeamService } from './platform-team.service';
import { PlatformTeamController } from './platform-team.controller';
import { PlatformGrowthService } from './platform-growth.service';
import { PlatformGrowthController } from './platform-growth.controller';
import { PlatformTicketsService } from './platform-tickets.service';
import { PlatformTicketsController } from './platform-tickets.controller';
import { PlatformSettingsService } from './platform-settings.service';
import { PlatformSettingsController } from './platform-settings.controller';
import { RestaurantSupportService } from './restaurant-support.service';
import { RestaurantSupportController } from './restaurant-support.controller';
import { PlatformAnnouncementsService } from './platform-announcements.service';
import { PlatformAnnouncementsController } from './platform-announcements.controller';
import { RestaurantAnnouncementsService } from './restaurant-announcements.service';
import { RestaurantAnnouncementsController } from './restaurant-announcements.controller';
import { PlatformHealthService } from './platform-health.service';
import { PlatformHealthController } from './platform-health.controller';
import { PlatformOpsTasksService } from './platform-ops-tasks.service';
import { PlatformOpsTasksController } from './platform-ops-tasks.controller';
import { PlatformDashboardService } from './platform-dashboard.service';
import { PlatformDashboardController } from './platform-dashboard.controller';
import { PlatformControlCentreService } from './platform-control-centre.service';
import { PlatformControlCentreController } from './platform-control-centre.controller';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { PlatformSupportAccessService } from './platform-support-access.service';
import {
  PlatformSupportAccessController,
  SupportExitController,
} from './platform-support-access.controller';
import { SupportReadOnlyInterceptor } from './support-readonly.interceptor';
import { PlatformDevicesService } from './platform-devices.service';
import { PlatformDevicesController } from './platform-devices.controller';
import { PlatformHelpArticlesService } from './platform-help-articles.service';
import { PlatformHelpArticlesController } from './platform-help-articles.controller';
import { RestaurantHelpArticlesController } from './restaurant-help-articles.controller';
import { PlatformMenuTemplatesService } from './platform-menu-templates.service';
import { PlatformMenuTemplatesController } from './platform-menu-templates.controller';
import { RestaurantMenuTemplatesController } from './restaurant-menu-templates.controller';
import { PlatformModerationService } from './platform-moderation.service';
import { PlatformModerationController } from './platform-moderation.controller';
import { RestaurantModerationController } from './restaurant-moderation.controller';
import { PlatformIntegrationsService } from './platform-integrations.service';
import { PlatformIntegrationsController } from './platform-integrations.controller';
import { PlatformRunbooksService } from './platform-runbooks.service';
import { PlatformRunbooksController } from './platform-runbooks.controller';

@Module({
  imports: [
    ConfigModule,
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('PLATFORM_JWT_SECRET'),
        signOptions: { expiresIn: '15m' },
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [
    PlatformAuthController,
    PlatformRestaurantsController,
    PlatformPlansController,
    PlatformFlagsController,
    FeaturesController,
    PlatformSupportAccessController,
    SupportExitController,
    PlatformBillingController,
    PlatformOrdersController,
    PlatformTeamController,
    PlatformGrowthController,
    PlatformTicketsController,
    PlatformSettingsController,
    RestaurantSupportController,
    PlatformAnnouncementsController,
    RestaurantAnnouncementsController,
    PlatformHealthController,
    PlatformOpsTasksController,
    PlatformControlCentreController,
    PlatformDashboardController,
    PlatformDevicesController,
    PlatformHelpArticlesController,
    RestaurantHelpArticlesController,
    PlatformMenuTemplatesController,
    RestaurantMenuTemplatesController,
    PlatformModerationController,
    RestaurantModerationController,
    PlatformIntegrationsController,
    PlatformRunbooksController,
  ],
  providers: [
    PlatformRawDb,
    PlatformAuthService,
    PlatformAuditService,
    PlatformTwoFactorService,
    PlatformJwtStrategy,
    PlatformAuthGuard,
    PlatformMfaGuard,
    PlatformRolesGuard,
    PlatformRestaurantsService,
    PlatformPlansService,
    PlatformFlagsService,
    PlatformSupportAccessService,
    PlatformBillingService,
    PlatformOrdersService,
    PlatformTeamService,
    PlatformGrowthService,
    PlatformTicketsService,
    PlatformSettingsService,
    RestaurantSupportService,
    PlatformAnnouncementsService,
    RestaurantAnnouncementsService,
    PlatformHealthService,
    PlatformOpsTasksService,
    PlatformControlCentreService,
    PlatformDashboardService,
    PlatformDevicesService,
    PlatformHelpArticlesService,
    PlatformMenuTemplatesService,
    PlatformModerationService,
    PlatformIntegrationsService,
    PlatformRunbooksService,
    { provide: APP_INTERCEPTOR, useClass: SupportReadOnlyInterceptor },
  ],
  exports: [PlatformAuthService, PlatformAuditService, PlatformRawDb, PlatformRestaurantsService],
})
export class PlatformModule {}
