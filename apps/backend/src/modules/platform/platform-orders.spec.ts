import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import { PlatformOrdersService } from './platform-orders.service';
import { PlatformOrdersController, ORDERS_READ_ROLES } from './platform-orders.controller';
import { PLATFORM_ROLES_KEY } from './platform-roles.decorator';
import { PlatformPlansService } from './platform-plans.service';
import {
  clampInt,
  datesBetween,
  fillDays,
  fillRange,
  isIsoDate,
  istDate,
  lastDays,
  likeEscape,
  parseDays,
  resolveRange,
} from './orders-rules';

const db = (...results: unknown[][]) => {
  const query = jest.fn();
  results.forEach((r) => query.mockResolvedValueOnce(r));
  return { prisma: { $queryRawUnsafe: query } as unknown as PrismaService, query };
};

describe('orders rules', () => {
  it('clamps day counts and falls back on rubbish', () => {
    expect(parseDays(undefined)).toBe(30);
    expect(parseDays('abc')).toBe(30);
    expect(parseDays('0')).toBe(1);
    expect(parseDays('500')).toBe(90);
    expect(parseDays('7')).toBe(7);
    expect(clampInt('-5', 0, 0, 10)).toBe(0);
  });

  it('uses Indian dates: 19:00 UTC is already the next day in IST', () => {
    expect(istDate(new Date('2026-12-01T19:00:00Z'))).toBe('2026-12-02');
    expect(istDate(new Date('2026-12-01T18:29:00Z'))).toBe('2026-12-01');
  });

  it('lists the last days oldest first, ending today', () => {
    const now = new Date('2026-12-05T10:00:00Z');
    expect(lastDays(3, now)).toEqual(['2026-12-03', '2026-12-04', '2026-12-05']);
  });

  it('fills days without orders with zeros and rounds money', () => {
    const now = new Date('2026-12-05T10:00:00Z');
    const out = fillDays([{ day: '2026-12-04', orders: 2, gmv: 100.456 }], 3, now);
    expect(out).toEqual([
      { date: '2026-12-03', orders: 0, gmv: 0 },
      { date: '2026-12-04', orders: 2, gmv: 100.46 },
      { date: '2026-12-05', orders: 0, gmv: 0 },
    ]);
  });

  it('escapes LIKE wildcards in a search', () => {
    expect(likeEscape('50%_off\\')).toBe('50\\%\\_off\\\\');
  });
});

describe('date ranges', () => {
  const now = new Date('2026-12-05T10:00:00Z'); // 5 Dec 2026 in IST too

  it('without dates it is the last N days ending today', () => {
    expect(resolveRange({ days: 7 }, now)).toEqual({ from: '2026-11-29', to: '2026-12-05', days: 7, custom: false });
    expect(resolveRange({}, now).days).toBe(30);
    expect(resolveRange({ days: 9999 }, now).days).toBe(90);
  });

  it('accepts a custom range and includes both dates', () => {
    expect(resolveRange({ from: '2026-11-01', to: '2026-11-30' }, now)).toEqual({
      from: '2026-11-01', to: '2026-11-30', days: 30, custom: true,
    });
    expect(resolveRange({ from: '2026-12-05', to: '2026-12-05' }, now).days).toBe(1);
  });

  it('cuts an end date in the future back to today', () => {
    expect(resolveRange({ from: '2026-12-01', to: '2026-12-31' }, now)).toMatchObject({ to: '2026-12-05', days: 5 });
  });

  it('refuses bad ranges with a message that is safe to show', () => {
    expect(() => resolveRange({ from: '2026-12-01' }, now)).toThrow('both');
    expect(() => resolveRange({ to: '2026-12-01' }, now)).toThrow('both');
    expect(() => resolveRange({ from: '01-12-2026', to: '2026-12-02' }, now)).toThrow('2026-12-31');
    expect(() => resolveRange({ from: '2026-02-30', to: '2026-03-02' }, now)).toThrow('2026-12-31');
    expect(() => resolveRange({ from: '2026-12-05', to: '2026-12-01' }, now)).toThrow('start date');
    expect(() => resolveRange({ from: '2025-12-04', to: '2026-12-05' }, now)).toThrow('366');
    expect(resolveRange({ from: '2025-12-05', to: '2026-12-05' }, now).days).toBe(366);
  });

  it('knows real dates only', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate("2026-12-01'; DROP TABLE orders;--")).toBe(false);
    expect(isIsoDate(undefined)).toBe(false);
  });

  it('fills every date of a range, including a month boundary', () => {
    expect(datesBetween('2026-11-29', '2026-12-02')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
    const out = fillRange([{ day: '2026-12-01', orders: 1, gmv: 5 }], '2026-11-30', '2026-12-02');
    expect(out.map((p) => p.date)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02']);
    expect(out[1]).toEqual({ date: '2026-12-01', orders: 1, gmv: 5 });
  });
});

