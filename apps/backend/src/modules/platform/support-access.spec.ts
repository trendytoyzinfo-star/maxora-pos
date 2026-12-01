import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { of } from 'rxjs';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  SUPPORT_SESSION_MINUTES,
  parseReason,
  supportCookieValue,
  supportRequestAllowed,
  supportStatus,
} from './support-access-rules';
import { resolveSupportClaim } from './support-session';
import { SupportReadOnlyInterceptor } from './support-readonly.interceptor';
import { PlatformSupportAccessService } from './platform-support-access.service';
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

describe('parseReason', () => {
  it('requires 10 to 500 characters', () => {
    expect(parseReason({ reason: '  Printer not working  ' })).toBe('Printer not working');
    expect(() => parseReason({ reason: 'too short' })).toThrow();
    expect(() => parseReason({})).toThrow();
    expect(() => parseReason({ reason: 'x'.repeat(501) })).toThrow();
    expect(() => parseReason({ reason: 12345678901 })).toThrow();
  });
});

describe('supportRequestAllowed', () => {
  it('allows reads', () => {
    expect(supportRequestAllowed('GET', '/api/v1/orders?x=1')).toBe(true);
    expect(supportRequestAllowed('HEAD', '/api/v1/menu')).toBe(true);
  });

  it('blocks every write', () => {
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(supportRequestAllowed(m, '/api/v1/orders')).toBe(false);
    }
  });

  it('still allows exit and logout', () => {
    expect(supportRequestAllowed('POST', '/api/v1/support/exit')).toBe(true);
    expect(supportRequestAllowed('POST', '/api/v1/auth/logout')).toBe(true);
  });

  it('blocks secret-bearing reads', () => {
    expect(supportRequestAllowed('GET', '/api/v1/integration-api-keys')).toBe(false);
    expect(supportRequestAllowed('GET', '/api/v1/staff-api-keys/abc')).toBe(false);
    expect(supportRequestAllowed('GET', '/api/v1/backups')).toBe(false);
    expect(supportRequestAllowed('GET', '/api/v1/system/update/check')).toBe(false);
    expect(supportRequestAllowed('GET', '/api/v1/auth/2fa/status')).toBe(false);
  });
});

describe('supportStatus', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  it('is ACTIVE, EXPIRED or ENDED', () => {
    expect(supportStatus({ endedAt: null, expiresAt: new Date('2026-12-01T10:30:00Z') }, now)).toBe('ACTIVE');
    expect(supportStatus({ endedAt: null, expiresAt: new Date('2026-12-01T09:59:00Z') }, now)).toBe('EXPIRED');
    expect(supportStatus({ endedAt: new Date(), expiresAt: new Date('2026-12-01T10:30:00Z') }, now)).toBe('ENDED');
  });
  it('cookie value round-trips', () => {
    const v = supportCookieValue({ sessionId: 's1', restaurantName: 'A & B "Cafe"', expiresAt: now });
    // Plain JSON: Express URL-encodes the cookie once when it sets it.
    expect(JSON.parse(v)).toEqual({
      id: 's1', restaurant: 'A & B "Cafe"', expiresAt: now.toISOString(),
    });
  });
});

describe('resolveSupportClaim', () => {
  it('accepts an open session of an active restaurant', async () => {
    const { prisma } = db([{ platformUserId: 'p1', restaurantStatus: 'ACTIVE' }]);
    await expect(resolveSupportClaim(prisma, 's1', 'r1')).resolves.toEqual({
      sessionId: 's1', platformUserId: 'p1',
    });
  });
  it('rejects a missing, ended or expired session', async () => {
    const { prisma } = db([]);
    await expect(resolveSupportClaim(prisma, 's1', 'r1')).rejects.toThrow(UnauthorizedException);
  });
  it('rejects once the restaurant is suspended', async () => {
    const { prisma } = db([{ platformUserId: 'p1', restaurantStatus: 'SUSPENDED' }]);
    await expect(resolveSupportClaim(prisma, 's1', 'r1')).rejects.toThrow(UnauthorizedException);
  });
});

