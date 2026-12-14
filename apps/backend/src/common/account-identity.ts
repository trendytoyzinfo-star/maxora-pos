import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

/**
 * One email or phone number belongs to one account on the whole server. Sign-in looks accounts up by email or
 * phone, so two accounts sharing one make the wrong account (or the wrong restaurant) open.
 */

/** Trim and lowercase; empty becomes null. Emails are stored this way and looked up case-insensitively. */
export function normalizeEmail(value?: string | null): string | null {
  const v = (value ?? '').trim().toLowerCase();
  return v === '' ? null : v;
}

/** Last 10 digits of a phone number (so +91 98765 43210 and 098765-43210 match). Null when there are too few digits to compare. */
export function phoneKey(value?: string | null): string | null {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length >= 6 ? digits.slice(-10) : null;
}

type Db = Pick<Prisma.TransactionClient, 'user'>;

export async function assertEmailFree(db: Db, email: string, exceptUserId?: string): Promise<void> {
  const clash = await db.user.findFirst({
    where: {
      email: { equals: email, mode: 'insensitive' },
      ...(exceptUserId ? { id: { not: exceptUserId } } : {}),
    },
    select: { id: true },
  });
  if (clash) throw new ConflictException('An account with this email already exists');
}

export async function assertPhoneFree(db: Db, phone: string, exceptUserId?: string): Promise<void> {
  const key = phoneKey(phone);
  if (!key) return; // too short to compare
  const maybe = await db.user.findMany({
    where: {
      phone: { endsWith: key.slice(-6) },
      ...(exceptUserId ? { id: { not: exceptUserId } } : {}),
    },
    select: { phone: true },
    take: 200,
  });
  if (maybe.some((u) => phoneKey(u.phone) === key)) {
    throw new ConflictException('An account with this phone number already exists');
  }
}
