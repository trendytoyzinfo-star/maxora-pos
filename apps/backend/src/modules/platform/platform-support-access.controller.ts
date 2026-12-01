import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { PlatformSessionUser } from '@maxora/types';
import { Auth } from '../../common/decorators/auth.decorator';
import { PlatformSupportAccessService } from './platform-support-access.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformMfaGuard } from './platform-mfa.guard';
import { PlatformRolesGuard } from './platform-roles.guard';
import { PlatformRoles } from './platform-roles.decorator';
import {
  SUPPORT_COOKIE,
  SUPPORT_SESSION_MINUTES,
  supportCookieValue,
} from './support-access-rules';
import type { SupportClaim } from './support-session';

// Same cookie the restaurant app already uses (see AuthController).
const RESTAURANT_SESSION_COOKIE = 'maxora_session';
const ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_AGENT'] as const;

const secure = () => process.env.COOKIE_SECURE === 'true';

function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  return typeof forwarded === 'string'
    ? forwarded.split(',')[0].trim()
    : (req.socket?.remoteAddress ?? '0.0.0.0');
}

@Controller('platform')
@UseGuards(PlatformAuthGuard, PlatformMfaGuard, PlatformRolesGuard)
export class PlatformSupportAccessController {
  constructor(private readonly svc: PlatformSupportAccessService) {}

  @Get('support-access')
  @PlatformRoles(...ROLES)
  list(@Query('limit') limit?: string) {
    return this.svc.list(limit ? parseInt(limit, 10) || 50 : 50);
  }

  @Post('restaurants/:id/support-access')
  @PlatformRoles(...ROLES)
  async start(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = req.user as PlatformSessionUser;
    const out = await this.svc.start(id, body, user.id, clientIp(req));
    const maxAge = SUPPORT_SESSION_MINUTES * 60_000;
    // The token itself never reaches the page: it only lives in an httpOnly cookie.
    res.cookie(RESTAURANT_SESSION_COOKIE, out.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: secure(),
      maxAge,
    });
    // Readable on purpose: the restaurant app shows a "support mode" banner from it.
    res.cookie(SUPPORT_COOKIE, supportCookieValue(out), {
      httpOnly: false,
      sameSite: 'lax',
      secure: secure(),
      maxAge,
    });
    return {
      sessionId: out.sessionId,
      restaurantName: out.restaurantName,
      expiresAt: out.expiresAt,
      redirectTo: '/dashboard',
    };
  }

  @Post('support-access/:id/end')
  @PlatformRoles(...ROLES)
  end(@Param('id') id: string, @Req() req: Request) {
    const user = req.user as PlatformSessionUser;
    return this.svc.end(id, { id: user.id, role: user.role }, clientIp(req));
  }
}

/** Restaurant side: the banner's Exit button. Works only with a support token. */
@Controller('v1/support')
export class SupportExitController {
  constructor(private readonly svc: PlatformSupportAccessService) {}

  @Auth()
  @Post('exit')
  async exit(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const support = (req.user as { support?: SupportClaim } | undefined)?.support;
    if (support) await this.svc.exit(support.sessionId, clientIp(req));
    for (const name of [RESTAURANT_SESSION_COOKIE, SUPPORT_COOKIE]) {
      res.clearCookie(name, { httpOnly: name === RESTAURANT_SESSION_COOKIE, sameSite: 'lax', secure: secure() });
    }
    return { ok: true };
  }
}
