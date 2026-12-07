import 'reflect-metadata';
import { PLATFORM_ROLES_KEY } from './platform-roles.decorator';
import { PlatformGrowthController } from './platform-growth.controller';
import { PlatformTicketsController, TICKET_ROLES } from './platform-tickets.controller';
import { PlatformSettingsController } from './platform-settings.controller';
import {
  isStuck,
  parseBlock,
  parseCustomerFeedback,
  parseCustomerMessage,
  parseCustomerTicket,
  parseFeedbackReply,
  canSeeAllTickets,
  CUSTOMER_STATUS_LABEL,
  parseFeedbackStatus,
  parseMessage,
  parseNewFeedback,
  parseNewTicket,
  parseOnboardingNote,
  parseSettings,
  parseTicketPatch,
  resolveProblem,
  stepsDone,
} from './p1-rules';

describe('tickets', () => {
  it('cleans a new ticket and defaults the priority', () => {
    const r = parseNewTicket({ subject: '  Printer   offline ', message: ' Not printing KOT ', restaurantId: ' r1 ' });
    expect(r).toEqual({ ok: true, value: { restaurantId: 'r1', subject: 'Printer offline', message: 'Not printing KOT', priority: 'NORMAL' } });
  });
  it('rejects short subjects, empty messages and bad priority', () => {
    expect(parseNewTicket({ subject: 'ab', message: 'hello' }).ok).toBe(false);
    expect(parseNewTicket({ subject: 'Printer', message: '' }).ok).toBe(false);
    expect(parseNewTicket({ subject: 'Printer', message: 'hello', priority: 'NOW' }).ok).toBe(false);
  });
  it('needs something to change', () => {
    expect(parseTicketPatch({}).ok).toBe(false);
    expect(parseTicketPatch({ status: 'DONE' }).ok).toBe(false);
    expect(parseTicketPatch({ assigneeId: '' })).toEqual({ ok: true, value: { assigneeId: null } });
  });
  it('wants a reason before resolving, once', () => {
    expect(resolveProblem('OPEN', { status: 'RESOLVED' })).not.toBeNull();
    expect(resolveProblem('OPEN', { status: 'RESOLVED', resolution: 'ok' })).not.toBeNull();
    expect(resolveProblem('OPEN', { status: 'RESOLVED', resolution: 'Replaced paper roll' })).toBeNull();
    expect(resolveProblem('RESOLVED', { status: 'RESOLVED' })).toBeNull();
    expect(resolveProblem('OPEN', { priority: 'HIGH' })).toBeNull();
  });
  it('checks messages', () => {
    expect(parseMessage({ body: 'Called the owner' })).toEqual({ ok: true, value: { kind: 'REPLY', body: 'Called the owner' } });
    expect(parseMessage({ kind: 'NOTE', body: 'x' }).ok).toBe(true);
    expect(parseMessage({ kind: 'SMS', body: 'x' }).ok).toBe(false);
    expect(parseMessage({ body: '   ' }).ok).toBe(false);
  });
});

describe('feedback', () => {
  it('accepts a rating from 1 to 5 or none', () => {
    expect(parseNewFeedback({ message: 'Great app', rating: 5 }).ok).toBe(true);
    expect(parseNewFeedback({ message: 'Great app' })).toMatchObject({ ok: true, value: { rating: null, type: 'IDEA' } });
    expect(parseNewFeedback({ message: 'Great app', rating: 6 }).ok).toBe(false);
    expect(parseNewFeedback({ message: 'Great app', rating: 2.5 }).ok).toBe(false);
    expect(parseNewFeedback({ message: 'hi', type: 'RANT' }).ok).toBe(false);
  });
  it('checks the status', () => {
    expect(parseFeedbackStatus({ status: 'PLANNED' }).ok).toBe(true);
    expect(parseFeedbackStatus({ status: 'LATER' }).ok).toBe(false);
  });
});

describe('onboarding', () => {
  const none = { menu: false, tables: false, staff: false, firstOrder: false };
  const all = { menu: true, tables: true, staff: true, firstOrder: true };
  const day = 24 * 3600 * 1000;
  const now = new Date('2026-12-06T10:00:00Z');
  it('counts finished steps', () => {
    expect(stepsDone(none)).toBe(0);
    expect(stepsDone({ ...none, menu: true, tables: true })).toBe(2);
    expect(stepsDone(all)).toBe(4);
  });
  it('is stuck only when unfinished and older than 3 days', () => {
    expect(isStuck(none, new Date(now.getTime() - 2 * day), now)).toBe(false);
    expect(isStuck(none, new Date(now.getTime() - 4 * day), now)).toBe(true);
    expect(isStuck(all, new Date(now.getTime() - 40 * day), now)).toBe(false);
  });
  it('limits the note length', () => {
    expect(parseOnboardingNote({ note: ' called ' })).toEqual({ ok: true, value: 'called' });
    expect(parseOnboardingNote({ note: 'x'.repeat(1001) }).ok).toBe(false);
  });
});

