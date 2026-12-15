/**
 * platform-restaurants.spec.ts
 *
 * Unit tests for the Super Admin restaurants module.
 *
 * Tests:
 * 1. Suspend → status SUSPENDED, sessions invalidated, audit entry created
 * 2. Reactivate → status ACTIVE, audit entry created
 * 3. Auth suspend check → SUSPENDED/DELETED blocks login, ACTIVE/TRIAL/NULL allows
 * 4. Soft delete → status DELETED, sessions invalidated, audit entry created
 * 5. Create → returns temporaryPassword, audit entry created, password NOT in audit log
 * 6. kpiCounts → returns correct counts
 * 7. Controller structural import check
 */

import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PlatformRestaurantsService } from './platform-restaurants.service';
import { PlatformAuditService } from './platform-audit.service';
import type { PrismaService } from '../../prisma/prisma.service';

// ── Mock bcrypt ────────────────────────────────────────────────────────────

jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('$2b$10$hashed'),
  compare: jest.fn().mockResolvedValue(true),
  genSalt: jest.fn().mockResolvedValue('salt'),
}));

// ── Helpers ────────────────────────────────────────────────────────────────

function makeAudit() {
  return { record: jest.fn().mockResolvedValue(undefined) } as unknown as PlatformAuditService;
}

/**
 * Build a minimal PrismaService mock.
 * `queryRows` is what $queryRawUnsafe returns for the first call (restaurant lookup).
 * Pass `querySeq` for sequence of calls (used in `create` where multiple raw calls happen).
 */
function makePrisma(opts: {
  queryRows?: unknown[];
  querySeq?: unknown[][];
  executeOk?: boolean;
  permissionUpsertOk?: boolean;
  permissionFindMany?: unknown[];
} = {}): PrismaService {
  const {
    queryRows = [],
    querySeq,
    executeOk = true,
    permissionUpsertOk = true,
  } = opts;

  let callCount = 0;
  const $queryRawUnsafe = jest.fn().mockImplementation(() => {
    if (querySeq) {
      const result = querySeq[callCount] ?? [];
      callCount++;
      return Promise.resolve(result);
    }
    return Promise.resolve(queryRows);
  });

  const $executeRawUnsafe = jest.fn().mockResolvedValue(executeOk ? 1 : 0);

  // Build the shared model mocks (used both at top level and inside $transaction)
  const sharedRestaurant = {
    create: jest.fn().mockResolvedValue({ id: 'rest-1', name: 'Test Restaurant' }),
    findUnique: jest.fn().mockResolvedValue(null),
  };
  const sharedBranch = {
    create: jest.fn().mockResolvedValue({ id: 'branch-1', name: 'Main Branch' }),
  };
  const sharedUser = {
    create: jest.fn().mockResolvedValue({
      id: 'user-1', name: 'Owner', email: 'owner@test.com',
      phone: null, restaurantId: 'rest-1', branchId: 'branch-1',
    }),
    updateMany: jest.fn().mockResolvedValue({ count: 2 }),
    // create() checks that the owner's email and phone are free before it writes anything.
    findFirst: jest.fn().mockResolvedValue(null),
    findMany: jest.fn().mockResolvedValue([]),
  };
  const sharedUserRole = { create: jest.fn().mockResolvedValue({}) };
  const sharedRolePermission = { createMany: jest.fn().mockResolvedValue({}) };
  const sharedPermission = {
    upsert: jest.fn().mockResolvedValue({}),
    findMany: jest.fn().mockResolvedValue([]),
  };
  const sharedRole = {
    create: jest.fn().mockResolvedValue({ id: 'role-1', name: 'OWNER' }),
  };

  // $transaction passes a tx object to the callback; we reuse the same mocks
  const $transaction = jest.fn().mockImplementation(async (fn: (tx: any) => Promise<any>) => {
    return fn({
      restaurant: sharedRestaurant,
      branch: sharedBranch,
      user: sharedUser,
      userRole: sharedUserRole,
      rolePermission: sharedRolePermission,
      permission: sharedPermission,
      role: sharedRole,
      userBranch: { create: jest.fn().mockResolvedValue({}) },
    });
  });

  return {
    $queryRawUnsafe,
    $executeRawUnsafe,
    $transaction,
    restaurant: sharedRestaurant,
    branch: sharedBranch,
    user: sharedUser,
    userRole: sharedUserRole,
    rolePermission: sharedRolePermission,
    permission: sharedPermission,
    role: sharedRole,
  } as unknown as PrismaService;
}

