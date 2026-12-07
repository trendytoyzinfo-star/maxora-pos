import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PLATFORM_ROLES_KEY } from './platform-roles.decorator';
import { PlatformAuthGuard } from './platform-auth.guard';
import { platformPasswordProblem } from './platform-auth.service';
import { PlatformTeamController, TEAM_READ_ROLES, TEAM_WRITE_ROLES } from './platform-team.controller';
import { PlatformTeamService } from './platform-team.service';
import {
  generateTempPassword,
  isAllowedWhilePasswordChangeRequired,
  deleteProblem,
  isLastActiveSuperAdmin,
  parseNewTeamUser,
  resetPasswordProblem,
  roleChangeProblem,
  suspendProblem,
} from './team-rules';

const admin = { id: 'admin-1', role: 'SUPER_ADMIN', status: 'ACTIVE' };
const other = { id: 'u-2', role: 'SUPPORT_AGENT', status: 'ACTIVE' };

describe('temporary password', () => {
  it('always passes the platform password policy and is different each time', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const pw = generateTempPassword();
      expect(pw).toHaveLength(16);
      expect(platformPasswordProblem(pw, 'someone@example.com')).toBeNull();
      seen.add(pw);
    }
    expect(seen.size).toBe(200);
  });
});

describe('new team member form', () => {
  it('cleans the values', () => {
    const r = parseNewTeamUser({ name: '  Asha   Rao ', email: ' Asha@Example.COM ', role: 'ANALYST' });
    expect(r).toEqual({ ok: true, value: { name: 'Asha Rao', email: 'asha@example.com', role: 'ANALYST' } });
  });

  it('rejects a bad name, email or role', () => {
    expect(parseNewTeamUser({ name: 'A', email: 'a@b.co', role: 'ANALYST' }).ok).toBe(false);
    expect(parseNewTeamUser({ name: 'Asha', email: 'not-an-email', role: 'ANALYST' }).ok).toBe(false);
    expect(parseNewTeamUser({ name: 'Asha', email: 'a@b.co', role: 'OWNER' }).ok).toBe(false);
    expect(parseNewTeamUser(null).ok).toBe(false);
  });
});

describe('who may be changed', () => {
  it('protects the last active Super Admin', () => {
    expect(isLastActiveSuperAdmin(admin, 1)).toBe(true);
    expect(isLastActiveSuperAdmin(admin, 2)).toBe(false);
    expect(isLastActiveSuperAdmin(other, 1)).toBe(false);
  });

  it('blocks changing your own role, a no-op, and demoting the last Super Admin', () => {
    expect(roleChangeProblem('admin-1', admin, 'ANALYST', 2)).toMatch(/own role/);
    expect(roleChangeProblem('x', other, 'SUPPORT_AGENT', 1)).toMatch(/already/);
    expect(roleChangeProblem('x', admin, 'ANALYST', 1)).toMatch(/last active Super Admin/);
    expect(roleChangeProblem('x', admin, 'ANALYST', 2)).toBeNull();
    expect(roleChangeProblem('x', other, 'ROOT', 2)).toMatch(/Choose a role/);
  });

  it('blocks suspending yourself, a suspended account and the last Super Admin', () => {
    expect(suspendProblem('admin-1', admin, 2)).toMatch(/yourself/);
    expect(suspendProblem('x', { ...other, status: 'SUSPENDED' }, 2)).toMatch(/already suspended/);
    expect(suspendProblem('x', admin, 1)).toMatch(/last active Super Admin/);
    expect(suspendProblem('x', other, 1)).toBeNull();
  });

  it('does not reset your own password from the team page', () => {
    expect(resetPasswordProblem('admin-1', admin)).toMatch(/Change password/);
    expect(resetPasswordProblem('x', other)).toBeNull();
  });
});

