import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PlatformAuditService } from './platform-audit.service';
import { PlatformAuthService } from './platform-auth.service';
import { PlatformRawDb } from './platform-raw-db.service';
import {
  generateTempPassword,
  parseNewTeamUser,
  deleteProblem,
  resetPasswordProblem,
  roleChangeProblem,
  suspendProblem,
  type TeamTarget,
} from './team-rules';

export interface TeamUserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  twoFactorEnabled: boolean;
  mustChangePassword: boolean;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

const COLUMNS = `id, name, email, role, status, "twoFactorEnabled", "mustChangePassword", "lockedUntil", "lastLoginAt", "createdAt"`;

type Tx = {
  $queryRawUnsafe: <T = unknown>(sql: string, ...v: unknown[]) => Promise<T>;
  $executeRawUnsafe: (sql: string, ...v: unknown[]) => Promise<number>;
};

interface Actor {
  id: string;
}

/**
 * Super Admin manages the people who work on the platform. A temporary password is shown once when it is made
 * and is never stored or logged in plain text; the audit log records who did what, never a password.
 */
@Injectable()
export class PlatformTeamService {
  constructor(
    private readonly rawDb: PlatformRawDb,
    private readonly auth: PlatformAuthService,
    private readonly audit: PlatformAuditService,
  ) {}

  async list(): Promise<TeamUserRow[]> {
    return this.rawDb.prisma.$queryRawUnsafe<TeamUserRow[]>(
      `SELECT ${COLUMNS} FROM platform_users ORDER BY "createdAt" ASC`,
    );
  }

  async create(raw: unknown, actor: Actor, ip?: string) {
    const parsed = parseNewTeamUser(raw);
    if (!parsed.ok) throw new BadRequestException(parsed.error);
    const { name, email, role } = parsed.value;

    const same = await this.rawDb.prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT id FROM platform_users WHERE lower(email) = $1 LIMIT 1`,
      email,
    );
    if (same.length > 0) throw new ConflictException('Someone on the team already uses this email.');
    // One /login page serves both kinds of account and the platform account wins, so a restaurant user with
    // the same email would no longer be able to sign in.
    const shadow = await this.rawDb.prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT id FROM users WHERE lower(email) = $1 LIMIT 1`,
      email,
    );
    if (shadow.length > 0) {
      throw new ConflictException('A restaurant account already uses this email. Use a different email.');
    }

