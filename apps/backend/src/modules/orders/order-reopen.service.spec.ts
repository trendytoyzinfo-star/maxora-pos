import { BadRequestException, ForbiddenException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import type { SessionUser } from '@maxora/types';
import { OrderReopenService } from './order-reopen.service';

// The approval rules of reopening a paid bill: who may approve, what a wrong PIN costs, and that nothing touches the
// bill before the approval is accepted. The database is faked; the money/stock reversal itself is covered by the live test.

const actor = {
  id: 'u1',
  restaurantId: 'r1',
  roleName: 'CASHIER',
  permissions: ['orders.edit'],
} as unknown as SessionUser;

const paidOrder = (patch: Record<string, unknown> = {}) => ({
  id: 'o1',
  status: 'PAID',
  billedAt: new Date(Date.now() - 1000),
  items: [],
  payments: [],
  refunds: [],
  branch: { restaurant: { timezone: 'Asia/Kolkata', salesDayStartMinutes: 180 } },
  ...patch,
});

async function manager(over: Record<string, unknown> = {}) {
  return {
    id: 'm1',
    name: 'Ravi',
    isActive: true,
    pinHash: await bcrypt.hash('1234', 4),
    role: { name: 'RESTAURANT_MANAGER', permissions: [{ permission: { key: 'orders.reopen' } }] },
    permissionOverrides: [],
    ...over,
  };
}

function setup(order = paidOrder()) {
  const lock = new Map<string, { failedCount: number; lockedUntil: Date | null }>();
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const prisma = {
    order: { findFirst: jest.fn().mockResolvedValue(order) },
    gatewayPayment: { count: jest.fn().mockResolvedValue(0) },
    verifactuRecord: { count: jest.fn().mockResolvedValue(0) },
    referral: { count: jest.fn().mockResolvedValue(0) },
    cashClosing: { count: jest.fn().mockResolvedValue(0) },
    phoneTillClosing: { count: jest.fn().mockResolvedValue(0) },
    user: { findFirst: jest.fn() },
    authLockout: {
      findUnique: jest.fn(async ({ where }: { where: { key: string } }) => {
        const row = lock.get(where.key);
        return row ? { key: where.key, ...row } : null;
      }),
      deleteMany: jest.fn(async ({ where }: { where: { key: string } }) => {
        lock.delete(where.key);
        return { count: 1 };
      }),
      upsert: jest.fn(async ({ where }: { where: { key: string } }) => {
        const row = lock.get(where.key) ?? { failedCount: 0, lockedUntil: null };
        row.failedCount += 1;
        lock.set(where.key, row);
        return { key: where.key, ...row };
      }),
      update: jest.fn(async ({ where, data }: { where: { key: string }; data: { failedCount: number; lockedUntil: Date } }) => {
        lock.set(where.key, { failedCount: data.failedCount, lockedUntil: data.lockedUntil });
        return {};
      }),
    },
    $transaction: jest.fn().mockRejectedValue(new Error('transaction reached')),
  };
  const service = new OrderReopenService(prisma as never, audit as never, {} as never, {} as never, {} as never);
  return { service, prisma, audit };
}

const dto = (extra: Record<string, unknown> = {}) => ({ reason: 'Wrong item billed', ...extra });

describe('OrderReopenService approval', () => {
  it('refuses a bill that cannot be reopened before any PIN is looked at', async () => {
    const { service, prisma } = setup(paidOrder({ status: 'OPEN' }));
    await expect(service.reopen('b1', 'o1', actor, dto({ approverId: 'm1', pin: '1234' }) as never)).rejects.toThrow(BadRequestException);
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('refuses a bill with a refund on it', async () => {
    const { service } = setup(paidOrder({ refunds: [{ id: 'x' }] }));
    await expect(service.reopen('b1', 'o1', actor, dto({ approverId: 'm1', pin: '1234' }) as never)).rejects.toThrow(/refund/i);
  });

  it('refuses a bill once a drawer was closed after it was paid, before any PIN is looked at', async () => {
    const { service, prisma } = setup();
    prisma.cashClosing.count.mockResolvedValue(1);
    await expect(service.reopen('b1', 'o1', actor, dto({ approverId: 'm1', pin: '1234' }) as never)).rejects.toThrow(/drawer was closed/);
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('also counts a till closed from a phone', async () => {
    const { service, prisma } = setup();
    prisma.phoneTillClosing.count.mockResolvedValue(1);
    await expect(service.reopen('b1', 'o1', actor, dto() as never)).rejects.toThrow(/drawer was closed/);
  });

  it('needs an approver and a PIN from someone without the permission', async () => {
    const { service } = setup();
    await expect(service.reopen('b1', 'o1', actor, dto() as never)).rejects.toThrow(/PIN/);
  });

  it('a correct PIN from a manager gets as far as the transaction', async () => {
    const { service, prisma } = setup();
    prisma.user.findFirst.mockResolvedValue(await manager());
    await expect(service.reopen('b1', 'o1', actor, dto({ approverId: 'm1', pin: '1234' }) as never)).rejects.toThrow('transaction reached');
  });

  it('a person with the permission needs no PIN', async () => {
    const { service, prisma } = setup();
    const owner = { ...actor, permissions: ['orders.edit', 'orders.reopen'] } as SessionUser;
    await expect(service.reopen('b1', 'o1', owner, dto() as never)).rejects.toThrow('transaction reached');
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('a wrong PIN is refused and audited', async () => {
    const { service, prisma, audit } = setup();
    prisma.user.findFirst.mockResolvedValue(await manager());
    await expect(service.reopen('b1', 'o1', actor, dto({ approverId: 'm1', pin: '9999' }) as never)).rejects.toThrow(ForbiddenException);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'order.reopen_pin_failed' }));
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('five wrong PINs lock the approver out, even for the right PIN', async () => {
    const { service, prisma } = setup();
    prisma.user.findFirst.mockResolvedValue(await manager());
    for (let i = 0; i < 5; i++) {
      await expect(service.reopen('b1', 'o1', actor, dto({ approverId: 'm1', pin: '0000' }) as never)).rejects.toThrow(ForbiddenException);
    }
    await expect(service.reopen('b1', 'o1', actor, dto({ approverId: 'm1', pin: '1234' }) as never)).rejects.toThrow(/Too many wrong PINs/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses an approver who lacks the permission, however right the PIN', async () => {
    const { service, prisma } = setup();
    prisma.user.findFirst.mockResolvedValue(await manager({ role: { name: 'CASHIER', permissions: [] } }));
    await expect(service.reopen('b1', 'o1', actor, dto({ approverId: 'm1', pin: '1234' }) as never)).rejects.toThrow(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses an approver with no PIN set, and a person approving their own request', async () => {
    const { service, prisma } = setup();
    prisma.user.findFirst.mockResolvedValue(await manager({ pinHash: null }));
    await expect(service.reopen('b1', 'o1', actor, dto({ approverId: 'm1', pin: '1234' }) as never)).rejects.toThrow(ForbiddenException);
    prisma.user.findFirst.mockResolvedValue(await manager({ id: 'u1' }));
    await expect(service.reopen('b1', 'o1', actor, dto({ approverId: 'u1', pin: '1234' }) as never)).rejects.toThrow(ForbiddenException);
  });
});
