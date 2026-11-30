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
  ],
  exports: [PlatformAuthService, PlatformAuditService, PlatformRawDb, PlatformRestaurantsService],
})
export class PlatformModule {}
