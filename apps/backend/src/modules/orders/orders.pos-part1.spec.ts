import { BadRequestException, ForbiddenException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import type { SessionUser } from '@maxora/types';
import { OrdersService } from './orders.service';

const actor = {
  id: 'cashier-1',
  restaurantId: 'rest-1',
  roleName: 'CASHIER',
  permissions: ['orders.create', 'orders.edit', 'bills.print', 'discounts.apply'],
} as unknown as SessionUser;

function makeOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    branchId: 'branch-1',
    orderNumber: '0012',
    type: 'TAKEAWAY',
    status: 'OPEN',
    acceptance: 'NOT_REQUIRED',
    tableId: null,
    customerId: null,
    subtotal: 500,
    discountAmount: 0,
    taxAmount: 23.81,
    tipAmount: 0,
    deliveryFee: 0,
    loyaltyPointsRedeemed: 0,
    loyaltyDiscountAmount: 0,
    requestedRedeemPoints: 0,
    totalAmount: 500,
    discountType: null,
    discountValue: null,
    couponCode: null,
    promotionName: null,
    isComplimentary: false,
    sentToKitchenAt: null,
    items: [
      {
        id: 'oi-1',
        menuItemId: 'm-1',
        nameSnapshot: 'Paneer Tikka',
        quantity: 2,
        lineTotal: 500,
        taxRateSnapshot: 5,
        kotItems: [],
      },
    ],
    payments: [],
    customer: null,
    table: null,
    ...overrides,
  };
}

function setup() {
  const lock = new Map<string, { failedCount: number; lockedUntil: Date | null }>();
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const inventory = {
    deductForOrder: jest.fn().mockResolvedValue({ skipped: [] }),
  };
  const realtime = { emitToBranch: jest.fn() };
  const notifications = { notifyByPermission: jest.fn().mockResolvedValue(undefined) };
  const marketing = {
    resolveCheckoutDiscount: jest.fn().mockResolvedValue({ amount: 0 }),
  };
  const webhooks = { emitForBranch: jest.fn().mockResolvedValue(undefined) };
  const verifactu = { recordPaidOrder: jest.fn().mockResolvedValue(undefined) };
  const referrals = {
    recordOrderPoints: jest.fn().mockResolvedValue(undefined),
    onOrderPaid: jest.fn().mockResolvedValue(undefined),
  };

  let currentOrder = makeOrder();
  let updatedOrderPayload: Record<string, unknown> | null = null;
  const createdKots: { id: string; items: { orderItemId: string }[] }[] = [];

  const prisma = {
    order: {
      findFirst: jest.fn(async () => currentOrder),
      findFirstOrThrow: jest.fn(async () => ({
        ...currentOrder,
        ...(updatedOrderPayload ?? {}),
        payments: currentOrder.payments,
        table: null,
      })),
      findUniqueOrThrow: jest.fn(async () => ({
        ...currentOrder,
        ...(updatedOrderPayload ?? {}),
        payments: currentOrder.payments,
        table: null,
      })),
      findMany: jest.fn(async () => [currentOrder]),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        updatedOrderPayload = data;
        const createdPayments =
          (data.payments as { create?: unknown[] } | undefined)?.create ??
          currentOrder.payments;
        currentOrder = {
          ...currentOrder,
          ...data,
          payments: createdPayments as never[],
        } as ReturnType<typeof makeOrder>;
        return currentOrder;
      }),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'order-new',
        orderNumber: data.orderNumber,
        items: [{ id: 'oi-new', menuItemId: 'm-1' }],
      })),
      count: jest.fn(async () => 0),
    },
    branch: {
      findUnique: jest.fn(async () => ({ taxMode: 'INCLUSIVE', autoConfirmOrders: true })),
      findUniqueOrThrow: jest.fn(async () => ({
        id: 'branch-1',
        taxMode: 'INCLUSIVE',
        restaurant: {
          loyaltyEarnPerCurrency: 100,
          loyaltyPointValue: 1,
          maxManualDiscountPercent: 100,
          requireDiscountReason: false,
        },
      })),
    },
    menuItem: {
      findMany: jest.fn(async () => [
        { id: 'm-1', name: 'Paneer Tikka', price: 250, halfPrice: null, taxRatePercent: 5, stationId: null },
      ]),
    },
    modifier: { findMany: jest.fn(async () => []) },
    modifierGroup: { findMany: jest.fn(async () => []) },
    table: { update: jest.fn(), updateMany: jest.fn() },
    kot: {
      findMany: jest.fn(async () => createdKots),
      count: jest.fn(async () => createdKots.length),
      create: jest.fn(async ({ data }: { data: { items: { create: { orderItemId: string }[] } } }) => {
        const kot = { id: `kot-${createdKots.length + 1}`, items: data.items.create };
        createdKots.push(kot);
        return kot;
      }),
    },
    user: { findFirst: jest.fn(), findMany: jest.fn() },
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
    $queryRaw: jest.fn(async () => [{ max: 0 }]),
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  };

  const service = new OrdersService(
    prisma as never,
    realtime as never,
    {} as never,
    inventory as never,
    audit as never,
    notifications as never,
    marketing as never,
    webhooks as never,
    verifactu as never,
    referrals as never,
  );

  return {
    service,
    prisma,
    audit,
    createdKots,
    setOrder: (o: ReturnType<typeof makeOrder>) => {
      currentOrder = o;
    },
    getUpdated: () => updatedOrderPayload,
  };
}