describe('owner block', () => {
  it('needs a reason to block, not to unblock', () => {
    expect(parseBlock({ blocked: true }).ok).toBe(false);
    expect(parseBlock({ blocked: true, reason: 'Chargeback' }).ok).toBe(true);
    expect(parseBlock({ blocked: false }).ok).toBe(true);
    expect(parseBlock({ blocked: 'yes' }).ok).toBe(false);
  });
});

describe('settings', () => {
  it('validates GSTIN and normalises case', () => {
    const ok = parseSettings('company', { name: 'Maxora', gstin: '27abcde1234f1z5', email: 'A@B.com' });
    expect(ok).toMatchObject({ ok: true, value: { gstin: '27ABCDE1234F1Z5', email: 'a@b.com' } });
    expect(parseSettings('company', { name: 'Maxora', gstin: '123' }).ok).toBe(false);
    expect(parseSettings('company', { name: '' }).ok).toBe(false);
    expect(parseSettings('company', { name: 'M', email: 'nope' }).ok).toBe(false);
  });
  it('limits defaults', () => {
    expect(parseSettings('defaults', { trialDays: 14, currency: 'inr', taxRatePercent: 18 })).toMatchObject({
      ok: true, value: { currency: 'INR' },
    });
    expect(parseSettings('defaults', { trialDays: 120, currency: 'INR', taxRatePercent: 18 }).ok).toBe(false);
    expect(parseSettings('defaults', { trialDays: 14, currency: 'RUPEE', taxRatePercent: 18 }).ok).toBe(false);
    expect(parseSettings('defaults', { trialDays: 14, currency: 'INR', taxRatePercent: 99 }).ok).toBe(false);
  });
  it('checks email sender', () => {
    expect(parseSettings('email', { fromName: 'Maxora', fromEmail: 'hi@maxora.in' }).ok).toBe(true);
    expect(parseSettings('email', { fromName: '', fromEmail: '' }).ok).toBe(false);
    expect(parseSettings('email', { fromName: 'M', fromEmail: 'bad' }).ok).toBe(false);
  });
});

describe('who may do what', () => {
  const roles = (cls: object, method: string) =>
    Reflect.getMetadata(PLATFORM_ROLES_KEY, (cls as { prototype: object }).prototype[method as never]) as string[];
  it('keeps Analyst and Billing Manager out of owners, signups, onboarding and tickets', () => {
    for (const m of ['owners', 'signups', 'onboarding', 'note']) {
      const r = roles(PlatformGrowthController, m);
      expect(r).not.toContain('ANALYST');
      expect(r).not.toContain('BILLING_MANAGER');
      expect(r).toContain('SUPPORT_AGENT');
    }
    expect(TICKET_ROLES).not.toContain('ANALYST' as never);
    const cls = Reflect.getMetadata(PLATFORM_ROLES_KEY, PlatformTicketsController) as string[];
    expect(cls).toEqual([...TICKET_ROLES]);
  });
  it('lets only admins block owners and only the Super Admin save settings', () => {
    expect(roles(PlatformGrowthController, 'block')).toEqual(['SUPER_ADMIN', 'PLATFORM_ADMIN']);
    expect(roles(PlatformSettingsController, 'update')).toEqual(['SUPER_ADMIN']);
    expect(roles(PlatformSettingsController, 'all')).toEqual(['SUPER_ADMIN', 'PLATFORM_ADMIN']);
  });
});

describe('restaurant side', () => {
  it('only the owner sees every ticket of the restaurant', () => {
    expect(canSeeAllTickets('OWNER')).toBe(true);
    expect(canSeeAllTickets('CASHIER')).toBe(false);
    expect(canSeeAllTickets('MANAGER')).toBe(false);
  });
  it('shows plain status names to the restaurant', () => {
    expect(CUSTOMER_STATUS_LABEL.OPEN).toBe('Received');
    expect(CUSTOMER_STATUS_LABEL.PENDING).toBe('In progress');
    expect(CUSTOMER_STATUS_LABEL.RESOLVED).toBe('Resolved');
  });
  it('checks a ticket from the restaurant', () => {
    expect(parseCustomerTicket({ subject: ' Printer  off ', message: 'not printing' })).toEqual({ ok: true, value: { subject: 'Printer off', message: 'not printing' } });
    expect(parseCustomerTicket({ subject: 'ab', message: 'not printing' }).ok).toBe(false);
    expect(parseCustomerTicket({ subject: 'Printer', message: '' }).ok).toBe(false);
  });
  it('checks messages, feedback and replies', () => {
    expect(parseCustomerMessage({ body: 'still broken' })).toEqual({ ok: true, value: 'still broken' });
    expect(parseCustomerMessage({ body: ' ' }).ok).toBe(false);
    expect(parseCustomerFeedback({ message: 'Love it', rating: 5, restaurantId: 'someone-else' })).toEqual({ ok: true, value: { type: 'IDEA', rating: 5, message: 'Love it' } });
    expect(parseFeedbackReply({ reply: 'Thanks!' })).toEqual({ ok: true, value: 'Thanks!' });
    expect(parseFeedbackReply({ reply: '' }).ok).toBe(false);
  });
});
