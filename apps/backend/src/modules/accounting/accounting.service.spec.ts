/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call */
import { AccountingService } from './accounting.service';

// Guards the bug where report windows were cut at UTC midnight instead of
// the restaurant's local midnight.
describe('AccountingService day windows', () => {
  function setup(cashCreditReceipts = 0) {
    const prisma = {
      payment: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } }),
      },
      creditEntry: {
        aggregate: jest
          .fn()
          .mockResolvedValue({ _sum: { amount: cashCreditReceipts } }),
      },
      refund: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } }),
      },
      expense: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } }),
      },
    };
    const time = { tzForBranch: jest.fn().mockResolvedValue('Asia/Kolkata') };
    return {
      svc: new AccountingService(prisma as never, time as never),
      prisma,
    };
  }

  it('cuts the cash-close window at local (IST) midnight and includes cash credit receipts', async () => {
    const { svc, prisma } = setup(150);
    const res = await svc.closingPreview('b1', '2026-10-04', 500);
    const range = prisma.payment.aggregate.mock.calls[0][0].where.createdAt;
    expect(range.gte.toISOString()).toBe('2026-10-03T18:30:00.000Z');
    expect(range.lt.toISOString()).toBe('2026-10-04T18:30:00.000Z');
    expect(
      prisma.creditEntry.aggregate.mock.calls[0][0].where,
    ).toMatchObject({
      branchId: 'b1',
      type: 'RECEIPT',
      method: 'CASH',
      createdAt: range,
    });
    expect(prisma.refund.aggregate.mock.calls[0][0].where.createdAt).toEqual(
      range,
    );
    expect(res.expectedCash).toBe(650);
  });
});