describe('POS Part 1: Complimentary, Already Paid, Hold Orders, Deferred KOT', () => {
  it('rejects complimentary when PIN is wrong and records failed audit + lockout', async () => {
    const { service, prisma, audit, getUpdated } = setup();
    const pinHash = await bcrypt.hash('1234', 4);
    prisma.user.findFirst.mockResolvedValue({
      id: 'mgr-1',
      name: 'Ravi',
      isActive: true,
      pinHash,
      role: { name: 'RESTAURANT_MANAGER' },
      branches: [{ branchId: 'branch-1' }],
    });

    await expect(
      service.markComplimentary('branch-1', 'order-1', actor, {
        reason: 'Guest of owner',
        note: 'VIP table',
        approverId: 'mgr-1',
        pin: '9999',
      }),
    ).rejects.toThrow(ForbiddenException);

    expect(getUpdated()).toBeNull();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'order.complimentary_pin_failed' }),
    );
  });

  it('rejects complimentary when approver is staff (not OWNER or RESTAURANT_MANAGER)', async () => {
    const { service, prisma, getUpdated } = setup();
    const pinHash = await bcrypt.hash('1234', 4);
    prisma.user.findFirst.mockResolvedValue({
      id: 'staff-2',
      name: 'Amit',
      isActive: true,
      pinHash,
      role: { name: 'CASHIER' },
      branches: [{ branchId: 'branch-1' }],
    });

    await expect(
      service.markComplimentary('branch-1', 'order-1', actor, {
        reason: 'Staff meal',
        note: 'Shift lunch',
        approverId: 'staff-2',
        pin: '1234',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(getUpdated()).toBeNull();
  });

  it('rejects complimentary when approver belongs to a different branch', async () => {
    const { service, prisma } = setup();
    const pinHash = await bcrypt.hash('1234', 4);
    prisma.user.findFirst.mockResolvedValue({
      id: 'mgr-other',
      name: 'Other Mgr',
      isActive: true,
      pinHash,
      role: { name: 'RESTAURANT_MANAGER' },
      branches: [{ branchId: 'branch-2' }],
    });

    await expect(
      service.markComplimentary('branch-1', 'order-1', actor, {
        reason: 'Complaint',
        note: 'Delayed dish',
        approverId: 'mgr-other',
        pin: '1234',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('approves complimentary with valid OWNER PIN, zeroes total, creates no payment rows, and audits', async () => {
    const { service, prisma, audit, getUpdated } = setup();
    const pinHash = await bcrypt.hash('5678', 4);
    prisma.user.findFirst.mockResolvedValue({
      id: 'owner-1',
      name: 'Owner Ji',
      isActive: true,
      pinHash,
      role: { name: 'OWNER' },
      branches: [{ branchId: 'branch-1' }],
    });

    await service.markComplimentary('branch-1', 'order-1', actor, {
      reason: 'Guest of owner',
      note: 'Family dinner',
      approverId: 'owner-1',
      pin: '5678',
    });

    const saved = getUpdated();
    expect(saved).toMatchObject({
      status: 'PAID',
      isComplimentary: true,
      complimentaryReason: 'Guest of owner',
      complimentaryNote: 'Family dinner',
      complimentaryApprovedById: 'owner-1',
      complimentaryValue: 500,
      totalAmount: 0,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'order.complimentary',
        metadata: expect.objectContaining({
          reason: 'Guest of owner',
          note: 'Family dinner',
          approverId: 'owner-1',
          value: 500,
        }),
      }),
    );
  });

  it('locks complimentary after 5 wrong PINs even if right PIN is then used', async () => {
    const { service, prisma } = setup();
    const pinHash = await bcrypt.hash('1234', 4);
    prisma.user.findFirst.mockResolvedValue({
      id: 'mgr-lock',
      name: 'Manager',
      isActive: true,
      pinHash,
      role: { name: 'RESTAURANT_MANAGER' },
      branches: [{ branchId: 'branch-1' }],
    });

    for (let i = 0; i < 5; i++) {
      await expect(
        service.markComplimentary('branch-1', 'order-1', actor, {
          reason: 'Other',
          note: 'Test',
          approverId: 'mgr-lock',
          pin: '0000',
        }),
      ).rejects.toThrow(ForbiddenException);
    }
    await expect(
      service.markComplimentary('branch-1', 'order-1', actor, {
        reason: 'Other',
        note: 'Test',
        approverId: 'mgr-lock',
        pin: '1234',
      }),
    ).rejects.toThrow(/Too many wrong PINs/);
  });

  it('paid-already-received closes the bill without change and writes order.already_paid_marked audit', async () => {
    const { service, audit, getUpdated } = setup();
    await service.checkout('branch-1', 'order-1', 'cashier-1', {
      payments: [{ method: 'CASH', amount: 500, reference: 'Already received' }],
      alreadyPaid: true,
    });

    const saved = getUpdated();
    expect(saved).toMatchObject({ status: 'PAID' });
    const paymentsCreate = (saved?.payments as { create: { tendered: unknown; changeGiven: unknown; reference: string }[] }).create;
    expect(paymentsCreate[0].tendered).toBeNull();
    expect(paymentsCreate[0].changeGiven).toBeNull();
    expect(paymentsCreate[0].reference).toBe('Already received');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'order.already_paid_marked' }),
    );
  });

  it('listOpen queries OPEN/BILLED non-rejected/non-pending orders including payments and active kots', async () => {
    const { service, prisma } = setup();
    await service.listOpen('branch-1');
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          branchId: 'branch-1',
          status: { in: ['OPEN', 'BILLED'] },
          acceptance: { notIn: ['PENDING', 'REJECTED'] },
        }),
        include: expect.objectContaining({
          payments: expect.any(Object),
          kots: expect.any(Object),
        }),
      }),
    );
  });

  it('sendToKitchen generates KOTs only for items without an active KOT', async () => {
    const { service, createdKots, setOrder } = setup();
    setOrder(
      makeOrder({
        items: [
          {
            id: 'oi-already',
            menuItemId: 'm-1',
            nameSnapshot: 'Paneer Tikka',
            quantity: 1,
            lineTotal: 250,
            taxRateSnapshot: 5,
            kotItems: [{ kot: { status: 'NEW' } }],
          },
          {
            id: 'oi-new',
            menuItemId: 'm-2',
            nameSnapshot: 'Naan',
            quantity: 2,
            lineTotal: 100,
            taxRateSnapshot: 5,
            kotItems: [],
          },
        ],
      }),
    );

    const res = await service.sendToKitchen('branch-1', 'order-1', 'cashier-1');
    expect(res.sentItemsCount).toBe(1);
    expect(createdKots).toHaveLength(1);
    expect(createdKots[0].items).toEqual([{ orderItemId: 'oi-new' }]);
  });

  it('refuses complimentary if payments were already recorded', async () => {
    const { service, setOrder } = setup();
    setOrder(makeOrder({ payments: [{ id: 'p-1', amount: 100, method: 'CASH' }] }));
    await expect(
      service.markComplimentary('branch-1', 'order-1', actor, {
        reason: 'Complaint',
        note: 'Partial already paid',
        approverId: 'owner-1',
        pin: '1234',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