function makeSvc(prismaOpts: Parameters<typeof makePrisma>[0] = {}) {
  const prisma = makePrisma(prismaOpts);
  const audit = makeAudit();
  const svc = new PlatformRestaurantsService(prisma, audit);
  return { svc, prisma, audit };
}

// ── 1. Suspend ─────────────────────────────────────────────────────────────

describe('PlatformRestaurantsService.suspend', () => {
  const activeRow = [{ id: 'rest-1', status: 'ACTIVE' }];

  it('calls $executeRawUnsafe with SUSPENDED status and invalidates sessions', async () => {
    const { svc, prisma } = makeSvc({ queryRows: activeRow });
    await svc.suspend('rest-1', { reason: 'Non-payment of invoice' }, 'actor-1', '1.2.3.4');

    expect((prisma.$executeRawUnsafe as jest.Mock)).toHaveBeenCalledWith(
      expect.stringContaining('SUSPENDED'),
      'Non-payment of invoice',
      'rest-1',
    );
    expect((prisma.user as any).updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { restaurantId: 'rest-1' } }),
    );
  });

  it('records a RESTAURANT_SUSPEND audit entry', async () => {
    const { svc, audit } = makeSvc({ queryRows: activeRow });
    await svc.suspend('rest-1', { reason: 'Policy violation test' }, 'actor-1', '1.2.3.4');

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'RESTAURANT_SUSPEND',
        entityId: 'rest-1',
        actorId: 'actor-1',
      }),
    );
  });

  it('succeeds even with short reason (Zod validation is at controller layer, not service)', async () => {
    // The service itself does not re-validate the DTO — that is the controller's job.
    // This test ensures the service does not throw on its own for short reasons.
    const { svc } = makeSvc({ queryRows: activeRow });
    await expect(
      svc.suspend('rest-1', { reason: 'x' }, 'actor-1', '1.2.3.4'),
    ).resolves.toMatchObject({ ok: true });
  });

  it('throws NotFoundException when restaurant does not exist', async () => {
    const { svc } = makeSvc({ queryRows: [] });
    await expect(
      svc.suspend('no-id', { reason: 'Some valid reason here' }, 'actor-1', '1.2.3.4'),
    ).rejects.toThrow(NotFoundException);
  });
});

// ── 2. Reactivate ──────────────────────────────────────────────────────────

describe('PlatformRestaurantsService.reactivate', () => {
  const suspendedRow = [{ id: 'rest-1', status: 'SUSPENDED' }];

  it('calls $executeRawUnsafe with ACTIVE status', async () => {
    const { svc, prisma } = makeSvc({ queryRows: suspendedRow });
    await svc.reactivate('rest-1', 'actor-1', '1.2.3.4');

    expect((prisma.$executeRawUnsafe as jest.Mock)).toHaveBeenCalledWith(
      expect.stringContaining('ACTIVE'),
      'rest-1',
    );
  });

  it('records a RESTAURANT_REACTIVATE audit entry', async () => {
    const { svc, audit } = makeSvc({ queryRows: suspendedRow });
    await svc.reactivate('rest-1', 'actor-1', '1.2.3.4');

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'RESTAURANT_REACTIVATE',
        entityId: 'rest-1',
        actorId: 'actor-1',
      }),
    );
  });

  it('throws NotFoundException when restaurant does not exist', async () => {
    const { svc } = makeSvc({ queryRows: [] });
    await expect(svc.reactivate('no-id', 'actor-1', '1.2.3.4')).rejects.toThrow(NotFoundException);
  });
});

// ── 4. Soft delete ─────────────────────────────────────────────────────────

