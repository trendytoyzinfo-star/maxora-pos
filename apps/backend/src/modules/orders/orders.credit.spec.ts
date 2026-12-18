import { BadRequestException, ForbiddenException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { CustomersService } from '../customers/customers.service';
import { OrdersService } from './orders.service';

function checkoutHarness(
  args: {
    customerId?: string | null;
    creditBalance?: number;
    creditLimit?: number | null;
    approvers?: Array<{
      id: string;
      pinHash: string;
      role: { name: string };
      branches: Array<{ branchId: string }>;
    }>;
  } = {},
) {
  const customer = {
    id: 'customer-1',
    branchId: 'branch-1',
    name: 'Test customer',
    phone: '5550100',
    creditBalance: args.creditBalance ?? 0,
    creditLimit: args.creditLimit ?? null,
    loyaltyPoints: 0,
  };
  const lockouts = new Map<
    string,
    { failedCount: number; lockedUntil: Date | null }
  >();
  const state = {
    order: {
      id: 'order-1',
      branchId: 'branch-1',
      orderNumber: '20261218-0023',
      type: 'DINE_IN',
      status: 'OPEN',
      acceptance: 'ACCEPTED',
      customerId:
        args.customerId === undefined ? 'customer-1' : args.customerId,
      customer: args.customerId === null ? null : customer,
      tableId: null,
      items: [{ lineTotal: 1000, quantity: 1, taxRateSnapshot: 0 }],
      payments: [] as Array<Record<string, unknown>>,
      subtotal: 1000,
      discountAmount: 0,
      discountType: null,
      discountValue: null,
      discountReason: null,
      taxAmount: 0,
      couponCode: null,
      promotionName: null,
      loyaltyPointsRedeemed: 0,
      loyaltyDiscountAmount: 0,
      tipAmount: 0,
      deliveryFee: 0,
      totalAmount: 1000,
      requestedRedeemPoints: 0,
    },
    payments: [] as Array<Record<string, unknown>>,
    creditEntries: [] as Array<Record<string, unknown>>,
  };
  const tx = {
    $queryRaw: jest.fn(),
    customer: {
      findFirst: jest.fn(async () => customer),
      update: jest.fn(async ({ data }: { data: Record<string, any> }) => {
        if (data.creditBalance?.increment) {
          customer.creditBalance += data.creditBalance.increment;
        }
        if (data.loyaltyPoints?.increment) {
          customer.loyaltyPoints += data.loyaltyPoints.increment;
        }
        return customer;
      }),
    },
    payment: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const payment = { id: `payment-${state.payments.length + 1}`, ...data };
        state.payments.push(payment);
        state.order.payments = state.payments;
        return payment;
      }),
    },
    creditEntry: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.creditEntries.push(data);
        return data;
      }),
    },
    order: {
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.order, data);
        return state.order;
      }),
    },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const prisma = {
    authLockout: {
      findUnique: jest.fn(async ({ where }: { where: { key: string } }) =>
        lockouts.get(where.key) ?? null,
      ),
      upsert: jest.fn(
        async ({
          where,
        }: {
          where: { key: string };
          create: { key: string; failedCount: number };
          update: { failedCount: { increment: number } };
        }) => {
          const prev = lockouts.get(where.key) ?? {
            failedCount: 0,
            lockedUntil: null,
          };
          const next = { ...prev, failedCount: prev.failedCount + 1 };
          lockouts.set(where.key, next);
          return next;
        },
      ),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { key: string };
          data: { failedCount: number; lockedUntil: Date | null };
        }) => {
          lockouts.set(where.key, data);
          return data;
        },
      ),
      deleteMany: jest.fn(async ({ where }: { where: { key: string } }) => {
        lockouts.delete(where.key);
        return { count: 1 };
      }),
    },
    user: {
      findFirst: jest.fn(async ({ where }: { where: { id: string } }) => {
        return (args.approvers ?? []).find((u) => u.id === where.id) ?? null;
      }),
    },
    order: {
      findFirst: jest.fn(async () => ({
        ...state.order,
        payments: state.payments,
      })),
      findUniqueOrThrow: jest.fn(async () => ({
        ...state.order,
        payments: state.payments,
      })),
      findFirstOrThrow: jest.fn(async () => ({
        ...state.order,
        payments: state.payments,
      })),
    },
    branch: {
      findUniqueOrThrow: jest.fn(async () => ({
        restaurantId: 'rest-1',
        restaurant: {
          loyaltyEarnPerCurrency: 1000,
          loyaltyPointValue: 0.1,
          maxManualDiscountPercent: 100,
          requireDiscountReason: false,
        },
      })),
    },
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
  };
  const service = new OrdersService(
    prisma as never,
    { emitToBranch: jest.fn() } as never,
    {} as never,
    {
      deductForOrder: jest.fn(async () => ({ skipped: [] })),
    } as never,
    audit as never,
    {} as never,
    { resolveCheckoutDiscount: jest.fn(async () => ({ amount: 0 })) } as never,
    { emitForBranch: jest.fn() } as never,
    { recordPaidOrder: jest.fn() } as never,
    {
      recordOrderPoints: jest.fn(),
      onOrderPaid: jest.fn(),
    } as never,
  );
  return { service, state, customer, prisma, tx, audit };
}

