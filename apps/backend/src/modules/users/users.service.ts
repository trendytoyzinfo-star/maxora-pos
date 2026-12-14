import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  SessionUser,
  CreateStaffDto,
  DepartmentDto,
  SetPermissionOverridesDto,
  SetPinDto,
  UpdateStaffDto,
} from '@maxora/types';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AuditService } from '../../audit/audit.service';
import {
  assertMayManageRole,
  userCeilingSubject,
} from '../../common/privilege-ceiling';
import {
  assertEmailFree,
  assertPhoneFree,
  normalizeEmail,
  phoneKey,
} from '../../common/account-identity';
import { PrismaService } from '../../prisma/prisma.service';
import { assertPlanAllows } from '../platform/plan-limits';

const SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  isActive: true,
  pinHash: true, // turned into `hasPin` below; the hash itself is never returned
  twoFactorEnabled: true,
  createdAt: true,
  roleId: true,
  role: { select: { id: true, name: true, label: true } },
  departmentId: true,
  department: { select: { id: true, name: true } },
  permissionOverrides: {
    select: {
      effect: true,
      reason: true,
      expiresAt: true,
      permission: { select: { key: true } },
    },
  },
  branches: { select: { branch: { select: { id: true, name: true } } } },
} as const;

/** Replace the PIN hash with a plain yes/no before a staff row leaves the server. */
function withPinFlag<T extends { pinHash: string | null }>(row: T) {
  const { pinHash, ...rest } = row;
  return { ...rest, hasPin: pinHash !== null };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(restaurantId: string) {
    const rows = await this.prisma.user.findMany({
      where: { restaurantId },
      select: SELECT,
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(withPinFlag);
  }

  listRoles(restaurantId: string) {
    return this.prisma.role.findMany({
      where: { restaurantId },
      orderBy: { label: 'asc' },
    });
  }

  async create(
    restaurantId: string,
    actorId: string,
    dto: CreateStaffDto,
    actor: SessionUser,
  ) {
    await this.assertRoleInRestaurant(restaurantId, dto.roleId);
    assertMayManageRole(
      actor,
      await this.roleWithKeys(restaurantId, dto.roleId),
    );
    await this.assertBranchesInRestaurant(restaurantId, dto.branchIds);
    await this.assertDepartmentInRestaurant(restaurantId, dto.departmentId);

    // One email / phone per account on the whole server (sign-in finds accounts by them).
    const email = normalizeEmail(dto.email);
    const phone = dto.phone?.trim() || null;
    if (email) await assertEmailFree(this.prisma, email);
    if (phone) await assertPhoneFree(this.prisma, phone);

    await assertPlanAllows(this.prisma, restaurantId, 'staff');

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const pinHash = dto.pin ? await bcrypt.hash(dto.pin, 12) : undefined;
    const created = await this.prisma.user.create({
      data: {
        restaurantId,
        name: dto.name,
        email,
        phone,
        pinHash,
        mustChangePassword: dto.mustChangePassword === true,
        roleId: dto.roleId,
        departmentId: dto.departmentId ?? undefined,
        passwordHash,
        branches: {
          create: dto.branchIds.map((branchId) => ({ branchId })),
        },
      },
      select: SELECT,
    });
    const user = withPinFlag(created);

    await this.audit.record({
      userId: actorId,
      action: 'staff.created',
      entity: 'User',
      entityId: user.id,
      metadata: {
        name: user.name,
        email: user.email,
        roleId: user.roleId,
        pinSet: user.hasPin,
        mustChangePassword: dto.mustChangePassword === true,
      },
    });

    return user;
  }

  async update(
    restaurantId: string,
    actorId: string,
    id: string,
    dto: UpdateStaffDto,
    actor: SessionUser,
  ) {
    const existing = await this.prisma.user.findFirst({
      where: { id, restaurantId },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
        permissionOverrides: { include: { permission: true } },
      },
    });
    if (!existing) {
      throw new NotFoundException('Staff account not found');
    }
    // Only someone with at least the target's access (role plus any direct grants) may change their password, email, role or status.
    assertMayManageRole(actor, userCeilingSubject(existing));
    if (dto.roleId && dto.roleId !== existing.roleId) {
      if (id === actor.id)
        throw new ForbiddenException('You cannot change your own role.');
      assertMayManageRole(
        actor,
        await this.roleWithKeys(restaurantId, dto.roleId),
      );
    }

    if (
      (dto.isActive === false || dto.roleId) &&
      existing.role.name === 'OWNER'
    ) {
      const otherActiveOwners = await this.prisma.user.count({
        where: {
          restaurantId,
          isActive: true,
          id: { not: id },
          role: { name: 'OWNER' },
        },
      });
      if (otherActiveOwners === 0) {
        throw new BadRequestException(
          'Cannot disable or change the role of the last active owner',
        );
      }
    }

    if (dto.roleId) {
      await this.assertRoleInRestaurant(restaurantId, dto.roleId);
    }
    if (dto.branchIds) {
      await this.assertBranchesInRestaurant(restaurantId, dto.branchIds);
    }
    await this.assertDepartmentInRestaurant(restaurantId, dto.departmentId);

    // A changed email or phone must not clash with any other account on the server.
    const email = dto.email === undefined ? undefined : normalizeEmail(dto.email);
    const phone = dto.phone === undefined ? undefined : dto.phone.trim() || null;
    if (email && email !== (existing.email ?? '').toLowerCase()) {
      await assertEmailFree(this.prisma, email, id);
    }
    if (phone && phoneKey(phone) !== phoneKey(existing.phone)) {
      await assertPhoneFree(this.prisma, phone, id);
    }

    // Re-enabling a disabled account counts against the plan like a new one.
    if (dto.isActive === true && !existing.isActive) {
      await assertPlanAllows(this.prisma, restaurantId, 'staff');
    }

    const passwordHash = dto.password
      ? await bcrypt.hash(dto.password, 12)
      : undefined;

    const updatedRow = await this.prisma.user.update({
      where: { id },
      data: {
        name: dto.name,
        email,
        phone,
        roleId: dto.roleId,
        departmentId: dto.departmentId,
        isActive: dto.isActive,
        passwordHash,
        // A new password ends every session signed in with the old one, and may ask for a new one at next sign-in.
        ...(passwordHash
          ? { sessionsValidFrom: new Date(), mustChangePassword: dto.mustChangePassword === true }
          : {}),
        ...(dto.branchIds
          ? {
              branches: {
                deleteMany: {},
                create: dto.branchIds.map((branchId) => ({ branchId })),
              },
            }
          : {}),
      },
      select: SELECT,
    });
    const updated = withPinFlag(updatedRow);

    // Never log `dto.password`/`passwordHash` — only the fields it's safe
    // for an owner reviewing history to see. `passwordChanged` is a boolean
    // flag, not the value, so a password rotation is still visible in the
    // trail without the audit log becoming a secondary place secrets leak.
    await this.audit.record({
      userId: actorId,
      action: 'staff.updated',
      entity: 'User',
      entityId: id,
      metadata: {
        name: dto.name,
        email: dto.email,
        phone: dto.phone,
        roleId: dto.roleId,
        isActive: dto.isActive,
        branchIds: dto.branchIds,
        passwordChanged: Boolean(dto.password),
        mustChangePassword: dto.password ? dto.mustChangePassword === true : undefined,
      },
    });

    return updated;
  }

  /**
   * Set, change or remove (pin = null) the quick-sign-in PIN of a staff account. The PIN is hashed like a password
   * and never returned or logged. Your own PIN also needs your current password; someone else's needs the same
   * rank over them as editing their password.
   */
  async setPin(
    restaurantId: string,
    actorId: string,
    id: string,
    dto: SetPinDto,
    actor: SessionUser,
  ) {
    const existing = await this.prisma.user.findFirst({
      where: { id, restaurantId },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
        permissionOverrides: { include: { permission: true } },
      },
    });
    if (!existing) {
      throw new NotFoundException('Staff account not found');
    }
    if (id === actorId) {
      const passwordOk =
        !!dto.currentPassword &&
        (await bcrypt.compare(dto.currentPassword, existing.passwordHash));
      if (!passwordOk) {
        throw new BadRequestException(
          'Enter your current password to change your own PIN.',
        );
      }
    } else {
      assertMayManageRole(actor, userCeilingSubject(existing));
    }

    const pinHash = dto.pin === null ? null : await bcrypt.hash(dto.pin, 12);
    await this.prisma.user.update({ where: { id }, data: { pinHash } });

    // Never log the PIN or its hash: only that it changed.
    await this.audit.record({
      userId: actorId,
      action: pinHash ? 'staff.pin_set' : 'staff.pin_removed',
      entity: 'User',
      entityId: id,
      metadata: { pinChanged: true },
    });

    return {
      hasPin: pinHash !== null,
      // PIN sign-in stays off for accounts with two-factor authentication.
      pinLoginAvailable: pinHash !== null && !existing.twoFactorEnabled,
    };
  }

  async remove(
    restaurantId: string,
    actorId: string,
    id: string,
    actor: SessionUser,
  ) {
    if (id === actorId) {
      throw new BadRequestException('You cannot delete your own account');
    }

    const existing = await this.prisma.user.findFirst({
      where: { id, restaurantId },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
        permissionOverrides: { include: { permission: true } },
      },
    });
    if (!existing) {
      throw new NotFoundException('Staff account not found');
    }
    assertMayManageRole(actor, userCeilingSubject(existing));

    if (existing.role.name === 'OWNER') {
      const otherActiveOwners = await this.prisma.user.count({
        where: {
          restaurantId,
          isActive: true,
          id: { not: id },
          role: { name: 'OWNER' },
        },
      });
      if (otherActiveOwners === 0) {
        throw new BadRequestException('Cannot delete the last active owner');
      }
    }

    try {
      await this.prisma.user.delete({ where: { id } });
    } catch (err) {
      // Order/Refund/PurchaseOrder/... all keep a required, non-cascading
      // reference to the staff member who created them, so history is never
      // silently lost. Once a staffer has touched a real order they can no
      // longer be hard-deleted — disable them instead (`isActive: false`).
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2003'
      ) {
        throw new BadRequestException(
          'This staff account has order, purchase, or inventory history and cannot be deleted. Disable it instead.',
        );
      }
      throw err;
    }

    await this.audit.record({
      userId: actorId,
      action: 'staff.deleted',
      entity: 'User',
      entityId: id,
      metadata: { name: existing.name, email: existing.email },
    });

    return { ok: true };
  }

  // --- Departments ---------------------------------------------------------

  listDepartments(restaurantId: string) {
    return this.prisma.department.findMany({
      where: { restaurantId },
      orderBy: { name: 'asc' },
      include: { _count: { select: { users: true } } },
    });
  }

  async createDepartment(
    restaurantId: string,
    actorId: string,
    dto: DepartmentDto,
  ) {
    try {
      const dept = await this.prisma.department.create({
        data: { restaurantId, name: dto.name },
      });
      await this.audit.record({
        userId: actorId,
        action: 'department.created',
        entity: 'Department',
        entityId: dept.id,
        metadata: { name: dept.name },
      });
      return dept;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException(
          'A department with this name already exists',
        );
      }
      throw err;
    }
  }

  async renameDepartment(
    restaurantId: string,
    actorId: string,
    id: string,
    dto: DepartmentDto,
  ) {
    const existing = await this.prisma.department.findFirst({
      where: { id, restaurantId },
    });
    if (!existing) throw new NotFoundException('Department not found');
    try {
      const dept = await this.prisma.department.update({
        where: { id },
        data: { name: dto.name },
      });
      await this.audit.record({
        userId: actorId,
        action: 'department.renamed',
        entity: 'Department',
        entityId: id,
        metadata: { from: existing.name, to: dto.name },
      });
      return dept;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException(
          'A department with this name already exists',
        );
      }
      throw err;
    }
  }

  async removeDepartment(restaurantId: string, actorId: string, id: string) {
    const existing = await this.prisma.department.findFirst({
      where: { id, restaurantId },
    });
    if (!existing) throw new NotFoundException('Department not found');
    // users.departmentId is ON DELETE SET NULL: staff are kept, just unassigned.
    await this.prisma.department.delete({ where: { id } });
    await this.audit.record({
      userId: actorId,
      action: 'department.deleted',
      entity: 'Department',
      entityId: id,
      metadata: { name: existing.name },
    });
    return { ok: true };
  }

  // --- Per-user permission overrides ---------------------------------------

  /**
   * Replace a user's overrides. Guard rails:
   *  - you can't change your own overrides (no self-escalation or self-lockout),
   *  - the OWNER role is never overridable (can't strand the account),
   *  - you can only GRANT a permission you hold yourself (no escalation),
   *  - unknown keys and duplicate keys are rejected, past expiries too.
   */
  async setPermissionOverrides(
    restaurantId: string,
    actor: { id: string; permissions: string[] },
    targetId: string,
    dto: SetPermissionOverridesDto,
  ) {
    if (targetId === actor.id) {
      throw new BadRequestException(
        'You cannot change your own permission overrides',
      );
    }
    const target = await this.prisma.user.findFirst({
      where: { id: targetId, restaurantId },
      include: { role: true },
    });
    if (!target) throw new NotFoundException('Staff account not found');
    if (target.role.name === 'OWNER') {
      throw new BadRequestException(
        'The owner role cannot have permission overrides',
      );
    }

    const keys = dto.overrides.map((o) => o.permissionKey);
    if (new Set(keys).size !== keys.length) {
      throw new BadRequestException('Each permission can appear only once');
    }
    const perms = await this.prisma.permission.findMany({
      where: { key: { in: keys } },
    });
    const byKey = new Map(perms.map((p) => [p.key, p]));
    const now = Date.now();
    for (const o of dto.overrides) {
      if (!byKey.has(o.permissionKey)) {
        throw new BadRequestException(`Unknown permission: ${o.permissionKey}`);
      }
      if (
        o.effect === 'GRANT' &&
        !actor.permissions.includes(o.permissionKey)
      ) {
        throw new BadRequestException(
          `You cannot grant "${o.permissionKey}" because you do not hold it yourself`,
        );
      }
      if (o.expiresAt && new Date(o.expiresAt).getTime() <= now) {
        throw new BadRequestException('Expiry must be in the future');
      }
    }

    await this.prisma.$transaction([
      this.prisma.userPermissionOverride.deleteMany({
        where: { userId: targetId },
      }),
      this.prisma.userPermissionOverride.createMany({
        data: dto.overrides.map((o) => ({
          userId: targetId,
          permissionId: byKey.get(o.permissionKey)!.id,
          effect: o.effect,
          reason: o.reason || null,
          expiresAt: o.expiresAt ? new Date(o.expiresAt) : null,
        })),
      }),
    ]);

    await this.audit.record({
      userId: actor.id,
      action: 'staff.permissions_overridden',
      entity: 'User',
      entityId: targetId,
      metadata: {
        overrides: dto.overrides.map((o) => ({
          key: o.permissionKey,
          effect: o.effect,
          expiresAt: o.expiresAt ?? null,
        })),
      },
    });

    return withPinFlag(
      await this.prisma.user.findFirstOrThrow({
        where: { id: targetId },
        select: SELECT,
      }),
    );
  }

  private async assertDepartmentInRestaurant(
    restaurantId: string,
    departmentId: string | null | undefined,
  ) {
    if (!departmentId) return;
    const dept = await this.prisma.department.findFirst({
      where: { id: departmentId, restaurantId },
    });
    if (!dept)
      throw new BadRequestException('Department not found for this restaurant');
  }

  private async roleWithKeys(restaurantId: string, roleId: string) {
    return this.prisma.role.findFirstOrThrow({
      where: { id: roleId, restaurantId },
      select: {
        name: true,
        permissions: { select: { permission: { select: { key: true } } } },
      },
    });
  }

  private async assertRoleInRestaurant(restaurantId: string, roleId: string) {
    const role = await this.prisma.role.findFirst({
      where: { id: roleId, restaurantId },
    });
    if (!role) {
      throw new BadRequestException('Role not found for this restaurant');
    }
  }

  private async assertBranchesInRestaurant(
    restaurantId: string,
    branchIds: string[],
  ) {
    const count = await this.prisma.branch.count({
      where: { id: { in: branchIds }, restaurantId },
    });
    if (count !== branchIds.length) {
      throw new BadRequestException('One or more branches are invalid');
    }
  }
}
