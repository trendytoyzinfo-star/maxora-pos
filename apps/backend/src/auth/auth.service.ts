import {
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
  STAFF_ROLES,
  type LoginDto,
  type PinLoginDto,
  type RegisterDto,
  type SessionUser,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '@maxora/types';
import { normalizeEmail } from '@maxora/types';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { TwoFactorService } from './two-factor.service';
import {
  effectivePermissions,
  permissionInclude,
  type PermissionSource,
} from './effective-permissions';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly twoFactor: TwoFactorService,
  ) {}

  private toSessionUser(user: {
    id: string;
    restaurantId: string;
    name: string;
    roleId: string;
    role: { name: string; permissions: { permission: { key: string } }[] };
    permissionOverrides?: PermissionSource['permissionOverrides'];
    mustChangePassword?: boolean;
  }): SessionUser {
    return {
      id: user.id,
      restaurantId: user.restaurantId,
      name: user.name,
      roleId: user.roleId,
      roleName: user.role.name,
      permissions: effectivePermissions(user),
      // Only present while a temporary password is still in use.
      ...(user.mustChangePassword ? { mustChangePassword: true } : {}),
    };
  }

  /**
   * Change my own password (needs the current one). Ends every other session, clears the
   * "temporary password" flag and returns a fresh session for this browser.
   */
  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    if (newPassword.length < PASSWORD_MIN_LENGTH) {
      throw new BadRequestException(`The new password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
    }
    if (newPassword.length > PASSWORD_MAX_LENGTH) {
      throw new BadRequestException('The new password is too long.');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: permissionInclude,
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Session no longer valid');
    }
    // 400, not 401: a wrong current password must not look like an expired session.
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new BadRequestException('The current password is not correct.');
    }
    if (currentPassword === newPassword) {
      throw new BadRequestException('Choose a password different from the current one.');
    }
    if (user.email && newPassword.toLowerCase() === user.email.toLowerCase()) {
      throw new BadRequestException('The password cannot be your email address.');
    }
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: await bcrypt.hash(newPassword, 12),
        mustChangePassword: false,
        sessionsValidFrom: new Date(),
      },
      include: permissionInclude,
    });
    return this.issueSession(updated);
  }

  /**
   * Delete my own account (an app-store requirement). The person's details are
   * erased and the login closed; order and payment rows that point at the user
   * stay, because tax records must be kept. The last active owner cannot do
   * this, or the restaurant would be locked out.
   */
  async deleteOwnAccount(userId: string, password: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('Password is incorrect');
    }
    if (user.role.name === 'OWNER') {
      // Owners cannot delete themselves; the menu hides the option and the server refuses too.
      throw new ForbiddenException(
        'The owner account cannot be deleted from here. Contact support to close the restaurant.',
      );
    }
    if (user.role.name === 'OWNER') {
      const otherOwners = await this.prisma.user.count({
        where: {
          restaurantId: user.restaurantId,
          isActive: true,
          id: { not: user.id },
          role: { name: 'OWNER' },
        },
      });
      if (otherOwners === 0) {
        throw new ConflictException(
          'You are the only owner. Make someone else an owner first, or contact support to close the restaurant.',
        );
      }
    }
    const scrambled = await bcrypt.hash(
      `${userId}:${Date.now()}:${Math.random()}`,
      10,
    );
    await this.prisma.$transaction([
      this.prisma.deviceToken.deleteMany({ where: { userId } }),
      this.prisma.notification.deleteMany({
        where: { recipientUserId: userId },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: {
          name: 'Deleted user',
          email: null,
          phone: null,
          passwordHash: scrambled,
          pinHash: null,
          isActive: false,
          riderOnline: false,
          riderLat: null,
          riderLng: null,
          riderLocationAt: null,
          dashboardPrefs: Prisma.JsonNull,
          twoFactorSecret: null,
          twoFactorEnabled: false,
          twoFactorRecoveryHashes: [],
        },
      }),
    ]);
    return { ok: true };
  }

  async login(dto: LoginDto) {
    const include = permissionInclude;
    const id = dto.email.includes('@') ? normalizeEmail(dto.email) : dto.email.trim();
    let user: Awaited<ReturnType<typeof this.findLoginCandidate>> = null;
    // An email address, or a phone number as the login ID (delivery riders).
    // Every failure gives the same message so nothing reveals which IDs exist.
    if (id.includes('@')) {
      // An email is unique per restaurant, not across the server, so try every active account with it and take
      // the one whose password matches. Picking an arbitrary first row let a second restaurant's staff account
      // with the same email shadow the real one and lock its owner out.
      const candidates = await this.prisma.user.findMany({
        where: { email: id, isActive: true },
        include,
        orderBy: { createdAt: 'asc' },
        take: 10,
      });
      for (const u of candidates) {
        if (await bcrypt.compare(dto.password, u.passwordHash)) {
          user = u;
          break;
        }
      }
    } else {
      user = await this.findLoginCandidate(id, dto.password);
    }
    // The password is right but the account was blocked: say so (only ever shown with the correct password).
    if (!user) {
      const blocked = await this.blockedAccountMatches(id, dto.password);
      if (blocked) {
        throw new ForbiddenException({
          // An owner is only ever blocked by the platform team; staff are switched off by their owner.
          message: blocked.isOwner
            ? 'This account is blocked. Please contact support.'
            : 'Your account is switched off. Please ask your restaurant owner to switch it on.',
          code: 'ACCOUNT_BLOCKED',
        });
      }
    }
    if (!user) {
      // Spend comparable time when the ID is unknown, so timing does not reveal it.
      await bcrypt.compare(
        dto.password,
        '$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidi',
      );
      throw new UnauthorizedException('Invalid login ID or password');
    }

    // Only asked for after the password is right, so the response never
    // reveals which emails exist or which accounts use two-factor.
    if (user.twoFactorEnabled) {
      await this.twoFactor.verifyLogin(user, dto.totp);
    }

    // A phone that was removed by the owner cannot sign in again until it is allowed back.
    if (dto.deviceId) {
      const d = await this.prisma.posDevice.findUnique({
        where: {
          restaurantId_deviceId: {
            restaurantId: user.restaurantId,
            deviceId: dto.deviceId,
          },
        },
        select: { revokedAt: true },
      });
      if (d?.revokedAt) {
        throw new ForbiddenException({
          message: 'This phone was removed by the owner.',
          code: 'DEVICE_REVOKED',
        });
      }
    }
    // Block login if the restaurant is suspended or deleted
    await this.checkRestaurantActive(user.restaurantId);

    return this.issueSession(user, dto.deviceId);
  }

  /** Set when this login ID and password belong to a blocked account (isActive = false). Asked only after no active account matched. */
  private async blockedAccountMatches(id: string, password: string): Promise<{ isOwner: boolean } | null> {
    const tail = id.replace(/\D/g, '').slice(-10);
    const candidates = id.includes('@')
      ? await this.prisma.user.findMany({
          where: { email: id, isActive: false },
          select: { passwordHash: true, phone: true, role: { select: { name: true } } },
          take: 10,
        })
      : tail.length >= 6
        ? await this.prisma.user.findMany({
            where: { isActive: false, phone: { endsWith: tail.slice(-6) } },
            select: { passwordHash: true, phone: true, role: { select: { name: true } } },
            take: 10,
          })
        : [];
    for (const u of candidates) {
      if (!id.includes('@') && (u.phone ?? '').replace(/\D/g, '').slice(-10) !== tail) continue;
      if (await bcrypt.compare(password, u.passwordHash)) return { isOwner: u.role.name === 'OWNER' };
    }
    return null;
  }

  /** Phone-number login: compare real digits, then the password, against every active match. */
  private async findLoginCandidate(id: string, password: string) {
    const tail = id.replace(/\D/g, '').slice(-10);
    if (tail.length < 6) return null;
    const candidates = await this.prisma.user.findMany({
      where: { isActive: true, phone: { endsWith: tail.slice(-6) } },
      include: permissionInclude,
      take: 10,
    });
    for (const u of candidates) {
      if ((u.phone ?? '').replace(/\D/g, '').slice(-10) !== tail) continue;
      if (await bcrypt.compare(password, u.passwordHash)) return u;
    }
    return null;
  }

  async register(dto: RegisterDto) {
    // Sign-up is first-run setup. Once the server has a restaurant, anyone on
    // the network creating another would get an OWNER role - which carries the
    // instance-wide backup, update and sync permissions - so it stays closed
    // unless the host opts in (ALLOW_PUBLIC_SIGNUP=true) to run several tenants.
    if (
      process.env.ALLOW_PUBLIC_SIGNUP !== 'true' &&
      (await this.hasAnyRestaurant())
    ) {
      throw new ForbiddenException(
        'Sign-up is closed on this server. Ask the restaurant owner to create your account.',
      );
    }
    const email = normalizeEmail(dto.email);
    const existing = await this.prisma.user.findFirst({
      where: { email },
    });
    if (existing) {
      throw new BadRequestException(
        'An account with this email already exists',
      );
    }

    // Permissions are global, not per-tenant — upsert (idempotent) outside
    // the transaction below rather than re-creating them per restaurant.
    for (const permission of PERMISSIONS) {
      await this.prisma.permission.upsert({
        where: { key: permission.key },
        update: {},
        create: permission,
      });
    }
    const allPermissions = await this.prisma.permission.findMany();
    const permissionByKey = new Map(allPermissions.map((p) => [p.key, p]));

    const passwordHash = await bcrypt.hash(dto.password, 12);

    const owner = await this.prisma.$transaction(async (tx) => {
      const restaurant = await tx.restaurant.create({
        data: { name: dto.restaurantName },
      });
      const branch = await tx.branch.create({
        data: { restaurantId: restaurant.id, name: dto.branchName },
      });

      let ownerRoleId = '';
      for (const roleName of STAFF_ROLES) {
        const role = await tx.role.create({
          data: {
            restaurantId: restaurant.id,
            name: roleName,
            label: roleName.replace(/_/g, ' '),
          },
        });
        if (roleName === 'OWNER') ownerRoleId = role.id;

        const grantedKeys = DEFAULT_ROLE_PERMISSIONS[roleName];
        await tx.rolePermission.createMany({
          data: grantedKeys
            .map((key) => permissionByKey.get(key))
            .filter((p): p is NonNullable<typeof p> => Boolean(p))
            .map((permission) => ({
              roleId: role.id,
              permissionId: permission.id,
            })),
        });
      }

      const user = await tx.user.create({
        data: {
          restaurantId: restaurant.id,
          roleId: ownerRoleId,
          name: dto.ownerName,
          email,
          passwordHash,
        },
        include: permissionInclude,
      });

      await tx.userBranch.create({
        data: { userId: user.id, branchId: branch.id },
      });

      return user;
    });

    return this.issueSession(owner);
  }

  async hasAnyRestaurant(): Promise<boolean> {
    const restaurant = await this.prisma.restaurant.findFirst({
      select: { id: true },
    });
    return restaurant !== null;
  }

  async pinLogin(dto: PinLoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: dto.userId },
      include: permissionInclude,
    });

    if (!user || !user.isActive || !user.pinHash) {
      throw new UnauthorizedException('PIN login not available for this user');
    }
    // A 4-8 digit PIN must not be a way around the second factor.
    if (user.twoFactorEnabled) {
      throw new UnauthorizedException(
        'PIN login is off for accounts with two-factor authentication — sign in with your password',
      );
    }

    const valid = await bcrypt.compare(dto.pin, user.pinHash);
    if (!valid) {
      throw new UnauthorizedException('Incorrect PIN');
    }

    // Block login if the restaurant is suspended or deleted
    await this.checkRestaurantActive(user.restaurantId);

    return this.issueSession(user);
  }

  // ── Minimal suspend check ─────────────────────────────────────────────────
  /**
   * Throws ForbiddenException if the restaurant is SUSPENDED or DELETED.
   * Uses raw SQL so we don't depend on a regenerated Prisma client.
   */
  private async checkRestaurantActive(restaurantId: string): Promise<void> {
    const rows = await this.prisma.$queryRawUnsafe<{ status: string | null }[]>(
      `SELECT status FROM restaurants WHERE id = $1`,
      restaurantId,
    );
    const status = rows[0]?.status ?? null;
    if (status === 'SUSPENDED' || status === 'DELETED') {
      throw new ForbiddenException({
        message: 'This account is suspended. Please contact support.',
        code: 'RESTAURANT_SUSPENDED',
      });
    }
  }

  /**
   * Public demo only (DEMO_MODE=true on the demo server; refused everywhere else). Signs a visitor in as the configured demo
   * user with no password. The session carries `demo: true`, which the demo guard uses to block anything dangerous.
   */
  async demoLogin() {
    if (process.env.DEMO_MODE !== 'true')
      throw new NotFoundException('Not found');
    const email = process.env.DEMO_USER_EMAIL;
    if (!email) throw new NotFoundException('The demo user is not configured');
    const user = await this.prisma.user.findFirst({
      where: { email, isActive: true },
      include: permissionInclude,
    });
    if (!user)
      throw new NotFoundException(
        'The demo is being reset. Please try again in a minute.',
      );
    const sessionUser = this.toSessionUser(user);
    const token = await this.jwt.signAsync(
      { sub: user.id, demo: true, ms: Date.now() },
      { expiresIn: '3h' },
    );
    return { token, user: sessionUser };
  }

  private async issueSession(
    user: Parameters<AuthService['toSessionUser']>[0],
    deviceId?: string,
  ) {
    const sessionUser = this.toSessionUser(user);
    // `did` binds the session to one phone: JwtStrategy refuses it once that phone is removed.
    const token = await this.jwt.signAsync(
      deviceId
        ? { sub: user.id, did: deviceId, ms: Date.now() }
        : { sub: user.id, ms: Date.now() },
    );
    return { token, user: sessionUser };
  }
}
