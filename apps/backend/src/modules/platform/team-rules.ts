// Pure rules for the Super Admin "Team" page. No database and no clock: the service passes everything in,
// so every rule here can be tested with plain values.
import { randomInt } from 'node:crypto';

export const TEAM_ROLES = [
  'SUPER_ADMIN',
  'PLATFORM_ADMIN',
  'SUPPORT_AGENT',
  'BILLING_MANAGER',
  'ANALYST',
] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export const TEAM_STATUSES = ['ACTIVE', 'SUSPENDED', 'LOCKED'] as const;

const LOWER = 'abcdefghijkmnopqrstuvwxyz'; // no l
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
const DIGITS = '23456789'; // no 0 or 1
const SYMBOLS = '#$%&*+-=?@';

/** A temporary password that already passes the platform password policy (16 characters, all 4 kinds). */
export function generateTempPassword(): string {
  const pick = (set: string) => set[randomInt(set.length)]!;
  const all = LOWER + UPPER + DIGITS + SYMBOLS;
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < 16) chars.push(pick(all));
  // Fisher-Yates with a secure random source.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}

export interface NewTeamUserInput {
  name: string;
  email: string;
  role: TeamRole;
}

/** Cleans and checks the create form. Returns the cleaned values, or a message for the screen. */
export function parseNewTeamUser(
  raw: unknown,
): { ok: true; value: NewTeamUserInput } | { ok: false; error: string } {
  const body = (raw ?? {}) as Record<string, unknown>;
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const role = body.role;
  if (name.length < 2 || name.length > 100) return { ok: false, error: 'Enter a name (2 to 100 characters).' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  if (typeof role !== 'string' || !(TEAM_ROLES as readonly string[]).includes(role)) {
    return { ok: false, error: 'Choose a role.' };
  }
  return { ok: true, value: { name, email, role: role as TeamRole } };
}

export interface TeamTarget {
  id: string;
  role: string;
  status: string;
}

/** True when `target` is an active Super Admin and `activeSuperAdmins` counts every active one (target included). */
export function isLastActiveSuperAdmin(target: TeamTarget, activeSuperAdmins: number): boolean {
  return target.role === 'SUPER_ADMIN' && target.status === 'ACTIVE' && activeSuperAdmins <= 1;
}

/** Why this change must be refused, or null when it is fine. */
export function roleChangeProblem(
  actorId: string,
  target: TeamTarget,
  newRole: string,
  activeSuperAdmins: number,
): string | null {
  if (!(TEAM_ROLES as readonly string[]).includes(newRole)) return 'Choose a role.';
  if (target.id === actorId) return 'You cannot change your own role. Ask another Super Admin.';
  if (target.role === newRole) return 'This person already has that role.';
  if (target.role === 'SUPER_ADMIN' && isLastActiveSuperAdmin(target, activeSuperAdmins)) {
    return 'This is the last active Super Admin. Make someone else a Super Admin first.';
  }
  return null;
}

export function suspendProblem(actorId: string, target: TeamTarget, activeSuperAdmins: number): string | null {
  if (target.id === actorId) return 'You cannot suspend yourself.';
  if (target.status === 'SUSPENDED') return 'This account is already suspended.';
  if (isLastActiveSuperAdmin(target, activeSuperAdmins)) {
    return 'This is the last active Super Admin. Make someone else a Super Admin first.';
  }
  return null;
}

export function deleteProblem(actorId: string, target: TeamTarget, activeSuperAdmins: number): string | null {
  if (target.id === actorId) return 'You cannot delete yourself.';
  if (isLastActiveSuperAdmin(target, activeSuperAdmins)) {
    return 'This is the last active Super Admin. Make someone else a Super Admin first.';
  }
  return null;
}

export function resetPasswordProblem(actorId: string, target: TeamTarget): string | null {
  if (target.id === actorId) return 'Use Change password for your own account.';
  return null;
}

/**
 * While a temporary password is still in use, only these routes work: who am I, change the password,
 * and sign out. Everything else answers 403 PASSWORD_CHANGE_REQUIRED.
 */
const PASSWORD_GATE_ALLOWED = new Set([
  '/api/platform/me',
  '/api/platform/auth/change-password',
  '/api/platform/auth/logout',
  '/api/platform/auth/logout-all',
]);

export function isAllowedWhilePasswordChangeRequired(url: string | undefined): boolean {
  if (!url) return false;
  let path = url.split('?')[0]!.split('#')[0]!;
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return PASSWORD_GATE_ALLOWED.has(path.toLowerCase());
}