describe('customer credit checkout', () => {
  it('rejects credit without a customer', async () => {
    const { service } = checkoutHarness({ customerId: null });
    await expect(
      service.checkout('branch-1', 'order-1', 'user-1', {
        payments: [{ method: 'CREDIT', amount: 100 }],
        allowPartial: true,
      }),
    ).rejects.toThrow('Choose a customer (name and phone) to give credit.');
  });

  it('rejects a charge that crosses the customer credit limit when no override PIN is supplied', async () => {
    const { service, tx } = checkoutHarness({
      creditBalance: 200,
      creditLimit: 250,
    });
    await expect(
      service.checkout(
        'branch-1',
        'order-1',
        'user-1',
        {
          payments: [{ method: 'CREDIT', amount: 100 }],
          allowPartial: true,
        },
        false,
        true,
      ),
    ).rejects.toThrow(
      'Credit limit of Rs 250.00 would be crossed (they already owe Rs 200.00)',
    );
    expect(tx.payment.create).not.toHaveBeenCalled();
  });

  it('blocks a credit limit override when the manager PIN is wrong or user lacks permission', async () => {
    const pinHash = await bcrypt.hash('1234', 4);
    const approver = {
      id: 'owner-1',
      pinHash,
      role: { name: 'OWNER' },
      branches: [{ branchId: 'branch-1' }],
    };

    const noPerm = checkoutHarness({
      creditBalance: 200,
      creditLimit: 250,
      approvers: [approver],
    });
    await expect(
      noPerm.service.checkout(
        'branch-1',
        'order-1',
        'cashier-1',
        {
          payments: [{ method: 'CREDIT', amount: 100 }],
          allowPartial: true,
          creditOverrideApproverId: 'owner-1',
          creditOverridePin: '1234',
        },
        false,
        false,
      ),
    ).rejects.toThrow(
      'Credit limit of Rs 250.00 would be crossed (they already owe Rs 200.00)',
    );

    const wrongPin = checkoutHarness({
      creditBalance: 200,
      creditLimit: 250,
      approvers: [approver],
    });
    await expect(
      wrongPin.service.checkout(
        'branch-1',
        'order-1',
        'manager-1',
        {
          payments: [{ method: 'CREDIT', amount: 100 }],
          allowPartial: true,
          creditOverrideApproverId: 'owner-1',
          creditOverridePin: '9999',
        },
        true,
        true,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(wrongPin.tx.payment.create).not.toHaveBeenCalled();
    expect(wrongPin.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'order.credit_limit_override_pin_failed',
      }),
    );
  });

  it('allows a credit limit override when manager permission and valid manager PIN are provided', async () => {
    const pinHash = await bcrypt.hash('1234', 4);
    const { service, customer, audit } = checkoutHarness({
      creditBalance: 200,
      creditLimit: 250,
      approvers: [
        {
          id: 'owner-1',
          pinHash,
          role: { name: 'OWNER' },
          branches: [{ branchId: 'branch-1' }],
        },
      ],
    });
    await service.checkout(
      'branch-1',
      'order-1',
      'manager-1',
      {
        payments: [
          { method: 'CASH', amount: 900 },
          { method: 'CREDIT', amount: 100 },
        ],
        creditOverrideApproverId: 'owner-1',
        creditOverridePin: '1234',
      },
      true,
      true,
    );
    expect(customer.creditBalance).toBe(300);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'customer.credit_charged',
        metadata: expect.objectContaining({
          limitOverridden: true,
          approverId: 'owner-1',
        }),
      }),
    );
  });

  it('settles mixed tender, records one charge and replays request ids once', async () => {
    const { service, state, customer, tx } = checkoutHarness({
      creditLimit: 500,
    });
    const dto = {
      requestId: 'checkout-123',
      payments: [
        { method: 'CASH' as const, amount: 200 },
        { method: 'UPI' as const, amount: 300 },
        { method: 'CARD' as const, amount: 400 },
        { method: 'CREDIT' as const, amount: 100 },
      ],
    };

    const first = await service.checkout(
      'branch-1',
      'order-1',
      'user-1',
      dto,
    );
    const replay = await service.checkout('branch-1', 'order-1', 'user-1', dto);

    expect(first.status).toBe('PAID');
    expect(replay.status).toBe('PAID');
    expect(state.payments).toHaveLength(4);
    expect(state.payments.map((payment) => payment.amount)).toEqual([
      200, 300, 400, 100,
    ]);
    expect(state.creditEntries).toHaveLength(1);
    expect(state.creditEntries[0]).toMatchObject({
      type: 'CHARGE',
      amount: 100,
      balanceAfter: 100,
      orderId: 'order-1',
      paymentId: 'payment-4',
    });
    expect(customer.creditBalance).toBe(100);
    expect(tx.payment.create).toHaveBeenCalledTimes(4);
  });
});

