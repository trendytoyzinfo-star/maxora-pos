/**
 * Pure rules for the P1 admin pages: tickets, feedback, onboarding notes, settings.
 * No database here, so everything is easy to test.
 */

export const TICKET_STATUSES = ['OPEN', 'PENDING', 'RESOLVED'] as const;
export const TICKET_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export const MESSAGE_KINDS = ['REPLY', 'NOTE'] as const;
export const FEEDBACK_TYPES = ['IDEA', 'BUG', 'PRAISE', 'OTHER'] as const;
export const FEEDBACK_STATUSES = ['NEW', 'PLANNED', 'DONE', 'DISMISSED'] as const;
/** Platform roles that may be assigned a ticket. */
export const TICKET_ASSIGNEE_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_AGENT'] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export type MessageKind = (typeof MESSAGE_KINDS)[number];
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

const obj = (b: unknown): Record<string, unknown> =>
  b && typeof b === 'object' ? (b as Record<string, unknown>) : {};
/** One line: collapse white space. */
const line = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
/** Many lines: only trim the ends. */
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
function oneOf<T extends string>(list: readonly T[], v: unknown): T | null {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : null;
}
const optionalId = (v: unknown): string | null => {
  const s = line(v);
  return s === '' ? null : s;
};

// ── Tickets ────────────────────────────────────────────────────────────────

export interface NewTicket {
  restaurantId: string | null;
  subject: string;
  message: string;
  priority: TicketPriority;
}

export function parseNewTicket(body: unknown): Result<NewTicket> {
  const b = obj(body);
  const subject = line(b.subject);
  if (subject.length < 3 || subject.length > 120) return fail('Subject must be 3 to 120 characters.');
  const message = text(b.message);
  if (message.length < 3 || message.length > 4000) return fail('Message must be 3 to 4000 characters.');
  const priority = b.priority === undefined ? 'NORMAL' : oneOf(TICKET_PRIORITIES, b.priority);
  if (!priority) return fail('Priority must be LOW, NORMAL, HIGH or URGENT.');
  return { ok: true, value: { restaurantId: optionalId(b.restaurantId), subject, message, priority } };
}

export interface TicketPatch {
  status?: TicketStatus;
  priority?: TicketPriority;
  /** null = unassign */
  assigneeId?: string | null;
  resolution?: string;
}

export function parseTicketPatch(body: unknown): Result<TicketPatch> {
  const b = obj(body);
  const out: TicketPatch = {};
  if (b.status !== undefined) {
    const s = oneOf(TICKET_STATUSES, b.status);
    if (!s) return fail('Status must be OPEN, PENDING or RESOLVED.');
    out.status = s;
  }
  if (b.priority !== undefined) {
    const p = oneOf(TICKET_PRIORITIES, b.priority);
    if (!p) return fail('Priority must be LOW, NORMAL, HIGH or URGENT.');
    out.priority = p;
  }
  if (b.assigneeId !== undefined) out.assigneeId = optionalId(b.assigneeId);
  if (b.resolution !== undefined) out.resolution = text(b.resolution);
  if (Object.keys(out).length === 0) return fail('Nothing to change.');
  return { ok: true, value: out };
}

/** Closing a ticket needs a short reason, so the history says what was done. */
export function resolveProblem(currentStatus: string, patch: TicketPatch): string | null {
  if (patch.status === 'RESOLVED' && currentStatus !== 'RESOLVED') {
    const r = patch.resolution ?? '';
    if (r.length < 3) return 'Write what was done before resolving (at least 3 characters).';
    if (r.length > 1000) return 'The resolution is too long (1000 characters at most).';
  }
  return null;
}

export function parseMessage(body: unknown): Result<{ kind: MessageKind; body: string }> {
  const b = obj(body);
  const kind = b.kind === undefined ? 'REPLY' : oneOf(MESSAGE_KINDS, b.kind);
  if (!kind) return fail('Kind must be REPLY or NOTE.');
  const t = text(b.body);
  if (t.length < 1 || t.length > 4000) return fail('Message must be 1 to 4000 characters.');
  return { ok: true, value: { kind, body: t } };
}