    const temporaryPassword = generateTempPassword();
    const passwordHash = await this.auth.hashPassword(temporaryPassword);
    const id = randomUUID();
    await this.rawDb.prisma.$executeRawUnsafe(
      `INSERT INTO platform_users (id, name, email, "passwordHash", role, status, "mustChangePassword", "recoveryCodes", "createdAt")
       VALUES ($1, $2, $3, $4, $5::"PlatformRole", 'ACTIVE', true, ARRAY[]::text[], NOW())`,
      id,
      name,
      email,
      passwordHash,
      role,
    );
    await this.audit.record({
      actorId: actor.id,
      action: 'PLATFORM_USER_CREATED',
      entity: 'PlatformUser',
      entityId: id,
      after: { email, name, role },
      ip,
    });
    return { id, name, email, role, temporaryPassword };
  }

  async setRole(id: string, newRole: string, actor: Actor, ip?: string) {
    return this.locked(async (tx) => {
      const target = await this.target(tx, id);
      const problem = roleChangeProblem(actor.id, target, newRole, await this.activeSuperAdmins(tx));
      if (problem) throw new BadRequestException(problem);
      await tx.$executeRawUnsafe(`UPDATE platform_users SET role = $1::"PlatformRole" WHERE id = $2`, newRole, id);
      await this.audit.record({
        actorId: actor.id,
        action: 'PLATFORM_USER_ROLE_CHANGED',
        entity: 'PlatformUser',
        entityId: id,
        before: { role: target.role },
        after: { role: newRole },
        ip,
      });
      return { id, role: newRole };
    });
  }

  async suspend(id: string, actor: Actor, ip?: string) {
    return this.locked(async (tx) => {
      const target = await this.target(tx, id);
      const problem = suspendProblem(actor.id, target, await this.activeSuperAdmins(tx));
      if (problem) throw new BadRequestException(problem);
      await tx.$executeRawUnsafe(`UPDATE platform_users SET status = 'SUSPENDED' WHERE id = $1`, id);
      // Suspended people are signed out of every device straight away.
      await tx.$executeRawUnsafe(
        `UPDATE platform_sessions SET "revokedAt" = NOW() WHERE "userId" = $1 AND "revokedAt" IS NULL`,
        id,
      );
      await this.audit.record({
        actorId: actor.id,
        action: 'PLATFORM_USER_SUSPENDED',
        entity: 'PlatformUser',
        entityId: id,
        before: { status: target.status },
        after: { status: 'SUSPENDED' },
        ip,
      });
      return { id, status: 'SUSPENDED' };
    });
  }

  /** Removes the account for good. Their old audit entries stay, without a name attached. */
  async remove(id: string, actor: Actor, ip?: string) {
    return this.locked(async (tx) => {
      const rows = await tx.$queryRawUnsafe<(TeamTarget & { name: string; email: string })[]>(
        `SELECT id, role::text AS role, status, name, email FROM platform_users WHERE id = $1 LIMIT 1`,
        id,
      );
      const target = rows[0];
      if (!target) throw new NotFoundException('Team member not found');
      const problem = deleteProblem(actor.id, target, await this.activeSuperAdmins(tx));
      if (problem) throw new BadRequestException(problem);
      // Sessions go with the account (cascade); old audit entries and alerts keep existing with no owner.
      await tx.$executeRawUnsafe(`DELETE FROM platform_users WHERE id = $1`, id);
      await this.audit.record({
        actorId: actor.id,
        action: 'PLATFORM_USER_DELETED',
        entity: 'PlatformUser',
        entityId: id,
        before: { name: target.name, email: target.email, role: target.role },
        ip,
      });
      return { id, deleted: true };
    });
  }

  /** Also unlocks an account that was locked by too many wrong passwords. */
  async reactivate(id: string, actor: Actor, ip?: string) {
    return this.locked(async (tx) => {
      const target = await this.target(tx, id);
      if (target.status === 'ACTIVE') throw new BadRequestException('This account is already active.');
      await tx.$executeRawUnsafe(
        `UPDATE platform_users SET status = 'ACTIVE', "failedAttempts" = 0, "lockedUntil" = NULL WHERE id = $1`,
        id,
      );
      await this.audit.record({
        actorId: actor.id,
        action: 'PLATFORM_USER_REACTIVATED',
        entity: 'PlatformUser',
        entityId: id,
        before: { status: target.status },
        after: { status: 'ACTIVE' },
        ip,
      });
      return { id, status: 'ACTIVE' };
    });
  }

  async resetPassword(id: string, actor: Actor, ip?: string) {
    const rows = await this.rawDb.prisma.$queryRawUnsafe<TeamTarget[]>(
      `SELECT id, role::text AS role, status FROM platform_users WHERE id = $1 LIMIT 1`,
      id,
    );
    const target = rows[0];
    if (!target) throw new NotFoundException('Team member not found');
    const problem = resetPasswordProblem(actor.id, target);
    if (problem) throw new BadRequestException(problem);

    const temporaryPassword = generateTempPassword();
    const passwordHash = await this.auth.hashPassword(temporaryPassword);
    await this.rawDb.prisma.$executeRawUnsafe(
      `UPDATE platform_users
          SET "passwordHash" = $1, "mustChangePassword" = true, "failedAttempts" = 0, "lockedUntil" = NULL,
              status = CASE WHEN status = 'LOCKED' THEN 'ACTIVE' ELSE status END
        WHERE id = $2`,
      passwordHash,
      id,
    );
    await this.rawDb.prisma.$executeRawUnsafe(
      `UPDATE platform_sessions SET "revokedAt" = NOW() WHERE "userId" = $1 AND "revokedAt" IS NULL`,
      id,
    );
    await this.audit.record({
      actorId: actor.id,
      action: 'PLATFORM_USER_PASSWORD_RESET',
      entity: 'PlatformUser',
      entityId: id,
      ip,
    });
    // A suspended person still cannot sign in with the new password until they are reactivated.
    return { id, temporaryPassword, status: target.status };
  }

  // ---------------------------------------------------------------- helpers

  /** Runs `fn` in a transaction that holds a lock, so two admins cannot each remove "the other" last Super Admin. */
  private locked<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.rawDb.prisma.$transaction(async (tx) => {
      await (tx as unknown as Tx).$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('platform_team'))`);
      return fn(tx as unknown as Tx);
    });
  }

  private async target(tx: Tx, id: string): Promise<TeamTarget> {
    const rows = await tx.$queryRawUnsafe<TeamTarget[]>(
      `SELECT id, role::text AS role, status FROM platform_users WHERE id = $1 LIMIT 1`,
      id,
    );
    if (!rows[0]) throw new NotFoundException('Team member not found');
    return rows[0];
  }

  private async activeSuperAdmins(tx: Tx): Promise<number> {
    const rows = await tx.$queryRawUnsafe<{ n: number | bigint }[]>(
      `SELECT count(*)::int AS n FROM platform_users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'`,
    );
    return Number(rows[0]?.n ?? 0);
  }
}