describe('customer credit receipts', () => {
  function receiptHarness(balance: number) {
    const customer = { id: 'customer-1', branchId: 'branch-1', creditBalance: balance };
    const tx = {
      $queryRaw: jest.fn(),
      customer: {
        findFirst: jest.fn(async () => customer),
        update: jest.fn(async ({ data }: { data: { creditBalance: { decrement: number } } }) => {
          customer.creditBalance -= data.creditBalance.decrement;
          return customer;
        }),
      },
      creditEntry: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => data),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const audit = { record: jest.fn() };
    return {
      service: new CustomersService(prisma as never, audit as never),
      customer,
      tx,
    };
  }

  it('reduces credit balance for a receipt', async () => {
    const { service, customer, tx } = receiptHarness(150);
    await service.receiveCredit('branch-1', 'customer-1', 'user-1', {
      amount: 50,
      method: 'CASH',
      receivedAt: '2026-12-18T00:00:00.000Z',
    });
    expect(customer.creditBalance).toBe(100);
    expect(tx.creditEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'RECEIPT',
          amount: 50,
          balanceAfter: 100,
          method: 'CASH',
        }),
      }),
    );
  });

  it('rejects receipts above the outstanding balance', async () => {
    const { service } = receiptHarness(25);
    await expect(
      service.receiveCredit('branch-1', 'customer-1', 'user-1', {
        amount: 30,
        method: 'CASH',
        receivedAt: '2026-12-18T00:00:00.000Z',
      }),
    ).rejects.toThrow(
      new BadRequestException('Customer owes only Rs 25.00'),
    );
  });
});

describe('customer credit refunds', () => {
  it('reduces outstanding credit and records an adjustment', async () => {
    const customer = {
      id: 'customer-1',
      branchId: 'branch-1',
      creditBalance: 100,
    };
    const adjustmentRows: Array<Record<string, unknown>> = [];
    const tx = {
      $queryRaw: jest.fn(),
      order: { update: jest.fn() },
      refund: {
        findMany: jest.fn(async () => []),
        create: jest.fn(async () => ({ id: 'refund-1' })),
      },
      payment: {
        findMany: jest.fn(async () => [{ id: 'payment-credit', amount: 100 }]),
      },
      customer: {
        findFirst: jest.fn(async () => customer),
        update: jest.fn(async ({ data }: { data: { creditBalance: { decrement: number } } }) => {
          customer.creditBalance -= data.creditBalance.decrement;
          return customer;
        }),
      },
      creditEntry: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          adjustmentRows.push(data);
          return data;
        }),
      },
    };
    const order = {
      id: 'order-1',
      branchId: 'branch-1',
      orderNumber: '20261218-0023',
      status: 'PAID',
      totalAmount: 100,
      customerId: 'customer-1',
    };
    const prisma = {
      order: { findFirst: jest.fn(async () => order) },
      $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = new OrdersService(
      prisma as never,
      { emitToBranch: jest.fn() } as never,
      {} as never,
      {} as never,
      { record: jest.fn() } as never,
      {} as never,
      {} as never,
      {} as never,
      { recordRefund: jest.fn() } as never,
      {} as never,
    );

    await service.refund('branch-1', 'order-1', 'user-1', {
      amount: 100,
      method: 'CREDIT',
    });

    expect(customer.creditBalance).toBe(0);
    expect(adjustmentRows).toHaveLength(1);
    expect(adjustmentRows[0]).toMatchObject({
      type: 'ADJUSTMENT',
      amount: 100,
      balanceAfter: 0,
      orderId: 'order-1',
      paymentId: 'payment-credit',
    });
  });
});