// ── Feedback ───────────────────────────────────────────────────────────────

export interface NewFeedback {
  restaurantId: string | null;
  type: FeedbackType;
  rating: number | null;
  message: string;
}

export function parseNewFeedback(body: unknown): Result<NewFeedback> {
  const b = obj(body);
  const type = b.type === undefined ? 'IDEA' : oneOf(FEEDBACK_TYPES, b.type);
  if (!type) return fail('Type must be IDEA, BUG, PRAISE or OTHER.');
  let rating: number | null = null;
  if (b.rating !== undefined && b.rating !== null && b.rating !== '') {
    const n = Number(b.rating);
    if (!Number.isInteger(n) || n < 1 || n > 5) return fail('Rating must be a whole number from 1 to 5.');
    rating = n;
  }
  const message = text(b.message);
  if (message.length < 3 || message.length > 2000) return fail('Message must be 3 to 2000 characters.');
  return { ok: true, value: { restaurantId: optionalId(b.restaurantId), type, rating, message } };
}

export function parseFeedbackStatus(body: unknown): Result<FeedbackStatus> {
  const s = oneOf(FEEDBACK_STATUSES, obj(body).status);
  return s ? { ok: true, value: s } : fail('Status must be NEW, PLANNED, DONE or DISMISSED.');
}

// ── Onboarding ─────────────────────────────────────────────────────────────

export const STUCK_AFTER_DAYS = 3;

export interface OnboardingSteps {
  menu: boolean;
  tables: boolean;
  staff: boolean;
  firstOrder: boolean;
}

export const ONBOARDING_STEP_KEYS: Array<keyof OnboardingSteps> = ['menu', 'tables', 'staff', 'firstOrder'];

export function stepsDone(s: OnboardingSteps): number {
  return ONBOARDING_STEP_KEYS.filter((k) => s[k]).length;
}

/** Stuck = not finished and signed up more than STUCK_AFTER_DAYS days ago. */
export function isStuck(steps: OnboardingSteps, createdAt: Date, now: Date = new Date()): boolean {
  if (stepsDone(steps) === ONBOARDING_STEP_KEYS.length) return false;
  return now.getTime() - createdAt.getTime() > STUCK_AFTER_DAYS * 24 * 3600 * 1000;
}

export function parseOnboardingNote(body: unknown): Result<string> {
  const n = text(obj(body).note);
  if (n.length > 1000) return fail('The note is too long (1000 characters at most).');
  return { ok: true, value: n };
}

// ── Owners ─────────────────────────────────────────────────────────────────

export function parseBlock(body: unknown): Result<{ blocked: boolean; reason: string }> {
  const b = obj(body);
  if (typeof b.blocked !== 'boolean') return fail('blocked must be true or false.');
  const reason = line(b.reason);
  if (b.blocked && reason.length < 3) return fail('Write a reason for blocking (at least 3 characters).');
  if (reason.length > 300) return fail('The reason is too long (300 characters at most).');
  return { ok: true, value: { blocked: b.blocked, reason } };
}

// ── Settings ───────────────────────────────────────────────────────────────

export const SETTINGS_GROUPS = ['company', 'defaults', 'email'] as const;
export type SettingsGroup = (typeof SETTINGS_GROUPS)[number];

export interface CompanySettings {
  name: string;
  legalName: string;
  gstin: string;
  address: string;
  phone: string;
  email: string;
}
export interface DefaultSettings {
  trialDays: number;
  currency: string;
  taxRatePercent: number;
}
export interface EmailSettings {
  fromName: string;
  fromEmail: string;
  replyTo: string;
}

export const SETTINGS_DEFAULTS: {
  company: CompanySettings;
  defaults: DefaultSettings;
  email: EmailSettings;
} = {
  company: { name: 'Maxora', legalName: '', gstin: '', address: '', phone: '', email: '' },
  defaults: { trialDays: 14, currency: 'INR', taxRatePercent: 18 },
  email: { fromName: 'Maxora', fromEmail: '', replyTo: '' },
};

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isSettingsGroup(v: unknown): v is SettingsGroup {
  return typeof v === 'string' && (SETTINGS_GROUPS as readonly string[]).includes(v);
}