describe('SupportReadOnlyInterceptor', () => {
  const run = (req: object) => {
    const ctx = {
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    const next = { handle: jest.fn().mockReturnValue(of('ok')) };
    const call = () => new SupportReadOnlyInterceptor().intercept(ctx, next);
    return { call, next };
  };

  it('ignores normal users completely', () => {
    const { call, next } = run({ method: 'POST', url: '/api/v1/orders', user: { id: 'u1' } });
    call();
    expect(next.handle).toHaveBeenCalled();
  });

  it('blocks a write in support mode', () => {
    const { call, next } = run({
      method: 'POST', originalUrl: '/api/v1/orders', user: { support: { sessionId: 's1' } },
    });
    expect(call).toThrow(ForbiddenException);
    expect(next.handle).not.toHaveBeenCalled();
  });

  it('lets a read through in support mode', () => {
    const { call, next } = run({
      method: 'GET', originalUrl: '/api/v1/orders', user: { support: { sessionId: 's1' } },
    });
    call();
    expect(next.handle).toHaveBeenCalled();
  });
});

describe('PlatformSupportAccessService', () => {
  const make = (results: unknown[][]) => {
    const d = db(...results);
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const config = { getOrThrow: () => 'restaurant-test-secret-0123456789abcdef' } as unknown as ConfigService;
    const svc = new PlatformSupportAccessService(d.prisma, audit as unknown as PlatformAuditService, config);
    return { svc, audit, ...d };
  };
  const active = { id: 'r1', name: 'Cafe', status: 'ACTIVE' };

  it('starts a read-only session and audits it', async () => {
    const { svc, audit, exec } = make([[active], [{ id: 'owner1', name: 'Owner' }], []]);
    const out = await svc.start('r1', { reason: 'Customer cannot print bills' }, 'admin1', '1.1.1.1');

    const payload = new JwtService({ secret: 'restaurant-test-secret-0123456789abcdef' }).verify(out.token);
    expect(payload.sub).toBe('owner1');
    expect(payload.sup).toBe(out.sessionId);
    expect(payload.exp - payload.iat).toBe(SUPPORT_SESSION_MINUTES * 60);

    expect(exec).toHaveBeenCalledTimes(1); // insert only: no earlier open session
    expect(exec.mock.calls[0]![0]).toContain('READ_ONLY');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'SUPPORT_ACCESS_START',
        entityId: 'r1',
        actorId: 'admin1',
        after: expect.objectContaining({ reason: 'Customer cannot print bills', mode: 'READ_ONLY' }),
      }),
    );
  });

  it('starting a new session ends the old one and audits that end', async () => {
    const { svc, audit, exec } = make([
      [active],
      [{ id: 'owner1', name: 'Owner' }],
      [{ id: 'old-session', restaurantId: 'r0' }],
    ]);
    await svc.start('r1', { reason: 'Customer cannot print bills' }, 'admin1');
    expect(exec).toHaveBeenCalledTimes(2); // close old + insert new
    expect(audit.record).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        action: 'SUPPORT_ACCESS_END',
        entityId: 'r0',
        after: { sessionId: 'old-session', endedReason: 'REPLACED' },
      }),
    );
    expect(audit.record).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ action: 'SUPPORT_ACCESS_START', entityId: 'r1' }),
    );
  });

  it('needs a reason before touching the database', async () => {
    const { svc, query } = make([]);
    await expect(svc.start('r1', { reason: 'short' }, 'admin1')).rejects.toThrow('Reason is required');
    expect(query).not.toHaveBeenCalled();
  });

  it('refuses suspended, deleted and missing restaurants', async () => {
    await expect(
      make([[{ ...active, status: 'SUSPENDED' }]]).svc.start('r1', { reason: 'Looking into an issue' }, 'a'),
    ).rejects.toThrow('only available for active or trial');
    await expect(
      make([[{ ...active, status: 'DELETED' }]]).svc.start('r1', { reason: 'Looking into an issue' }, 'a'),
    ).rejects.toThrow('Restaurant not found');
    await expect(
      make([[]]).svc.start('r1', { reason: 'Looking into an issue' }, 'a'),
    ).rejects.toThrow('Restaurant not found');
  });

  it('refuses a restaurant with no active owner', async () => {
    await expect(
      make([[active], []]).svc.start('r1', { reason: 'Looking into an issue' }, 'a'),
    ).rejects.toThrow('no active owner');
  });

  it('a support agent cannot end someone else\'s session', async () => {
    const { svc } = make([[{ platformUserId: 'other', restaurantId: 'r1' }]]);
    await expect(svc.end('s1', { id: 'agent1', role: 'SUPPORT_AGENT' })).rejects.toThrow(ForbiddenException);
  });

  it('an admin can end any session, and it is audited', async () => {
    const { svc, audit, exec } = make([[{ platformUserId: 'other', restaurantId: 'r1' }]]);
    await svc.end('s1', { id: 'admin1', role: 'SUPER_ADMIN' }, '2.2.2.2');
    expect(exec).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'SUPPORT_ACCESS_END', actorId: 'admin1' }),
    );
  });

  it('ending a session that is not active is a 404', async () => {
    await expect(
      make([[]]).svc.end('s1', { id: 'admin1', role: 'SUPER_ADMIN' }),
    ).rejects.toThrow('No active support session');
  });

  it('exit closes the session and audits it as the platform user', async () => {
    const { svc, audit } = make([[{ platformUserId: 'p1', restaurantId: 'r1' }]]);
    await svc.exit('s1');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'SUPPORT_ACCESS_END', actorId: 'p1' }),
    );
  });
});