describe('deleting a team member', () => {
  it('blocks deleting yourself and the last active Super Admin', () => {
    expect(deleteProblem('admin-1', admin, 2)).toMatch(/yourself/);
    expect(deleteProblem('x', admin, 1)).toMatch(/last active Super Admin/);
    expect(deleteProblem('x', admin, 2)).toBeNull();
    expect(deleteProblem('x', other, 1)).toBeNull();
  });

  it('deletes the account and audits who it was, without any password', async () => {
    const { svc, executed, audit } = makeService({
      queries: [[{ id: 'u-2', role: 'ANALYST', status: 'ACTIVE', name: 'Asha', email: 'asha@example.com' }]],
    });
    await svc.remove('u-2', { id: 'admin-1' }, '1.1.1.1');
    expect(executed[0]!.sql).toContain('pg_advisory_xact_lock');
    expect(executed.some((e) => e.sql.includes('DELETE FROM platform_users'))).toBe(true);
    const entry = (audit.record as jest.Mock).mock.calls[0]![0];
    expect(entry).toMatchObject({ action: 'PLATFORM_USER_DELETED', before: { email: 'asha@example.com', role: 'ANALYST' } });
  });

  it('refuses to delete the last Super Admin and writes nothing', async () => {
    const m = makeService({ queries: [[{ id: 'sa', role: 'SUPER_ADMIN', status: 'ACTIVE', name: 'S', email: 's@x.co' }]], superAdmins: 1 });
    await expect(m.svc.remove('sa', { id: 'other' })).rejects.toThrow(/last active Super Admin/);
    expect(m.executed.some((e) => e.sql.includes('DELETE'))).toBe(false);
    expect(m.audit.record).not.toHaveBeenCalled();
  });
});

