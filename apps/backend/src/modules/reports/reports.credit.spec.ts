import { ReportsService } from './reports.service';

describe('ReportsService credit & split payment reporting', () => {
  function setup() {
    const prisma = {
      payment: {
        groupBy: jest.fn().mockResolvedValue([
          { method: 'CASH', _count: { _all: 1 }, _sum: { amount: 200 } },
          { method: 'UPI', _count: { _all: 1 }, _sum: { amount: 300 } },
          { method: 'CARD', _count: { _all: 1 }, _sum: { amount: 400 } },
          { method: 'CREDIT', _count: { _all: 1 }, _sum: { amount: 100 } },
        ]),
      },
      creditEntry: {
        aggregate: jest
          .fn()
          .mockResolvedValueOnce({ _count: { _all: 1 }, _sum: { amount: 100 } })
          .mockResolvedValueOnce({ _count: { _all: 1 }, _sum: { amount: 50 } }),
      },
      order: {
        aggregate: jest.fn().mockResolvedValue({
          _count: { _all: 1 },
          _sum: { complimentaryValue: 280 },
        }),
        findMany: jest.fn().mockResolvedValue([
          {
            orderNumber: '20261218-0010',
            type: 'DINE_IN',
            totalAmount: 1000,
            billedAt: new Date('2026-12-18T12:00:00.000Z'),
            isComplimentary: false,
            customer: { name: 'Ravi' },
            payments: [
              { method: 'CASH', amount: 200 },
              { method: 'UPI', amount: 300 },
              { method: 'CARD', amount: 400 },
              { method: 'CREDIT', amount: 100 },
            ],
          },
        ]),
      },
      customer: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'cust-1',
            name: 'Ravi',
            phone: '9876543210',
            creditBalance: 100,
            creditEntries: [
              {
                type: 'CHARGE',
                amount: 100,
                createdAt: new Date('2026-12-18T12:00:00.000Z'),
              },
            ],
          },
        ]),
      },
    };
    const time = { tzForBranch: jest.fn().mockResolvedValue('Asia/Kolkata') };
    const accounting = { gstReport: jest.fn() };
    return {
      service: new ReportsService(prisma as never, time as never, accounting as never),
      prisma,
    };
  }

  it('payment-methods includes split methods, Credit given/received, and Complimentary given', async () => {
    const { service } = setup();
    const res = await service.run('payment-methods', 'branch-1', '2026-12-01', '2026-12-31');
    expect(res.rows).toEqual([
      ['CASH', 1, 200],
      ['UPI', 1, 300],
      ['CARD', 1, 400],
      ['CREDIT', 1, 100],
      ['Credit given', 1, 100],
      ['Credit received', 1, 50],
      ['Complimentary given: 1 bill, Rs 280.00 (not revenue)', 1, 280],
    ]);
  });

  it('transactions report formats multi-tender payments as split text', async () => {
    const { service } = setup();
    const res = await service.run('transactions', 'branch-1', '2026-12-01', '2026-12-31');
    expect(res.columns).toContain('Payment method');
    expect(res.rows[0]?.[5]).toBe('Cash 200 · UPI 300 · Card 400 · Credit 100');
  });

  it('credit-ledger summarizes customer credit, receipts, balance, and totals', async () => {
    const { service } = setup();
    const res = await service.run('credit-ledger', 'branch-1', '2026-12-01', '2026-12-31');
    expect(res.columns).toEqual([
      'Customer',
      'Phone',
      'Credit given',
      'Received',
      'Balance due now',
      'Last activity',
      'Days since oldest unpaid credit',
    ]);
    expect(res.rows[0]?.slice(0, 5)).toEqual(['Ravi', '9876543210', 100, 0, 100]);
    expect(res.rows[1]).toEqual(['Total', '1 customer(s)', 100, 0, 100, '', '']);
    expect(res.rowLinks).toEqual(['cust-1', null]);
  });
});
