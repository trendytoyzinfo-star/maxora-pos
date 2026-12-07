import { ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { isAllowedWhilePasswordChangeRequired } from './team-rules';

/**
 * Guards platform routes with the platform-jwt Passport strategy. An account that still has a temporary
 * password (a new team member, or after a password reset) can only reach /me, change-password and sign out,
 * so typing another URL does not get around the change.
 */
@Injectable()
export class PlatformAuthGuard extends AuthGuard('platform-jwt') {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    const ok = await super.canActivate(context);
    if (!ok) return false;
    const req = context.switchToHttp().getRequest<{
      user?: { mustChangePassword?: boolean };
      originalUrl?: string;
      url?: string;
    }>();
    if (req.user?.mustChangePassword && !isAllowedWhilePasswordChangeRequired(req.originalUrl ?? req.url)) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'You must change your temporary password first.',
      });
    }
    return true;
  }
}