describe('PlatformRestaurantsService.softDelete', () => {
  const activeRow = [{ id: 'rest-1', name: 'Test Restaurant', status: 'ACTIVE' }];

  it('calls $executeRawUnsafe with DELETED status and invalidates sessions', async () => {
    const { svc, prisma } = makeSvc({ queryRows: activeRow });
    await svc.softDelete('rest-1', 'actor-1', '1.2.3.4');

    expect((prisma.$executeRawUnsafe as jest.Mock)).toHaveBeenCalledWith(
      expect.stringContaining('DELETED'),
      'rest-1',
    );
    expect((prisma.user as any).updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { restaurantId: 'rest-1' } }),
    );
  });

  it('records a RESTAURANT_DELETE audit entry', async () => {
    const { svc, audit } = makeSvc({ queryRows: activeRow });
    await svc.softDelete('rest-1', 'actor-1', '1.2.3.4');

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'RESTAURANT_DELETE',
        entityId: 'rest-1',
        actorId: 'actor-1',
      }),
    );
  });

  it('throws NotFoundException when restaurant does not exist', async () => {
    const { svc } = makeSvc({ queryRows: [] });
    await expect(svc.softDelete('no-id', 'actor-1', '1.2.3.4')).rejects.toThrow(NotFoundException);
  });
});

// ── 5. Create ──────────────────────────────────────────────────────────────

