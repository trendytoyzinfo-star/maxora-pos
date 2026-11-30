import { ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import { assertPlanAllows } from './plan-limits';
import { addDays, parsePlan, trialState } from './plan-rules';

const db = (...results: unknown[][]) => {
  const query = jest.fn();
  results.forEach((r) => query.mockResolvedValueOnce(r));
  return { $queryRawUnsafe: query } as unknown as PrismaService;
};

const plan = (extra: object = {}) => ({
  planName: 'Starter',
  maxStaff: 3,
  maxTables: null,
  trialEndsAt: null,
  ...extra,
});

describe('trialState', () => {
  const now = new Date('2026-12-01T00:00:00Z');

  it('moves from trial to grace to restricted', () => {
    expect(trialState(null, now)).toBe('NONE');
    expect(trialState(addDays(now, 1), now)).toBe('TRIAL');
    expect(trialState(addDays(now, -7), now)).toBe('GRACE');
    expect(trialState(addDays(now, -8), now)).toBe('RESTRICTED');
  });
});

describe('parsePlan', () => {
  it('treats empty limits as unlimited', () => {
    expect(parsePlan({ name: ' Pro ', monthlyPriceInr: 999 })).toMatchObject({
      name: 'Pro',
      maxStaff: null,
      trialDays: 0,
      active: true,
    });
  });

  it('rejects bad values', () => {
    expect(() => parsePlan({ name: 'Pro', monthlyPriceInr: -1 })).toThrow();
    expect(() =>
      parsePlan({ name: 'Pro', monthlyPriceInr: 1, maxStaff: 0 }),
    ).toThrow();
  });
});

describe('assertPlanAllows', () => {
  it('does not limit a restaurant without a plan', async () => {
    await expect(assertPlanAllows(db([]), 'r1', 'staff')).resolves.toBeUndefined();
  });

  it('allows up to the limit and blocks beyond it', async () => {
    await expect(
      assertPlanAllows(db([plan()], [{ count: 2n }]), 'r1', 'staff'),
    ).resolves.toBeUndefined();
    await expect(
      assertPlanAllows(db([plan()], [{ count: 3n }]), 'r1', 'staff'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('treats a null limit as unlimited', async () => {
    await expect(
      assertPlanAllows(db([plan()]), 'r1', 'tables', 500),
    ).resolves.toBeUndefined();
  });

  it('blocks additions after the grace period', async () => {
    const trialEndsAt = addDays(new Date(), -30);
    await expect(
      assertPlanAllows(db([plan({ trialEndsAt })]), 'r1', 'tables'),
    ).rejects.toThrow(/trial has ended/);
  });
});