export function parseSettings(group: SettingsGroup, body: unknown): Result<Record<string, unknown>> {
  const b = obj(body);
  if (group === 'company') {
    const name = line(b.name);
    if (name.length < 1 || name.length > 120) return fail('Company name is required (120 characters at most).');
    const legalName = line(b.legalName);
    if (legalName.length > 160) return fail('Legal name is too long.');
    const gstin = line(b.gstin).toUpperCase();
    if (gstin !== '' && !GSTIN.test(gstin)) return fail('GSTIN is not valid. It has 15 characters, like 27ABCDE1234F1Z5.');
    const address = text(b.address);
    if (address.length > 300) return fail('Address is too long (300 characters at most).');
    const phone = line(b.phone);
    if (phone.length > 20) return fail('Phone number is too long.');
    const email = line(b.email).toLowerCase();
    if (email !== '' && !EMAIL.test(email)) return fail('Company email is not valid.');
    return { ok: true, value: { name, legalName, gstin, address, phone, email } };
  }
  if (group === 'defaults') {
    const trialDays = Number(b.trialDays);
    if (!Number.isInteger(trialDays) || trialDays < 0 || trialDays > 90) return fail('Trial days must be a whole number from 0 to 90.');
    const currency = line(b.currency).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) return fail('Currency must be a 3-letter code like INR.');
    const taxRatePercent = Number(b.taxRatePercent);
    if (!Number.isFinite(taxRatePercent) || taxRatePercent < 0 || taxRatePercent > 40) return fail('Tax rate must be between 0 and 40.');
    return { ok: true, value: { trialDays, currency, taxRatePercent: Math.round(taxRatePercent * 100) / 100 } };
  }
  const fromName = line(b.fromName);
  if (fromName.length < 1 || fromName.length > 80) return fail('Sender name is required (80 characters at most).');
  const fromEmail = line(b.fromEmail).toLowerCase();
  if (fromEmail !== '' && !EMAIL.test(fromEmail)) return fail('Sender email is not valid.');
  const replyTo = line(b.replyTo).toLowerCase();
  if (replyTo !== '' && !EMAIL.test(replyTo)) return fail('Reply-to email is not valid.');
  return { ok: true, value: { fromName, fromEmail, replyTo } };
}

// ── Restaurant side (owners and staff) ─────────────────────────────────────

/** What a restaurant sees instead of the internal status names. */
export const CUSTOMER_STATUS_LABEL: Record<string, string> = {
  OPEN: 'Received',
  PENDING: 'In progress',
  RESOLVED: 'Resolved',
};

/** Most unresolved tickets one person can have at a time (keeps the queue clean). */
export const MAX_OPEN_TICKETS_PER_USER = 10;

/** Owners see every ticket of their restaurant; everyone else sees only their own. */
export function canSeeAllTickets(roleName: string): boolean {
  return roleName === 'OWNER';
}

export function parseCustomerTicket(body: unknown): Result<{ subject: string; message: string }> {
  const b = obj(body);
  const subject = line(b.subject);
  if (subject.length < 3 || subject.length > 120) return fail('Subject must be 3 to 120 characters.');
  const message = text(b.message);
  if (message.length < 3 || message.length > 4000) return fail('Please describe the problem (3 to 4000 characters).');
  return { ok: true, value: { subject, message } };
}

export function parseCustomerMessage(body: unknown): Result<string> {
  const t = text(obj(body).body);
  if (t.length < 1 || t.length > 2000) return fail('Message must be 1 to 2000 characters.');
  return { ok: true, value: t };
}

export function parseCustomerFeedback(body: unknown): Result<{ type: FeedbackType; rating: number | null; message: string }> {
  const r = parseNewFeedback(body);
  if (!r.ok) return r;
  return { ok: true, value: { type: r.value.type, rating: r.value.rating, message: r.value.message } };
}

export function parseFeedbackReply(body: unknown): Result<string> {
  const t = text(obj(body).reply);
  if (t.length < 1 || t.length > 2000) return fail('Reply must be 1 to 2000 characters.');
  return { ok: true, value: t };
}
