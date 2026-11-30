import { ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  effectiveEnabled,
  parseFlag,
  parseOverride,
  resolveFlags,
} from './feature-flag-rules';
import {
  assertFeatureEnabled,
  getRestaurantFlags,
  isFeatureEnabled,
} from './feature-flags';
import { PlatformFlagsService } from './platform-flags.service';
import type { PlatformAuditService } from './platform-audit.service';

const db = (...results: unknown[][]) => {
  const query = jest.fn();
  results.forEach((r) => query.mockResolvedValueOnce(r));
  const exec = jest.fn().mockResolvedValue(1);
  return {
    prisma: { $queryRawUnsafe: query, $executeRawUnsafe: exec } as unknown as PrismaService,
    query,
    exec,
  };
};

describe('parseFlag', () => {
  it('accepts a valid flag and defaults to off', () => {
    expect(parseFlag({ key: 'online-ordering', name: ' Online ordering ' })).toEqual({
      key: 'online-ordering',
      name: 'Online ordering',
      description: '',
      defaultEnabled: false,
    });
  });

  it('rejects bad keys, names and types', () => {
    expect(() => parseFlag({ key: 'Bad Key', name: 'Name' })).toThrow();
    expect(() => parseFlag({ key: '1abc', name: 'Name' })).toThrow();
    expect(() => parseFlag({ key: 'ok-key', name: 'x' })).toThrow();
    expect(() => parseFlag({ key: 'ok-key', name: 'Name', defaultEnabled: 'yes' })).toThrow();
  });
});

describe('overrides', () => {
  it('parseOverride allows true, false and null only', () => {
    expect(parseOverride({ enabled: true })).toBe(true);
    expect(parseOverride({ enabled: false })).toBe(false);
    expect(parseOverride({ enabled: null })).toBeNull();
    expect(() => parseOverride({})).toThrow();
    expect(() => parseOverride({ enabled: 'true' })).toThrow();
  });

  it('an override wins over the default, no override follows it', () => {
    expect(effectiveEnabled(true, false)).toBe(false);
    expect(effectiveEnabled(false, true)).toBe(true);
    expect(effectiveEnabled(true, null)).toBe(true);
    expect(effectiveEnabled(false, undefined)).toBe(false);
  });

  it('resolveFlags merges defaults and overrides', () => {
    expect(
      resolveFlags(
        [
          { key: 'a', defaultEnabled: true },
          { key: 'b', defaultEnabled: false },
          { key: 'c', defaultEnabled: false },
        ],
        [
          { flagKey: 'a', enabled: false },
          { flagKey: 'b', enabled: true },
        ],
      ),
    ).toEqual({ a: false, b: true, c: false });
  });
});

describe('restaurant app checks', () => {
  const flags = [{ key: 'pos-pro', defaultEnabled: false }];

  it('getRestaurantFlags applies the restaurant override', async () => {
    const { prisma } = db(flags, [{ flagKey: 'pos-pro', enabled: true }]);
    await expect(getRestaurantFlags(prisma, 'r1')).resolves.toEqual({ 'pos-pro': true });
  });

  it('an unknown flag counts as enabled', async () => {
    const { prisma } = db(flags, []);
    await expect(isFeatureEnabled(prisma, 'r1', 'never-created')).resolves.toBe(true);
  });

  it('blocks a disabled feature with a clear message', async () => {
    const { prisma } = db(flags, []);
    await expect(
      assertFeatureEnabled(prisma, 'r1', 'pos-pro', 'POS Pro'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('lets an enabled feature through', async () => {
    const { prisma } = db(flags, [{ flagKey: 'pos-pro', enabled: true }]);
    await expect(assertFeatureEnabled(prisma, 'r1', 'pos-pro')).resolves.toBeUndefined();
  });
});

describe('PlatformFlagsService', () => {
  const audit = () => ({ record: jest.fn().mockResolvedValue(undefined) });
  const make = (results: unknown[][]) => {
    const d = db(...results);
    const a = audit();
    const svc = new PlatformFlagsService(d.prisma, a as unknown as PlatformAuditService);
    return { svc, a, ...d };
  };

  it('creates a flag and writes an audit entry', async () => {
    const { svc, a, exec } = make([[]]);
    await svc.create({ key: 'new-flag', name: 'New flag' }, 'admin1', '1.1.1.1');
    expect(exec).toHaveBeenCalledTimes(1);
    expect(a.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'FLAG_CREATE', entityId: 'new-flag', actorId: 'admin1' }),
    );
  });

  it('rejects a duplicate key', async () => {
    const { svc, exec } = make([[{ key: 'new-flag' }]]);
    await expect(svc.create({ key: 'new-flag', name: 'New flag' }, 'admin1')).rejects.toThrow(
      'already exists',
    );
    expect(exec).not.toHaveBeenCalled();
  });

  it('update never changes the key', async () => {
    const before = { key: 'f1', name: 'Old', description: '', defaultEnabled: false };
    const { svc, exec } = make([[before]]);
    const out = await svc.update('f1', { key: 'hacked', defaultEnabled: true }, 'admin1');
    expect(out.key).toBe('f1');
    expect(exec.mock.calls[0]![1]).toBe('f1');
  });

  it('sets an override and audits before and after', async () => {
    const flag = { key: 'f1', name: 'Flag', description: '', defaultEnabled: false };
    const { svc, a, exec } = make([[{ id: 'r1' }], [flag], []]);
    await svc.setOverride('r1', 'f1', { enabled: true }, 'admin1');
    expect(exec.mock.calls[0]![0]).toContain('INSERT INTO restaurant_feature_flags');
    expect(a.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'RESTAURANT_FLAG_SET',
        before: { flag: 'f1', override: null },
        after: { flag: 'f1', override: true },
      }),
    );
  });

  it('null removes the override', async () => {
    const flag = { key: 'f1', name: 'Flag', description: '', defaultEnabled: false };
    const { svc, exec } = make([[{ id: 'r1' }], [flag], [{ enabled: true }]]);
    await svc.setOverride('r1', 'f1', { enabled: null }, 'admin1');
    expect(exec.mock.calls[0]![0]).toContain('DELETE FROM restaurant_feature_flags');
  });

  it('rejects an override for a missing restaurant or flag', async () => {
    await expect(
      make([[]]).svc.setOverride('nope', 'f1', { enabled: true }, 'admin1'),
    ).rejects.toThrow('Restaurant not found');
    await expect(
      make([[{ id: 'r1' }], []]).svc.setOverride('r1', 'nope', { enabled: true }, 'admin1'),
    ).rejects.toThrow('Flag not found');
  });

  it('rejects a bad override value before touching the database', async () => {
    const { svc, query } = make([]);
    await expect(svc.setOverride('r1', 'f1', { enabled: 'x' }, 'admin1')).rejects.toThrow(
      'enabled must be',
    );
    expect(query).not.toHaveBeenCalled();
  });

  it('forRestaurant returns the effective value', async () => {
    const { svc } = make([
      [{ id: 'r1' }],
      [
        { key: 'a', name: 'A', description: '', defaultEnabled: true, override: false },
        { key: 'b', name: 'B', description: '', defaultEnabled: false, override: null },
      ],
    ]);
    const out = await svc.forRestaurant('r1');
    expect(out.map((f) => f.effective)).toEqual([false, false]);
  });
});
