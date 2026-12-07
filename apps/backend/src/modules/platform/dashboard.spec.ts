import 'reflect-metadata';
import type { PrismaService } from '../../prisma/prisma.service';
import type { PlatformHealthService } from './platform-health.service';
import { PLATFORM_ROLES_KEY } from './platform-roles.decorator';
import { PlatformHealthController } from './platform-health.controller';
import { PlatformOpsTasksController, OPS_TASK_ROLES } from './platform-ops-tasks.controller';
import { PlatformDashboardService } from './platform-dashboard.service';
import { PlatformDashboardController } from './platform-dashboard.controller';
import { PlatformPlansService } from './platform-plans.service';
import {
  BILLING_ROLES,
  DASHBOARD_ROLES,
  HEALTH_ROLES,
  TASK_ROLES,
  canSee,
  lastMonths,
  mergeBilling,
} from './dashboard-rules';

const queue = (...results: unknown[]) => {
  const q = jest.fn();
  results.forEach((r) => q.mockResolvedValueOnce(r));
  return q;
};

describe('dashboard rules', () => {
  it('lists the last months oldest first, across a year boundary', () => {
    expect(lastMonths(3, new Date('2026-12-05T10:00:00Z'))).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(lastMonths(6, new Date('2026-02-10T10:00:00Z'))).toEqual(['2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('uses the Indian month: 19:00 UTC on the last day is already next month in IST', () => {
    expect(lastMonths(1, new Date('2026-11-30T19:00:00Z'))).toEqual(['2026-12']);
  });

  it('merges billed and collected, zero where there is nothing', () => {
    const out = mergeBilling(
      ['2026-10', '2026-11'],
      [{ month: '2026-11', amount: 1180.5 }, { month: '2026-11', amount: 0.01 }],
      [{ month: '2026-10', amount: 500 }],
    );
    expect(out).toEqual([
      { month: '2026-10', billed: 0, collected: 500 },
      { month: '2026-11', billed: 1180.51, collected: 0 },
    ]);
  });
});

describe('PlatformDashboardService', () => {
  const health = (data: unknown[]) =>
    ({ list: jest.fn().mockResolvedValue({ summary: { total: data.length, healthy: 0, watch: 0, atRisk: 0 }, data }) }) as unknown as PlatformHealthService;

  const restaurants = [
    { id: 'a', name: 'Bad', score: 20, band: 'AT_RISK', reasons: [{ label: 'No orders in 7 days', points: -40 }] },
    { id: 'b', name: 'Meh', score: 60, band: 'WATCH', reasons: [] },
    { id: 'c', name: 'Fine', score: 95, band: 'HEALTHY', reasons: [] },
  ];

  it('a Super Admin gets all three cards', async () => {
    const q = queue(
      [{ month: '2026-12', amount: 1180 }],
      [{ month: '2026-12', amount: 590 }],
      [{ open: 3, overdue: 1 }],
      [{ id: 't1', title: 'Call Tandoor', priority: 'HIGH', status: 'TODO', dueAt: new Date('2026-12-06T00:00:00Z'), restaurantName: 'Tandoor' }],
    );
    const svc = new PlatformDashboardService({ $queryRawUnsafe: q } as unknown as PrismaService, health(restaurants));
    const out = await svc.extras('SUPER_ADMIN', new Date('2026-12-05T10:00:00Z'));

    expect(out.billing?.months).toHaveLength(6);
    expect(out.billing?.months[5]).toEqual({ month: '2026-12', billed: 1180, collected: 590 });
    expect(out.billing?.totals).toEqual({ billed: 1180, collected: 590 });
    expect(q.mock.calls[0][1]).toBe('2026-07-01'); // first of the oldest month, bound as a parameter

    expect(out.attention?.items.map((r) => r.id)).toEqual(['a', 'b']); // healthy ones are left out
    expect(out.attention?.items[0]).toMatchObject({ score: 20, reason: 'No orders in 7 days' });
    expect(out.attention?.items[1].reason).toBeNull();

    expect(out.tasks).toMatchObject({ open: 3, overdue: 1 });
    expect(out.tasks?.items[0]).toMatchObject({ title: 'Call Tandoor', restaurant: 'Tandoor', dueAt: '2026-12-06T00:00:00.000Z' });
  });

  it('only five restaurants are listed, lowest first as the health service gives them', async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `r${i}`, name: `R${i}`, score: i, band: 'AT_RISK', reasons: [] }));
    const svc = new PlatformDashboardService({ $queryRawUnsafe: queue([], []) } as unknown as PrismaService, health(many));
    const out = await svc.extras('ANALYST');
    expect(out.attention?.items.map((r) => r.id)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4']);
  });

  it('leaves out the cards a role may not see', async () => {
    const h = health(restaurants);
    const q = queue([], []);
    const svc = new PlatformDashboardService({ $queryRawUnsafe: q } as unknown as PrismaService, h);

    const billing = await svc.extras('BILLING_MANAGER');
    expect(billing.billing).not.toBeNull();
    expect(billing.attention).toBeNull();
    expect(billing.tasks).toBeNull();
    expect(h.list).not.toHaveBeenCalled();

    const support = await new PlatformDashboardService({ $queryRawUnsafe: jest.fn() } as unknown as PrismaService, h).extras('SUPPORT_AGENT');
    expect(support).toEqual({ billing: null, attention: null, tasks: null });
  });

  it('never selects owner contact details, invoice customers or any secret', async () => {
    const q = queue([], [], [{ open: 0, overdue: 0 }], []);
    await new PlatformDashboardService({ $queryRawUnsafe: q } as unknown as PrismaService, health([])).extras('SUPER_ADMIN');
    const all = q.mock.calls.map((c) => String(c[0]).toLowerCase()).join('\n');
    for (const word of ['customername', 'customergstin', 'passwordhash', 'email', 'phone', 'reference']) {
      expect(all).not.toContain(word);
    }
  });
});

describe('dashboard roles', () => {
  const roles = (target: object) => Reflect.getMetadata(PLATFORM_ROLES_KEY, target) as string[];

  it('every platform role opens the dashboard', () => {
    expect(roles(PlatformDashboardController)).toEqual([...DASHBOARD_ROLES]);
  });

  it('the health and task cards use the same roles as their pages', () => {
    expect(roles(PlatformHealthController.prototype.list)).toEqual([...HEALTH_ROLES]);
    expect([...OPS_TASK_ROLES]).toEqual([...TASK_ROLES]);
    expect(roles(PlatformOpsTasksController.prototype.list)).toEqual([...TASK_ROLES]);
    expect(canSee(BILLING_ROLES, 'SUPPORT_AGENT')).toBe(false);
  });
});

describe('dashboard KPI: open tickets', () => {
  it('shows the real number of unresolved tickets', async () => {
    const q = queue(
      [{ live: 1, trials: 0, expired: 0, openTickets: 4 }],
      [{ total: 0, late: 0 }],
      [{ n: 0 }],
    );
    const kpi = await new PlatformPlansService({ $queryRawUnsafe: q } as unknown as PrismaService, {} as never).kpi();
    expect(kpi.openTickets).toBe(4);
    expect(String(q.mock.calls[0][0])).toContain("status <> 'RESOLVED'");
  });

  it('is 0 when the query returns nothing', async () => {
    const q = queue([{ live: 0, trials: 0, expired: 0 }], [{ total: 0, late: 0 }], []);
    const kpi = await new PlatformPlansService({ $queryRawUnsafe: q } as unknown as PrismaService, {} as never).kpi();
    expect(kpi.openTickets).toBe(0);
  });
});
