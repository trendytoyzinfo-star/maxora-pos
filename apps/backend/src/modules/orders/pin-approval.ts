import {
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import type { AuditService } from '../../audit/audit.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { REOPEN_LOCKOUT_MS, REOPEN_MAX_PIN_FAILURES } from './reopen-rules';

export const MANAGER_APPROVER_ROLES = new Set([
  'OWNER',
  'RESTAURANT_MANAGER',
]);

export async function listBranchManagerApprovers(
  prisma: PrismaService,
  restaurantId: string,
  branchId: string,
) {
  const users = await prisma.user.findMany({
    where: {
      restaurantId,
      isActive: true,
      pinHash: { not: null },
      branches: { some: { branchId } },
      role: { name: { in: [...MANAGER_APPROVER_ROLES] } },
    },
    include: { role: { select: { name: true } } },
    orderBy: { name: 'asc' },
  });
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    roleName: u.role.name,
  }));
}

async function isPinLocked(
  prisma: PrismaService,
  key: string,
): Promise<boolean> {
  try {
    const row = await prisma.authLockout.findUnique({ where: { key } });
    if (!row?.lockedUntil) return false;
    if (row.lockedUntil.getTime() > Date.now()) return true;
    await prisma.authLockout.deleteMany({ where: { key } });
    return false;
  } catch {
    throw new ServiceUnavailableException(
      'Approval is not available right now. Ask a manager to approve it from their own login',
    );
  }
}

async function recordPinFailure(
  prisma: PrismaService,
  key: string,
): Promise<boolean> {
  try {
    const row = await prisma.authLockout.upsert({
      where: { key },
      create: { key, failedCount: 1 },
      update: { failedCount: { increment: 1 } },
    });
    if (row.failedCount >= REOPEN_MAX_PIN_FAILURES) {
      await prisma.authLockout.update({
        where: { key },
        data: {
          failedCount: 0,
          lockedUntil: new Date(Date.now() + REOPEN_LOCKOUT_MS),
        },
      });
      return true;
    }
    return false;
  } catch {
    throw new ServiceUnavailableException(
      'Approval is not available right now. Ask a manager to approve it from their own login',
    );
  }
}

async function clearPinFailures(
  prisma: PrismaService,
  key: string,
): Promise<void> {
  try {
    await prisma.authLockout.deleteMany({ where: { key } });
  } catch {
    // Clearing failures after an already-verified PIN should not break approval.
  }
}

/**
 * Verifies a manager/owner PIN for the same restaurant & branch using the shared AuthLockout store.
 * Fails closed if the lockout store is unavailable. Wrong PIN counts per approver and locks out after 5 failures.
 */
export async function verifyBranchManagerPin(
  prisma: PrismaService,
  audit: AuditService,
  args: {
    restaurantId: string;
    branchId: string;
    actorId: string;
    approverId: string;
    pin: string;
    entity: string;
    entityId: string;
    failAuditAction: string;
  },
) {
  const key = `reopen-pin:${args.approverId}`;
  const refuse = new ForbiddenException(
    'That approval did not work. Check the name and the PIN',
  );
  if (await isPinLocked(prisma, key)) {
    throw new ForbiddenException(
      'Too many wrong PINs for this person. Try again in 15 minutes, or ask someone else to approve',
    );
  }
  const approver = await prisma.user.findFirst({
    where: {
      id: args.approverId,
      restaurantId: args.restaurantId,
      isActive: true,
      branches: { some: { branchId: args.branchId } },
    },
    include: {
      role: { select: { name: true } },
      branches: { select: { branchId: true } },
    },
  });
  if (
    !approver ||
    !approver.pinHash ||
    !MANAGER_APPROVER_ROLES.has(approver.role.name) ||
    (Array.isArray(approver.branches) &&
      !approver.branches.some((b) => b.branchId === args.branchId))
  ) {
    throw refuse;
  }
  const ok = await bcrypt.compare(args.pin, approver.pinHash);
  if (!ok) {
    const lockedNow = await recordPinFailure(prisma, key);
    await audit.record({
      userId: args.actorId,
      action: args.failAuditAction,
      entity: args.entity,
      entityId: args.entityId,
      metadata: { approverId: args.approverId, lockedNow },
    });
    throw refuse;
  }
  await clearPinFailures(prisma, key);
  return approver;
}
