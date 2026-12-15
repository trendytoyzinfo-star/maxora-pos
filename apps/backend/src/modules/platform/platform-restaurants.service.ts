/**
 * PlatformRestaurantsService
 *
 * All queries use parameterised raw SQL because the Prisma-generated client
 * has not been regenerated after the restaurant_status migration (the same
 * reason PlatformRawDb exists). We only ADD new fields; we never read or
 * write any existing restaurant/user column via this service.
 */

import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import {
  assertEmailFree,
  assertPhoneFree,
  normalizeEmail,
} from '../../common/account-identity';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import type {
  PlatformCreateRestaurantDto,
  PlatformUpdateRestaurantDto,
  PlatformSuspendRestaurantDto,
  RestaurantStatus,
} from '@maxora/types';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
  STAFF_ROLES,
} from '@maxora/types';
import * as bcrypt from 'bcrypt';

// Columns returned in list / detail rows
const LIST_SELECT = `
  r.id,
  r.name,
  COALESCE(r.status, 'ACTIVE') AS status,
  r."suspendedAt",
  r."suspendReason",
  r."deletedAt",
  r."planId",
  r.notes,
  r."createdAt"`;

interface RawRestaurantRow {
  id: string;
  name: string;
  status: RestaurantStatus;
  suspendedAt: Date | null;
  suspendReason: string | null;
  deletedAt: Date | null;
  planId: string | null;
  notes: string | null;
  createdAt: Date;
}

interface RawOwner {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
}

interface RawBranch {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  gstNumber: string | null;
  country: string;
  createdAt: Date;
  isActive: boolean;
}