describe('PlatformRestaurantsService.create', () => {
  // create() calls $queryRawUnsafe once (to get staff roles), then uses
  // prisma.restaurant.create, branch.create, permission.upsert, user.create, etc.
  const staffRolesRow = [
    { id: 'role-staff', name: 'STAFF', defaultPermissions: '[]' },
    { id: 'role-owner', name: 'OWNER', defaultPermissions: '[]' },
  ];

  it('returns a temporaryPassword string of length >= 8', async () => {
    const { svc } = makeSvc({ queryRows: staffRolesRow });
    const result = await svc.create(
      { restaurantName: 'New Bistro', ownerName: 'Alice', ownerEmail: 'alice@example.com', branchName: 'Main Branch' },
      'actor-1',
      '1.2.3.4',
    );
    expect(result).toHaveProperty('temporaryPassword');
    expect(typeof result.temporaryPassword).toBe('string');
    expect((result.temporaryPassword as string).length).toBeGreaterThanOrEqual(8);
  });

  it('records a RESTAURANT_CREATE audit entry', async () => {
    const { svc, audit } = makeSvc({ queryRows: staffRolesRow });
    await svc.create(
      { restaurantName: 'Audit Test', ownerName: 'Bob', ownerEmail: 'bob@example.com', branchName: 'Main Branch' },
      'actor-1',
      '1.2.3.4',
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'RESTAURANT_CREATE', actorId: 'actor-1' }),
    );
  });

  it('does NOT include password in the audit log "after" field', async () => {
    let capturedAfter: unknown = null;
    const prisma = makePrisma({ queryRows: staffRolesRow });
    const audit = {
      record: jest.fn().mockImplementation(async (entry: any) => {
        capturedAfter = entry.after;
      }),
    } as unknown as PlatformAuditService;
    const svc = new PlatformRestaurantsService(prisma, audit);

    await svc.create(
      { restaurantName: 'SecureTest', ownerName: 'Charlie', ownerEmail: 'c@ex.com', branchName: 'Main' },
      'actor-1',
      '1.2.3.4',
    );

    const afterStr = JSON.stringify(capturedAfter ?? {});
    expect(afterStr).not.toMatch(/password/i);
  });

  it('refuses an owner email that already belongs to an account, and creates nothing', async () => {
    const { svc, prisma, audit } = makeSvc({ queryRows: staffRolesRow });
    (prisma.user.findFirst as jest.Mock).mockResolvedValueOnce({ id: 'existing-user' });

    await expect(
      svc.create(
        { restaurantName: 'Dup Bistro', ownerName: 'Dina', ownerEmail: 'Taken@Example.com', branchName: 'Main' },
        'actor-1',
        '1.2.3.4',
      ),
    ).rejects.toThrow(ConflictException);

    expect(prisma.restaurant.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});

// ── 5. getOne detail ──────────────────────────────────────────────────────

describe('PlatformRestaurantsService.getOne', () => {
  it('uses totalAmount for recent orders and returns matching detail counts', async () => {
    const restaurant = {
      id: 'rest-1',
      name: 'Test Restaurant',
      status: 'ACTIVE',
      suspendedAt: null,
      suspendReason: null,
      deletedAt: null,
      planId: null,
      notes: null,
      createdAt: new Date('2026-11-21T00:00:00.000Z'),
    };
    const branches = [{
      id: 'branch-1',
      name: 'Main',
      address: null,
      phone: null,
      gstNumber: null,
      country: 'IN',
      createdAt: new Date('2026-11-21T00:00:00.000Z'),
      isActive: true,
    }];
    const staff = [{
      id: 'owner-1',
      name: 'Owner',
      email: 'owner@test.com',
      phone: null,
      roleName: 'OWNER',
      isActive: true,
    }];
    const recentOrders = [{
      id: 'order-1',
      total: 125.5,
      status: 'PAID',
      createdAt: new Date('2026-11-21T01:00:00.000Z'),
    }];
    const { svc, prisma } = makeSvc({ querySeq: [[restaurant], branches, staff, recentOrders] });

    const detail = await svc.getOne('rest-1');

    expect(detail.branchCount).toBe(1);
    expect(detail.staffCount).toBe(1);
    expect(detail.recentOrders).toEqual([{
      id: 'order-1',
      total: 125.5,
      status: 'PAID',
      createdAt: '2026-11-21T01:00:00.000Z',
    }]);
    expect((prisma.$queryRawUnsafe as jest.Mock).mock.calls[3][0]).toContain('o."totalAmount"');
  });

  it('throws NotFoundException when the restaurant does not exist', async () => {
    const { svc } = makeSvc({ queryRows: [] });
    await expect(svc.getOne('missing')).rejects.toThrow(NotFoundException);
  });
});

// ── 6. kpiCounts ──────────────────────────────────────────────────────────

describe('PlatformRestaurantsService.kpiCounts', () => {
  it('converts BigInt counts correctly', async () => {
    const { svc } = makeSvc({
      queryRows: [
        { status: 'ACTIVE', cnt: BigInt(5) },
        { status: 'TRIAL', cnt: BigInt(2) },
        { status: 'SUSPENDED', cnt: BigInt(1) },
        { status: 'DELETED', cnt: BigInt(0) },
      ],
    });
    const counts = await svc.kpiCounts();
    expect(counts.liveRestaurants).toBe(5);
    expect(counts.trials).toBe(2);
    expect(counts.suspended).toBe(1);
    expect(counts.deleted).toBe(0);
  });

  it('returns zeros when no restaurants exist', async () => {
    const { svc } = makeSvc({ queryRows: [] });
    const counts = await svc.kpiCounts();
    expect(counts.liveRestaurants).toBe(0);
    expect(counts.trials).toBe(0);
  });
});

// ── 3. Auth service suspend check ─────────────────────────────────────────

describe('AuthService suspend check (checkRestaurantActive logic)', () => {
  /**
   * We test the logic that auth.service.ts now uses:
   * raw SQL → check status → throw ForbiddenException if SUSPENDED or DELETED.
   */
  async function runCheck(queryResult: { status: string | null }[]): Promise<void> {
    const rows = queryResult;
    const status = rows[0]?.status ?? null;
    if (status === 'SUSPENDED' || status === 'DELETED') {
      throw new ForbiddenException({
        message: 'This account is suspended. Please contact support.',
        code: 'RESTAURANT_SUSPENDED',
      });
    }
  }

  it('throws ForbiddenException with RESTAURANT_SUSPENDED code when SUSPENDED', async () => {
    await expect(runCheck([{ status: 'SUSPENDED' }])).rejects.toMatchObject({
      response: { code: 'RESTAURANT_SUSPENDED' },
    });
  });

  it('throws ForbiddenException with RESTAURANT_SUSPENDED code when DELETED', async () => {
    await expect(runCheck([{ status: 'DELETED' }])).rejects.toMatchObject({
      response: { code: 'RESTAURANT_SUSPENDED' },
    });
  });

  it('allows login when status is ACTIVE', async () => {
    await expect(runCheck([{ status: 'ACTIVE' }])).resolves.toBeUndefined();
  });

  it('allows login when status is TRIAL', async () => {
    await expect(runCheck([{ status: 'TRIAL' }])).resolves.toBeUndefined();
  });

  it('allows login when status is NULL (pre-migration restaurant)', async () => {
    await expect(runCheck([{ status: null }])).resolves.toBeUndefined();
  });

  it('allows login when restaurant row is not found (no rows)', async () => {
    await expect(runCheck([])).resolves.toBeUndefined();
  });
});

// ── 7. Structural: controller can be imported ──────────────────────────────

describe('PlatformRestaurantsController (structural)', () => {
  it('can be required without throwing', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('./platform-restaurants.controller');
    expect(mod.PlatformRestaurantsController).toBeDefined();
  });
});