describe('PlatformOrdersService', () => {
  it('summary returns numbers and zeros when there are no orders', async () => {
    const { prisma } = db([]);
    await expect(new PlatformOrdersService(prisma).summary()).resolves.toEqual({
      ordersToday: 0, gmvToday: 0, restaurantsToday: 0, cancelledToday: 0,
      orders7d: 0, gmv7d: 0, orders30d: 0, gmv30d: 0,
    });
  });

  it('summary rounds money', async () => {
    const { prisma } = db([
      { ordersToday: 3, gmvToday: 10.005, orders7d: 9, gmv7d: 99.999, orders30d: 20, gmv30d: 1234.5,
        restaurantsToday: 2, cancelledToday: 1 },
    ]);
    const s = await new PlatformOrdersService(prisma).summary();
    expect(s).toMatchObject({ ordersToday: 3, gmv7d: 100, gmv30d: 1234.5, restaurantsToday: 2 });
  });

  it('daily for the last N days fills gaps and totals the range', async () => {
    const today = istDate(new Date());
    const { prisma, query } = db([{ day: today, orders: 4, gmv: 250.5 }]);
    const out = await new PlatformOrdersService(prisma).daily({ days: '7' });
    expect(out).toMatchObject({ days: 7, custom: false, to: today });
    expect(out.series).toHaveLength(7);
    expect(out.series[6]).toEqual({ date: today, orders: 4, gmv: 250.5 });
    expect(out.totals).toEqual({ orders: 4, gmv: 250.5 });
    expect(query.mock.calls[0][1]).toBe(out.from); // dates are bound parameters
    expect(query.mock.calls[0][2]).toBe(today);
  });

  it('daily for a custom range uses exactly those dates', async () => {
    const { prisma, query } = db([{ day: '2026-01-02', orders: 1, gmv: 50 }]);
    const out = await new PlatformOrdersService(prisma).daily({ from: '2026-01-01', to: '2026-01-03' });
    expect(out).toMatchObject({ from: '2026-01-01', to: '2026-01-03', days: 3, custom: true });
    expect(out.series.map((p) => p.gmv)).toEqual([0, 50, 0]);
    expect(query.mock.calls[0].slice(1)).toEqual(['2026-01-01', '2026-01-03']);
  });

  it('daily refuses a bad range with a 400 and never queries', async () => {
    const { prisma, query } = db();
    const svc = new PlatformOrdersService(prisma);
    await expect(svc.daily({ from: '2026-01-05', to: '2026-01-01' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.daily({ from: "x'; DROP TABLE orders;--", to: '2026-01-01' })).rejects.toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });

  it('restaurants: clamps paging, binds the search and works out the average order value', async () => {
    const { prisma, query } = db(
      [{ id: 'r1', name: 'Tandoor', status: 'ACTIVE', orders: 10, paidOrders: 8, gmv: 800, lastOrderAt: new Date('2026-12-04T10:00:00Z') },
       { id: 'r2', name: 'Quiet', status: 'TRIAL', orders: 0, paidOrders: 0, gmv: 0, lastOrderAt: null }],
      [{ n: 2 }],
    );
    const out = await new PlatformOrdersService(prisma).restaurants({
      from: '2026-01-01', to: '2026-01-31', search: ' 50%_cafe ', skip: '-3', take: '9999',
    });
    expect(out).toMatchObject({ total: 2, from: '2026-01-01', to: '2026-01-31', days: 31, custom: true });
    expect(out.data[0]).toMatchObject({ id: 'r1', avgOrderValue: 100, lastOrderAt: '2026-12-04T10:00:00.000Z' });
    expect(out.data[1]).toMatchObject({ id: 'r2', gmv: 0, avgOrderValue: 0, lastOrderAt: null });

    const [sql, from, to, like, take, skip] = query.mock.calls[0];
    expect([from, to]).toEqual(['2026-01-01', '2026-01-31']);
    expect(like).toBe('%50\\%\\_cafe%'); // trimmed and escaped, never put into the SQL text
    expect(sql).not.toContain('cafe');
    expect(sql).toContain('ILIKE $3');
    expect(sql).toContain('LIMIT $4 OFFSET $5');
    expect(take).toBe(100);
    expect(skip).toBe(0);
    // the count query numbers its own placeholders from $1
    expect(query.mock.calls[1][0]).toContain('ILIKE $1');
    expect(query.mock.calls[1][0]).not.toContain('$2');
    expect(query.mock.calls[1][1]).toBe('%50\\%\\_cafe%');
  });

  it('restaurants without a search uses the next placeholders', async () => {
    const { prisma, query } = db([], [{ n: 0 }]);
    await new PlatformOrdersService(prisma).restaurants({ days: 7 });
    const call = query.mock.calls[0];
    expect(call[0]).toContain('LIMIT $3 OFFSET $4');
    expect(call.slice(3)).toEqual([25, 0]);
    expect(query.mock.calls[1]).toHaveLength(1); // the count query has no parameters
  });

  it('restaurants refuses a bad range', async () => {
    const { prisma } = db();
    await expect(
      new PlatformOrdersService(prisma).restaurants({ from: '2026-01-01' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('never reads items, guests or customers', async () => {
    const { prisma, query } = db([], [], [], [{ n: 0 }]);
    const svc = new PlatformOrdersService(prisma);
    await svc.summary();
    await svc.daily({ days: 7 });
    await svc.restaurants({});
    const all = query.mock.calls.map((c) => String(c[0]).toLowerCase()).join('\n');
    for (const word of ['customer', 'guestname', 'notes', 'order_items', 'phone', 'email']) {
      expect(all).not.toContain(word);
    }
  });
});

describe('PlatformOrdersController', () => {
  it('is limited to Super Admin, Platform Admin and Analyst', () => {
    const roles = Reflect.getMetadata(PLATFORM_ROLES_KEY, PlatformOrdersController) as string[];
    expect(roles).toEqual([...ORDERS_READ_ROLES]);
    expect(roles).not.toContain('SUPPORT_AGENT');
    expect(roles).not.toContain('BILLING_MANAGER');
  });
});

describe('dashboard KPI: orders today', () => {
  it('shows the real number of orders today', async () => {
    const { prisma } = db(
      [{ live: 1, trials: 0, expired: 0 }],
      [{ total: 0, late: 0 }],
      [{ n: 12 }],
    );
    const kpi = await new PlatformPlansService(prisma, {} as never).kpi();
    expect(kpi.ordersToday).toBe(12);
  });

  it('is 0 when there are none', async () => {
    const { prisma } = db([{ live: 0, trials: 0, expired: 0 }], [{ total: 0, late: 0 }], []);
    const kpi = await new PlatformPlansService(prisma, {} as never).kpi();
    expect(kpi.ordersToday).toBe(0);
  });
});
