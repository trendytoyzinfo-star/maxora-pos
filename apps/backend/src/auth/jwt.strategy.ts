import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import type { SessionUser } from '@maxora/types';
import { ExtractJwt, Strategy } from 'passport-jwt';
import {
  effectivePermissions,
  permissionInclude,
} from './effective-permissions';
import { PrismaService } from '../prisma/prisma.service';
import {
  resolveSupportClaim,
  type SupportClaim,
} from '../modules/platform/support-session';

interface JwtPayload {
  sub: string;
  /** Set when the session was created by a phone: that phone's id. */
  did?: string;
  /** Set for a read-only support session opened by a platform admin. */
  sup?: string;
  /** Milliseconds since epoch when the session was issued (the library's own `iat` only has 1s resolution). */
  ms?: number;
}

/**
 * A session is dead if it was issued before the moment the account's sessions were revoked. Millisecond
 * resolution matters: with whole seconds, signing in right after a password change could land in the same
 * second as the change and be revoked by mistake.
 */
export function isRevoked(
  issuedAtMs: number | undefined,
  validFrom: Date | null | undefined,
): boolean {
  if (!validFrom) return false;
  if (typeof issuedAtMs !== 'number') return true; // issued before this check existed, so before the revocation
  return issuedAtMs < validFrom.getTime();
}

/**
 * While an account still has a temporary password, only these two calls work: reading who I am,
 * and choosing a new password. Everything else answers 403 PASSWORD_CHANGE_REQUIRED.
 */
export function isPasswordChangeAllowedPath(url: string | undefined): boolean {
  const path = (url ?? '').split('?')[0].replace(/\/+$/, '');
  return /\/v1\/auth\/(me|change-password)$/.test(path);
}

const cookieExtractor = (req: {
  cookies?: Record<string, string>;
}): string | null => {
  return req.cookies?.['maxora_session'] ?? null;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([cookieExtractor]),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      passReqToCallback: true,
    });
  }

  async validate(
    req: { originalUrl?: string; url?: string },
    payload: JwtPayload,
  ): Promise<SessionUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: permissionInclude,
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Session no longer valid');
    }

    if (isRevoked(payload.ms, user.sessionsValidFrom)) {
      throw new UnauthorizedException('Session no longer valid');
    }

    if (payload.did) {
      const device = await this.prisma.posDevice.findUnique({
        where: {
          restaurantId_deviceId: {
            restaurantId: user.restaurantId,
            deviceId: payload.did,
          },
        },
        select: { revokedAt: true },
      });
      if (device?.revokedAt) {
        throw new UnauthorizedException({
          message: 'This phone was removed by the owner.',
          code: 'DEVICE_REVOKED',
        });
      }
    }

    // A support session (a Super Admin looking in, read-only) is not the owner and is never held back.
    if (
      user.mustChangePassword &&
      !payload.sup &&
      !isPasswordChangeAllowedPath(req.originalUrl ?? req.url)
    ) {
      throw new ForbiddenException({
        message: 'Please choose a new password before continuing.',
        code: 'PASSWORD_CHANGE_REQUIRED',
      });
    }

    const session: SessionUser & {
      support?: SupportClaim;
      mustChangePassword?: boolean;
    } = {
      id: user.id,
      restaurantId: user.restaurantId,
      name: user.name,
      roleId: user.roleId,
      roleName: user.role.name,
      permissions: effectivePermissions(user),
      ...(user.mustChangePassword && !payload.sup ? { mustChangePassword: true } : {}),
    };
    if (payload.sup) {
      session.support = await resolveSupportClaim(
        this.prisma,
        payload.sup,
        user.restaurantId,
      );
    }
    return session;
  }
}