describe('temporary password gate', () => {
  it('lets only me, change-password and sign-out through', () => {
    expect(isAllowedWhilePasswordChangeRequired('/api/platform/me')).toBe(true);
    expect(isAllowedWhilePasswordChangeRequired('/api/platform/me?x=1')).toBe(true);
    expect(isAllowedWhilePasswordChangeRequired('/api/platform/auth/change-password')).toBe(true);
    expect(isAllowedWhilePasswordChangeRequired('/api/platform/auth/logout')).toBe(true);
    expect(isAllowedWhilePasswordChangeRequired('/api/platform/auth/logout-all/')).toBe(true);
    expect(isAllowedWhilePasswordChangeRequired('/api/platform/restaurants')).toBe(false);
    expect(isAllowedWhilePasswordChangeRequired('/api/platform/team')).toBe(false);
    expect(isAllowedWhilePasswordChangeRequired('/api/platform/me/../team')).toBe(false);
    expect(isAllowedWhilePasswordChangeRequired(undefined)).toBe(false);
  });

  const guardFor = (user: unknown, url: string) => {
    const guard = new PlatformAuthGuard();
    // Skip the real Passport step: the base class is not what is under test here.
    jest.spyOn(Object.getPrototypeOf(PlatformAuthGuard.prototype), 'canActivate').mockResolvedValue(true as never);
    const ctx = { switchToHttp: () => ({ getRequest: () => ({ user, originalUrl: url }) }) };
    return guard.canActivate(ctx as never);
  };
  afterEach(() => jest.restoreAllMocks());

  it('answers 403 PASSWORD_CHANGE_REQUIRED on any other route', async () => {
    await expect(guardFor({ mustChangePassword: true }, '/api/platform/restaurants')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(guardFor({ mustChangePassword: true }, '/api/platform/restaurants')).rejects.toMatchObject({
      response: { code: 'PASSWORD_CHANGE_REQUIRED' },
    });
  });

  it('lets the change-password call through, and everything for a normal account', async () => {
    await expect(guardFor({ mustChangePassword: true }, '/api/platform/auth/change-password')).resolves.toBe(true);
    await expect(guardFor({ mustChangePassword: false }, '/api/platform/restaurants')).resolves.toBe(true);
    await expect(guardFor({}, '/api/platform/restaurants')).resolves.toBe(true);
  });
});

// ---------------------------------------------------------------- service

function makeService(opts: { queries?: unknown[][]; superAdmins?: number } = {}) {
  const queue = [...(opts.queries ?? [])];
  const executed: { sql: string; values: unknown[] }[] = [];
  const prisma: Record<string, unknown> = {
    $queryRawUnsafe: jest.fn(async (sql: string) => {
      if (sql.includes('count(*)')) return [{ n: opts.superAdmins ?? 2 }];
      return queue.shift() ?? [];
    }),
    $executeRawUnsafe: jest.fn(async (sql: string, ...values: unknown[]) => {
      executed.push({ sql, values });
      return 1;
    }),
  };
  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  const rawDb = { prisma };
  const auth = { hashPassword: jest.fn(async (p: string) => `hash(${p.length})`) };
  const audit = { record: jest.fn(async () => undefined) };
  const svc = new PlatformTeamService(rawDb as never, auth as never, audit as never);
  return { svc, audit, auth, executed, prisma };
}

describe('PlatformTeamService.create', () => {
  const form = { name: 'Asha Rao', email: 'asha@example.com', role: 'ANALYST' };

  it('makes the account with a temporary password, forces a change and audits without the password', async () => {
    const { svc, audit, executed } = makeService({ queries: [[], []] });
    const out = await svc.create(form, { id: 'admin-1' }, '1.2.3.4');
    expect(out.temporaryPassword).toHaveLength(16);
    expect(out).toMatchObject({ name: 'Asha Rao', email: 'asha@example.com', role: 'ANALYST' });

    const insert = executed.find((e) => e.sql.includes('INSERT INTO platform_users'))!;
    expect(insert.sql).toContain('"mustChangePassword"');
    expect(insert.values).toContain('asha@example.com');
    // Only the hash is stored.
    expect(insert.values).not.toContain(out.temporaryPassword);

    expect(audit.record).toHaveBeenCalledTimes(1);
    const entry = (audit.record as jest.Mock).mock.calls[0]![0];
    expect(entry).toMatchObject({ actorId: 'admin-1', action: 'PLATFORM_USER_CREATED', ip: '1.2.3.4' });
    expect(JSON.stringify(entry)).not.toContain(out.temporaryPassword);
  });

  it('refuses a duplicate team email and an email a restaurant user already has', async () => {
    const dup = makeService({ queries: [[{ id: 'x' }]] });
    await expect(dup.svc.create(form, { id: 'a' })).rejects.toBeInstanceOf(ConflictException);
    const shadow = makeService({ queries: [[], [{ id: 'r1' }]] });
    await expect(shadow.svc.create(form, { id: 'a' })).rejects.toThrow(/restaurant account/);
    expect(shadow.executed.some((e) => e.sql.includes('INSERT'))).toBe(false);
  });

  it('refuses a bad form without touching the database', async () => {
    const { svc, prisma } = makeService();
    await expect(svc.create({ name: 'x', email: 'bad', role: 'ANALYST' }, { id: 'a' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect((prisma.$queryRawUnsafe as jest.Mock).mock.calls).toHaveLength(0);
  });
});

describe('PlatformTeamService changes', () => {
  it('changes a role and audits before and after', async () => {
    const { svc, audit, executed } = makeService({ queries: [[{ id: 'u-2', role: 'SUPPORT_AGENT', status: 'ACTIVE' }]] });
    await svc.setRole('u-2', 'ANALYST', { id: 'admin-1' });
    expect(executed.some((e) => e.sql.includes('UPDATE platform_users SET role'))).toBe(true);
    expect((audit.record as jest.Mock).mock.calls[0]![0]).toMatchObject({
      action: 'PLATFORM_USER_ROLE_CHANGED',
      before: { role: 'SUPPORT_AGENT' },
      after: { role: 'ANALYST' },
    });
  });

  it('will not demote or suspend the last active Super Admin, and writes nothing', async () => {
    const row = [{ id: 'sa', role: 'SUPER_ADMIN', status: 'ACTIVE' }];
    const a = makeService({ queries: [row], superAdmins: 1 });
    await expect(a.svc.setRole('sa', 'ANALYST', { id: 'other' })).rejects.toThrow(/last active Super Admin/);
    const b = makeService({ queries: [row], superAdmins: 1 });
    await expect(b.svc.suspend('sa', { id: 'other' })).rejects.toThrow(/last active Super Admin/);
    for (const m of [a, b]) {
      expect(m.executed.some((e) => e.sql.includes('UPDATE'))).toBe(false);
      expect(m.audit.record).not.toHaveBeenCalled();
    }
  });

  it('takes the lock before it counts Super Admins', async () => {
    const { svc, executed } = makeService({ queries: [[{ id: 'u-2', role: 'SUPPORT_AGENT', status: 'ACTIVE' }]] });
    await svc.suspend('u-2', { id: 'admin-1' });
    expect(executed[0]!.sql).toContain('pg_advisory_xact_lock');
  });

  it('suspending ends every session of that person', async () => {
    const { svc, executed, audit } = makeService({ queries: [[{ id: 'u-2', role: 'SUPPORT_AGENT', status: 'ACTIVE' }]] });
    await svc.suspend('u-2', { id: 'admin-1' });
    expect(executed.some((e) => e.sql.includes(`status = 'SUSPENDED'`))).toBe(true);
    expect(executed.some((e) => e.sql.includes('UPDATE platform_sessions SET "revokedAt"'))).toBe(true);
    expect((audit.record as jest.Mock).mock.calls[0]![0].action).toBe('PLATFORM_USER_SUSPENDED');
  });

  it('reactivating also clears a lockout; an active account is refused', async () => {
    const ok = makeService({ queries: [[{ id: 'u-2', role: 'ANALYST', status: 'LOCKED' }]] });
    await ok.svc.reactivate('u-2', { id: 'admin-1' });
    expect(ok.executed.some((e) => e.sql.includes('"failedAttempts" = 0'))).toBe(true);
    const no = makeService({ queries: [[{ id: 'u-2', role: 'ANALYST', status: 'ACTIVE' }]] });
    await expect(no.svc.reactivate('u-2', { id: 'admin-1' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('an unknown person is a 404', async () => {
    const { svc } = makeService({ queries: [[]] });
    await expect(svc.suspend('nobody', { id: 'a' })).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('PlatformTeamService.resetPassword', () => {
  it('sets a new temporary password, forces a change, signs the person out and audits without it', async () => {
    const { svc, executed, audit } = makeService({ queries: [[{ id: 'u-2', role: 'ANALYST', status: 'ACTIVE' }]] });
    const out = await svc.resetPassword('u-2', { id: 'admin-1' }, '9.9.9.9');
    expect(out.temporaryPassword).toHaveLength(16);
    const update = executed.find((e) => e.sql.includes('"mustChangePassword" = true'))!;
    expect(update.values).not.toContain(out.temporaryPassword);
    expect(executed.some((e) => e.sql.includes('UPDATE platform_sessions'))).toBe(true);
    const entry = (audit.record as jest.Mock).mock.calls[0]![0];
    expect(entry.action).toBe('PLATFORM_USER_PASSWORD_RESET');
    expect(JSON.stringify(entry)).not.toContain(out.temporaryPassword);
  });

  it('is refused for yourself', async () => {
    const { svc } = makeService({ queries: [[{ id: 'admin-1', role: 'SUPER_ADMIN', status: 'ACTIVE' }]] });
    await expect(svc.resetPassword('admin-1', { id: 'admin-1' })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('PlatformTeamController roles', () => {
  const rolesOf = (method: keyof PlatformTeamController | null) =>
    Reflect.getMetadata(
      PLATFORM_ROLES_KEY,
      method ? PlatformTeamController.prototype[method] : PlatformTeamController,
    ) as string[];

  it('lets Platform Admin look but only Super Admin change', () => {
    expect(rolesOf(null)).toEqual([...TEAM_READ_ROLES]);
    expect(rolesOf('list')).toBeUndefined(); // falls back to the class roles
    for (const m of ['create', 'setRole', 'suspend', 'reactivate', 'resetPassword', 'remove'] as const) {
      expect(rolesOf(m)).toEqual([...TEAM_WRITE_ROLES]);
    }
    expect(TEAM_WRITE_ROLES).toEqual(['SUPER_ADMIN']);
    expect(TEAM_READ_ROLES).not.toContain('SUPPORT_AGENT');
    expect(TEAM_READ_ROLES).not.toContain('BILLING_MANAGER');
    expect(TEAM_READ_ROLES).not.toContain('ANALYST');
  });
});