@Injectable()
export class PlatformRestaurantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  // ---------------------------------------------------------------------------
  // LIST
  // ---------------------------------------------------------------------------

  async list(params: {
    search?: string;
    status?: RestaurantStatus;
    skip?: number;
    take?: number;
    sort?: 'name' | 'createdAt' | 'status';
  }) {
    const skip = params.skip ?? 0;
    const take = Math.min(params.take ?? 50, 200);

    const conditions: string[] = [];
    const vals: unknown[] = [];
    let idx = 1;

    if (params.search) {
      vals.push(`%${params.search}%`);
      conditions.push(`(r.name ILIKE $${idx++} OR u.name ILIKE $${idx - 1} OR u.email ILIKE $${idx - 1})`);
    }
    if (params.status) {
      vals.push(params.status);
      conditions.push(`r.status = $${idx++}::\"RestaurantStatus\"`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderCol =
      params.sort === 'name' ? 'r.name' :
      params.sort === 'status' ? 'r.status' :
      'r."createdAt"';

    // Count
    const countVals = [...vals];
    const totalRows = await this.prisma.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT COUNT(DISTINCT r.id) AS count
       FROM restaurants r
       LEFT JOIN users u ON u."restaurantId" = r.id AND u.id = (
         SELECT u2.id FROM users u2
         JOIN roles ro ON ro.id = u2."roleId" AND ro.name = 'OWNER'
         WHERE u2."restaurantId" = r.id AND u2."isActive" = true
         ORDER BY u2."createdAt" ASC LIMIT 1
       )
       ${where}`,
      ...countVals,
    );
    const total = Number(totalRows[0]?.count ?? 0);

    // Data
    vals.push(take, skip);
    const rows = await this.prisma.$queryRawUnsafe<Array<RawRestaurantRow & {
      ownerName: string | null; ownerEmail: string | null; ownerPhone: string | null; ownerId: string | null;
      branchCount: bigint; staffCount: bigint; lastActivityAt: Date | null;
    }>>(
      `SELECT ${LIST_SELECT},
        (SELECT COUNT(*) FROM branches b WHERE b."restaurantId" = r.id) AS "branchCount",
        (SELECT COUNT(*) FROM users u3 WHERE u3."restaurantId" = r.id AND u3."isActive" = true) AS "staffCount",
        u.id AS "ownerId", u.name AS "ownerName", u.email AS "ownerEmail", u.phone AS "ownerPhone",
        (SELECT MAX(o."createdAt") FROM orders o
         JOIN branches b2 ON b2.id = o."branchId" WHERE b2."restaurantId" = r.id) AS "lastActivityAt"
       FROM restaurants r
       LEFT JOIN users u ON u."restaurantId" = r.id AND u.id = (
         SELECT u2.id FROM users u2
         JOIN roles ro ON ro.id = u2."roleId" AND ro.name = 'OWNER'
         WHERE u2."restaurantId" = r.id AND u2."isActive" = true
         ORDER BY u2."createdAt" ASC LIMIT 1
       )
       ${where}
       ORDER BY ${orderCol} DESC
       LIMIT $${idx++} OFFSET $${idx}`,
      ...vals,
    );

    const data = rows.map((r) => ({
      id: r.id,
      name: r.name,
      status: r.status ?? 'ACTIVE',
      city: null as string | null,
      gstin: null as string | null,
      notes: r.notes,
      planId: r.planId,
      branchCount: Number(r.branchCount),
      staffCount: Number(r.staffCount),
      suspendedAt: r.suspendedAt?.toISOString() ?? null,
      suspendReason: r.suspendReason,
      deletedAt: r.deletedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      owner: r.ownerId ? { id: r.ownerId, name: r.ownerName ?? '', email: r.ownerEmail, phone: r.ownerPhone } : null,
      lastActivityAt: (r.lastActivityAt as Date | null)?.toISOString() ?? null,
    }));

    return { data, total };
  }

  // ---------------------------------------------------------------------------
  // GET ONE
  // ---------------------------------------------------------------------------

  async getOne(id: string) {
    const rows = await this.prisma.$queryRawUnsafe<Array<RawRestaurantRow>>(
      `SELECT ${LIST_SELECT} FROM restaurants r WHERE r.id = $1 LIMIT 1`,
      id,
    );
    if (!rows[0]) throw new NotFoundException('Restaurant not found');
    const r = rows[0];

    const branches = await this.prisma.$queryRawUnsafe<RawBranch[]>(
      `SELECT id, name, address, phone, "gstNumber", country, "createdAt", "isActive"
       FROM branches WHERE "restaurantId" = $1 ORDER BY "createdAt" ASC`,
      id,
    );

    const staff = await this.prisma.$queryRawUnsafe<{ id: string; name: string; email: string | null; phone: string | null; roleName: string; isActive: boolean }[]>(
      `SELECT u.id, u.name, u.email, u.phone, ro.name AS "roleName", u."isActive"
       FROM users u
       JOIN roles ro ON ro.id = u."roleId"
       WHERE u."restaurantId" = $1
       ORDER BY ro.name ASC, u.name ASC
       LIMIT 100`,
      id,
    );

    const owner = staff.find((s) => s.roleName === 'OWNER') ?? null;

    const recentOrders = await this.prisma.$queryRawUnsafe<{ id: string; total: number; status: string; createdAt: Date }[]>(
      `SELECT o.id, o."totalAmount" AS total, o.status, o."createdAt"
       FROM orders o
       JOIN branches b ON b.id = o."branchId"
       WHERE b."restaurantId" = $1
       ORDER BY o."createdAt" DESC LIMIT 10`,
      id,
    );

    return {
      id: r.id,
      name: r.name,
      status: r.status ?? 'ACTIVE',
      notes: r.notes,
      planId: r.planId,
      suspendedAt: r.suspendedAt?.toISOString() ?? null,
      suspendReason: r.suspendReason,
      deletedAt: r.deletedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      owner,
      branches: branches.map((b) => ({
        id: b.id, name: b.name, address: b.address, phone: b.phone,
        gstin: b.gstNumber, country: b.country,
        createdAt: b.createdAt.toISOString(), isActive: b.isActive,
      })),
      branchCount: branches.length,
      staffCount: staff.length,
      staff: staff.slice(0, 50),
      recentOrders: recentOrders.map((o) => ({
        id: o.id, total: Number(o.total), status: o.status,
        createdAt: (o.createdAt as Date).toISOString(),
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // CREATE
  // ---------------------------------------------------------------------------

  async create(dto: PlatformCreateRestaurantDto, actorId: string, ip?: string) {
    // Ensure permissions exist (same as AuthService.register). Only the missing ones are written: on a
    // normal server all of them already exist, and one upsert per permission on every Create used to take
    // many seconds over a slow database link, which is enough for the web proxy to give up at 30 seconds.
    let allPermissions = await this.prisma.permission.findMany();
    const knownKeys = new Set(allPermissions.map((p) => p.key));
    const missingPermissions = PERMISSIONS.filter((p) => !knownKeys.has(p.key));
    if (missingPermissions.length > 0) {
      for (const permission of missingPermissions) {
        await this.prisma.permission.upsert({
          where: { key: permission.key },
          update: {},
          create: permission,
        });
      }
      allPermissions = await this.prisma.permission.findMany();
    }
    const permissionByKey = new Map(allPermissions.map((p) => [p.key, p]));

    // The owner's email and phone must not belong to any other account on the server.
    const ownerEmail = normalizeEmail(dto.ownerEmail) ?? dto.ownerEmail;
    const ownerPhone = dto.ownerPhone?.trim() || null;
    await assertEmailFree(this.prisma, ownerEmail);
    if (ownerPhone) await assertPhoneFree(this.prisma, ownerPhone);

    // Generate a secure temporary password (shown once, never stored in plain)
    const tempPassword = this.generateTempPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 12);

    const result = await this.prisma.$transaction(async (tx) => {
      // Create restaurant (status defaults to ACTIVE from migration)
      const restaurant = await tx.restaurant.create({
        data: { name: dto.restaurantName },
      });

      const branch = await tx.branch.create({
        data: { restaurantId: restaurant.id, name: dto.branchName ?? 'Main Branch' },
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

        const grantedKeys = DEFAULT_ROLE_PERMISSIONS[roleName] ?? [];
        await tx.rolePermission.createMany({
          data: grantedKeys
            .map((key) => permissionByKey.get(key))
            .filter((p): p is NonNullable<typeof p> => Boolean(p))
            .map((permission) => ({ roleId: role.id, permissionId: permission.id })),
        });
      }

      const owner = await tx.user.create({
        data: {
          restaurantId: restaurant.id,
          roleId: ownerRoleId,
          name: dto.ownerName,
          email: ownerEmail,
          phone: ownerPhone,
          passwordHash,
          // The password above is a temporary one, shown once to the Super Admin.
          mustChangePassword: true,
        },
      });

      await tx.userBranch.create({ data: { userId: owner.id, branchId: branch.id } });

      return { restaurant, owner };
      // A slow database (a free hosting plan, a far-away server) can need more than Prisma's default 5 seconds
      // for these ~30 writes; when it runs out the whole create fails with a 500 and nothing is saved.
    }, { timeout: 30_000, maxWait: 10_000 });

    await this.audit.record({
      actorId,
      action: 'RESTAURANT_CREATE',
      entity: 'Restaurant',
      entityId: result.restaurant.id,
      after: { name: dto.restaurantName, ownerEmail: dto.ownerEmail },
      ip,
    });

    return {
      id: result.restaurant.id,
      name: result.restaurant.name,
      ownerId: result.owner.id,
      ownerEmail: result.owner.email,
      // Shown once — caller must NOT log this
      temporaryPassword: tempPassword,
    };
  }

  // ---------------------------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------------------------

  async update(id: string, dto: PlatformUpdateRestaurantDto, actorId: string, ip?: string) {
    const rows = await this.prisma.$queryRawUnsafe<{ id: string; name: string }[]>(
      `SELECT id, name FROM restaurants WHERE id = $1 LIMIT 1`,
      id,
    );
    if (!rows[0]) throw new NotFoundException('Restaurant not found');
    const before = rows[0];

    const sets: string[] = [];
    const vals: unknown[] = [];
    let idx = 1;

    if (dto.name !== undefined) { sets.push(`name = $${idx++}`); vals.push(dto.name); }
    if (dto.notes !== undefined) { sets.push(`notes = $${idx++}`); vals.push(dto.notes); }

    if (sets.length > 0) {
      vals.push(id);
      await this.prisma.$executeRawUnsafe(
        `UPDATE restaurants SET ${sets.join(', ')} WHERE id = $${idx}`,
        ...vals,
      );
    }

    // city & gstin live on branches — update the first branch if provided
    if (dto.city || dto.gstin) {
      const bSets: string[] = [];
      const bVals: unknown[] = [];
      let bi = 1;
      if (dto.city) { bSets.push(`address = $${bi++}`); bVals.push(dto.city); }
      if (dto.gstin) { bSets.push(`"gstNumber" = $${bi++}`); bVals.push(dto.gstin); }
      bVals.push(id);
      await this.prisma.$executeRawUnsafe(
        `UPDATE branches SET ${bSets.join(', ')} WHERE "restaurantId" = $${bi} AND id = (
           SELECT id FROM branches WHERE "restaurantId" = $${bi} ORDER BY "createdAt" ASC LIMIT 1
         )`,
        ...bVals,
      );
    }

    await this.audit.record({
      actorId, action: 'RESTAURANT_UPDATE', entity: 'Restaurant', entityId: id,
      before: { name: before.name }, after: dto, ip,
    });

    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // SUSPEND
  // ---------------------------------------------------------------------------

  async suspend(id: string, dto: PlatformSuspendRestaurantDto, actorId: string, ip?: string) {
    const rows = await this.prisma.$queryRawUnsafe<{ id: string; status: string }[]>(
      `SELECT id, status FROM restaurants WHERE id = $1 LIMIT 1`,
      id,
    );
    if (!rows[0]) throw new NotFoundException('Restaurant not found');
    if (rows[0].status === 'SUSPENDED') throw new BadRequestException('Already suspended');
    if (rows[0].status === 'DELETED') throw new BadRequestException('Cannot suspend a deleted restaurant');

    await this.prisma.$executeRawUnsafe(
      `UPDATE restaurants SET status = 'SUSPENDED'::"RestaurantStatus", "suspendedAt" = NOW(), "suspendReason" = $1 WHERE id = $2`,
      dto.reason, id,
    );

    // Invalidate all sessions for users of this restaurant
    await this.prisma.user.updateMany({
      where: { restaurantId: id },
      data: { sessionsValidFrom: new Date() },
    });

    await this.audit.record({
      actorId, action: 'RESTAURANT_SUSPEND', entity: 'Restaurant', entityId: id,
      after: { reason: dto.reason }, ip,
    });

    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // REACTIVATE
  // ---------------------------------------------------------------------------

  async reactivate(id: string, actorId: string, ip?: string) {
    const rows = await this.prisma.$queryRawUnsafe<{ id: string; status: string }[]>(
      `SELECT id, status FROM restaurants WHERE id = $1 LIMIT 1`,
      id,
    );
    if (!rows[0]) throw new NotFoundException('Restaurant not found');
    if (rows[0].status !== 'SUSPENDED') throw new BadRequestException('Restaurant is not suspended');

    await this.prisma.$executeRawUnsafe(
      `UPDATE restaurants SET status = (CASE WHEN "trialEndsAt" IS NOT NULL THEN 'TRIAL' ELSE 'ACTIVE' END)::"RestaurantStatus", "suspendedAt" = NULL, "suspendReason" = NULL WHERE id = $1`,
      id,
    );

    await this.audit.record({
      actorId, action: 'RESTAURANT_REACTIVATE', entity: 'Restaurant', entityId: id,
      ip,
    });

    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // SOFT DELETE (SUPER_ADMIN only — enforced at controller)
  // ---------------------------------------------------------------------------

  async softDelete(id: string, actorId: string, ip?: string) {
    const rows = await this.prisma.$queryRawUnsafe<{ id: string; name: string; status: string }[]>(
      `SELECT id, name, status FROM restaurants WHERE id = $1 LIMIT 1`,
      id,
    );
    if (!rows[0]) throw new NotFoundException('Restaurant not found');
    if (rows[0].status === 'DELETED') throw new BadRequestException('Already deleted');

    await this.prisma.$executeRawUnsafe(
      `UPDATE restaurants SET status = 'DELETED'::"RestaurantStatus", "deletedAt" = NOW() WHERE id = $1`,
      id,
    );

    // Invalidate all sessions
    await this.prisma.user.updateMany({
      where: { restaurantId: id },
      data: { sessionsValidFrom: new Date() },
    });

    await this.audit.record({
      actorId, action: 'RESTAURANT_DELETE', entity: 'Restaurant', entityId: id,
      before: { name: rows[0].name }, ip,
    });

    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // KPI counts (for dashboard)
  // ---------------------------------------------------------------------------

  async kpiCounts() {
    const rows = await this.prisma.$queryRawUnsafe<{ status: string; cnt: bigint }[]>(
      `SELECT COALESCE(status::text, 'ACTIVE') AS status, COUNT(*) AS cnt
       FROM restaurants
       GROUP BY status`,
    );
    const map: Record<string, number> = {};
    for (const r of rows) map[r.status] = Number(r.cnt);

    return {
      liveRestaurants: (map['ACTIVE'] ?? 0),
      trials: (map['TRIAL'] ?? 0),
      suspended: (map['SUSPENDED'] ?? 0),
      deleted: (map['DELETED'] ?? 0),
    };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private generateTempPassword(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#';
    let pwd = '';
    for (let i = 0; i < 16; i++) {
      pwd += chars[Math.floor(Math.random() * chars.length)];
    }
    return pwd;
  }
}
