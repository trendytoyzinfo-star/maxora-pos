import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PLATFORM_ROLES_KEY } from './platform-roles.decorator';
import { ANNOUNCEMENT_ROLES, PlatformAnnouncementsController } from './platform-announcements.controller';
import { PlatformAnnouncementsService } from './platform-announcements.service';
import { RestaurantAnnouncementsService } from './restaurant-announcements.service';
import {
  assertPublishable,
  audienceSize,
  bySeverity,
  canDelete,
  canEdit,
  canExpire,
  canPublish,
  deriveStatus,
  isDismissible,
  isVisibleTo,
  parseAnnouncement,
  parseExpireReason,
} from './announcement-rules';

const now = new Date('2026-12-10T10:00:00Z');
const at = (h: number) => new Date(now.getTime() + h * 3600_000);
const base = { title: 'Maintenance tonight', message: 'x', body: 'We will be down for 10 minutes at 2 AM.' };

describe('parseAnnouncement', () => {
  it('accepts a simple announcement for everyone', () => {
    const a = parseAnnouncement({ title: base.title, body: base.body });
    expect(a).toMatchObject({ severity: 'INFO', audience: 'ALL', planIds: [], restaurantIds: [], startsAt: null, endsAt: null });
  });

  it('needs a title and a message of sensible length', () => {
    expect(() => parseAnnouncement({ title: 'ab', body: 'ok' })).toThrow(/title/);
    expect(() => parseAnnouncement({ title: base.title, body: '' })).toThrow(/message/);
    expect(() => parseAnnouncement({ title: base.title, body: 'x'.repeat(1001) })).toThrow(/message/);
  });

  it('needs the chosen plans or restaurants for those audiences, and drops them for ALL', () => {
    expect(() => parseAnnouncement({ ...base, audience: 'PLAN', planIds: [] })).toThrow(/plan/);
    expect(() => parseAnnouncement({ ...base, audience: 'RESTAURANTS' })).toThrow();
    expect(parseAnnouncement({ ...base, audience: 'PLAN', planIds: ['p1', 'p1', ' p2 '] }).planIds).toEqual(['p1', 'p2']);
    expect(parseAnnouncement({ ...base, audience: 'ALL', planIds: ['p1'] }).planIds).toEqual([]);
  });

  it('rejects unknown types and a bad time window', () => {
    expect(() => parseAnnouncement({ ...base, severity: 'LOUD' })).toThrow(/severity/);
    expect(() => parseAnnouncement({ ...base, audience: 'EVERYONE' })).toThrow(/audience/);
    expect(() => parseAnnouncement({ ...base, startsAt: 'nope' })).toThrow(/valid date/);
    expect(() => parseAnnouncement({ ...base, startsAt: at(5).toISOString(), endsAt: at(2).toISOString() })).toThrow(/after the start/);
  });
});

describe('deriveStatus', () => {
  const pub = (o: object) => ({ status: 'PUBLISHED' as const, startsAt: null, endsAt: null, expiredAt: null, ...o });
  it('is DRAFT until published', () => {
    expect(deriveStatus({ status: 'DRAFT', startsAt: null, endsAt: null, expiredAt: null }, now)).toBe('DRAFT');
  });
  it('is SCHEDULED before the start, LIVE inside the window, EXPIRED after it', () => {
    expect(deriveStatus(pub({ startsAt: at(2) }), now)).toBe('SCHEDULED');
    expect(deriveStatus(pub({ startsAt: at(-2), endsAt: at(2) }), now)).toBe('LIVE');
    expect(deriveStatus(pub({ startsAt: at(-5), endsAt: at(-1) }), now)).toBe('EXPIRED');
    expect(deriveStatus(pub({}), now)).toBe('LIVE');
  });
  it('is EXPIRED once someone expired it by hand', () => {
    expect(deriveStatus(pub({ expiredAt: at(-1) }), now)).toBe('EXPIRED');
  });
});

describe('what can be done in each status', () => {
  it('follows the PRD', () => {
    expect(canEdit('LIVE')).toBe(true);
    expect(canEdit('EXPIRED')).toBe(false);
    expect(canPublish('DRAFT')).toBe(true);
    expect(canPublish('LIVE')).toBe(false);
    expect(canExpire('LIVE')).toBe(true);
    expect(canExpire('SCHEDULED')).toBe(true);
    expect(canExpire('DRAFT')).toBe(false);
    expect(canDelete('DRAFT')).toBe(true);
    expect(canDelete('LIVE')).toBe(false);
  });
  it('will not publish something that has already ended', () => {
    expect(() => assertPublishable({ endsAt: at(-1) }, now)).toThrow(/past/);
    expect(() => assertPublishable({ endsAt: at(1) }, now)).not.toThrow();
    expect(() => assertPublishable({ endsAt: null }, now)).not.toThrow();
  });
  it('does not let a critical notice be closed', () => {
    expect(isDismissible('CRITICAL')).toBe(false);
    expect(isDismissible('INFO')).toBe(true);
    expect(isDismissible('WARNING')).toBe(true);
  });
  it('reads an optional expire reason', () => {
    expect(parseExpireReason({})).toBeNull();
    expect(parseExpireReason({ reason: ' fixed early ' })).toBe('fixed early');
    expect(() => parseExpireReason({ reason: 'x'.repeat(301) })).toThrow();
  });
});

describe('audience', () => {
  const aud = (o: object) => ({ audience: 'ALL', planIds: [], restaurantIds: [], ...o });
  it('decides who sees an announcement', () => {
    expect(isVisibleTo(aud({}), { id: 'r1', planId: null })).toBe(true);
    expect(isVisibleTo(aud({ audience: 'PLAN', planIds: ['pro'] }), { id: 'r1', planId: 'pro' })).toBe(true);
    expect(isVisibleTo(aud({ audience: 'PLAN', planIds: ['pro'] }), { id: 'r1', planId: 'starter' })).toBe(false);
    expect(isVisibleTo(aud({ audience: 'PLAN', planIds: ['pro'] }), { id: 'r1', planId: null })).toBe(false);
    expect(isVisibleTo(aud({ audience: 'RESTAURANTS', restaurantIds: ['r1'] }), { id: 'r1', planId: null })).toBe(true);
    expect(isVisibleTo(aud({ audience: 'RESTAURANTS', restaurantIds: ['r1'] }), { id: 'r2', planId: null })).toBe(false);
  });
  it('counts how many restaurants it reaches', () => {
    const totals = { all: 40, byPlan: { pro: 12, starter: 20 } };
    expect(audienceSize(aud({}), totals)).toBe(40);
    expect(audienceSize(aud({ audience: 'PLAN', planIds: ['pro', 'starter', 'gone'] }), totals)).toBe(32);
    expect(audienceSize(aud({ audience: 'RESTAURANTS', restaurantIds: ['a', 'b'] }), totals)).toBe(2);
  });
  it('shows critical first', () => {
    const sorted = [{ severity: 'INFO' }, { severity: 'CRITICAL' }, { severity: 'WARNING' }].sort(bySeverity);
    expect(sorted.map((s) => s.severity)).toEqual(['CRITICAL', 'WARNING', 'INFO']);
  });
});

// ── Services, with a scripted database ─────────────────────────────────────

function harness() {
  const query = jest.fn();
  const exec = jest.fn().mockResolvedValue(1);
  const prisma: any = { $queryRawUnsafe: query, $executeRawUnsafe: exec };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  return { prisma, query, exec, audit, svc: new PlatformAnnouncementsService(prisma, audit as any) };
}
const row = (o: object = {}) => ({
  id: 'a1', title: 'T', body: 'B', severity: 'INFO', audience: 'ALL', planIds: [], restaurantIds: [],
  status: 'DRAFT', startsAt: null, endsAt: null, publishedAt: null, expiredAt: null,
  createdAt: now, updatedAt: now, createdByName: 'Sam', ...o,
});
const TOTALS = [{ planId: 'pro', n: 5 }, { planId: null, n: 2 }];

describe('PlatformAnnouncementsService', () => {
  it('creates a draft and audits it', async () => {
    const h = harness();
    h.query.mockResolvedValueOnce([row()]).mockResolvedValueOnce(TOTALS); // get() after insert
    await h.svc.create({ title: 'Maintenance tonight', body: 'Down at 2 AM' }, 'a1', '1.1.1.1');
    expect(String(h.exec.mock.calls[0]![0])).toContain('INSERT INTO platform_announcements');
    expect(h.audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'ANNOUNCEMENT_CREATE', actorId: 'a1' }));
  });

  it('rejects a plan that does not exist', async () => {
    const h = harness();
    h.query.mockResolvedValueOnce([{ id: 'pro' }]); // only 1 of 2 found
    await expect(h.svc.create({ ...base, audience: 'PLAN', planIds: ['pro', 'ghost'] }, 'a1')).rejects.toThrow(/plans does not exist/);
    expect(h.exec).not.toHaveBeenCalled();
  });

  it('counts the restaurants an announcement reaches', async () => {
    const h = harness();
    h.query.mockResolvedValueOnce([row({ audience: 'PLAN', planIds: ['pro'] })]).mockResolvedValueOnce(TOTALS);
    const a = await h.svc.get('a1', now);
    expect(a.audienceCount).toBe(5);
    expect(a.displayStatus).toBe('DRAFT');
  });

  it('publishes a draft, audits it and starts it now when there is no start time', async () => {
    const h = harness();
    h.query
      .mockResolvedValueOnce([row()]).mockResolvedValueOnce(TOTALS) // get before
      .mockResolvedValueOnce([row({ status: 'PUBLISHED', startsAt: now })]).mockResolvedValueOnce(TOTALS); // get after
    await h.svc.publish('a1', 'a1', undefined, now);
    expect(String(h.exec.mock.calls[0]![0])).toContain(`COALESCE("startsAt", NOW())`);
    expect(h.audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'ANNOUNCEMENT_PUBLISH', after: expect.objectContaining({ reaches: 7 }) }));
  });

  it('will not publish an already-published or already-ended announcement', async () => {
    const h = harness();
    h.query.mockResolvedValueOnce([row({ status: 'PUBLISHED' })]).mockResolvedValueOnce(TOTALS);
    await expect(h.svc.publish('a1', 'a1', undefined, now)).rejects.toThrow(/Only a draft/);
    const h2 = harness();
    h2.query.mockResolvedValueOnce([row({ endsAt: at(-1) })]).mockResolvedValueOnce(TOTALS);
    await expect(h2.svc.publish('a1', 'a1', undefined, now)).rejects.toThrow(/past/);
    expect(h.exec).not.toHaveBeenCalled();
    expect(h2.exec).not.toHaveBeenCalled();
  });

  it('refuses to edit an expired announcement', async () => {
    const h = harness();
    h.query.mockResolvedValueOnce([row({ status: 'PUBLISHED', expiredAt: at(-1) })]).mockResolvedValueOnce(TOTALS);
    await expect(h.svc.update('a1', base, 'a1')).rejects.toThrow(/expired/);
    expect(h.exec).not.toHaveBeenCalled();
  });

  it('shows an edited live announcement to people who closed the old one', async () => {
    const h = harness();
    const live = row({ status: 'PUBLISHED', startsAt: at(-1) });
    h.query.mockResolvedValueOnce([live]).mockResolvedValueOnce(TOTALS).mockResolvedValueOnce([live]).mockResolvedValueOnce(TOTALS);
    await h.svc.update('a1', { title: 'Updated title', body: 'New text' }, 'a1');
    const sql = h.exec.mock.calls.map((c) => String(c[0]));
    expect(sql.some((s) => s.includes('UPDATE platform_announcements'))).toBe(true);
    expect(sql.some((s) => s.includes('DELETE FROM platform_announcement_dismissals'))).toBe(true);
    expect(h.audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'ANNOUNCEMENT_UPDATE', before: expect.any(Object), after: expect.any(Object) }));
  });

  it('expires a live announcement with a reason and audits it', async () => {
    const h = harness();
    const live = row({ status: 'PUBLISHED', startsAt: at(-1) });
    h.query.mockResolvedValueOnce([live]).mockResolvedValueOnce(TOTALS).mockResolvedValueOnce([live]).mockResolvedValueOnce(TOTALS);
    await h.svc.expire('a1', { reason: 'Maintenance finished early' }, 'a1');
    expect(String(h.exec.mock.calls[0]![0])).toContain(`"expiredAt"=NOW()`);
    expect(h.audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'ANNOUNCEMENT_EXPIRE', after: { status: 'EXPIRED', reason: 'Maintenance finished early' } }));
  });

  it('only deletes drafts', async () => {
    const h = harness();
    h.query.mockResolvedValueOnce([row({ status: 'PUBLISHED', startsAt: at(-1) })]).mockResolvedValueOnce(TOTALS);
    await expect(h.svc.remove('a1', 'a1')).rejects.toThrow(/Only a draft/);
    const h2 = harness();
    h2.query.mockResolvedValueOnce([row()]).mockResolvedValueOnce(TOTALS);
    await h2.svc.remove('a1', 'a1');
    expect(h2.audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'ANNOUNCEMENT_DELETE' }));
  });

  it('says not found for an unknown id and rejects an unknown status filter', async () => {
    const h = harness();
    h.query.mockResolvedValueOnce([]).mockResolvedValueOnce(TOTALS);
    await expect(h.svc.get('nope')).rejects.toThrow(NotFoundException);
    await expect(h.svc.list('WEIRD')).rejects.toThrow(BadRequestException);
  });

  it('counts each status and filters the list', async () => {
    const h = harness();
    h.query
      .mockResolvedValueOnce([row({ id: 'd' }), row({ id: 'l', status: 'PUBLISHED', startsAt: at(-1) }), row({ id: 'e', status: 'PUBLISHED', expiredAt: at(-1) })])
      .mockResolvedValueOnce(TOTALS);
    const res = await h.svc.list('LIVE', now);
    expect(res.counts).toEqual({ DRAFT: 1, SCHEDULED: 0, LIVE: 1, EXPIRED: 1 });
    expect(res.data.map((a) => a.id)).toEqual(['l']);
  });
});

describe('RestaurantAnnouncementsService', () => {
  const user = { id: 'u1', restaurantId: 'r1' } as any;
  const live = (o: object) => ({ id: 'a', title: 'T', body: 'B', severity: 'INFO', audience: 'ALL', planIds: [], restaurantIds: [], startsAt: now, ...o });
  const make = () => {
    const query = jest.fn();
    const exec = jest.fn().mockResolvedValue(1);
    return { query, exec, svc: new RestaurantAnnouncementsService({ $queryRawUnsafe: query, $executeRawUnsafe: exec } as any) };
  };

  it('returns only what this restaurant should see, critical first, and marks critical as not closable', async () => {
    const h = make();
    h.query
      .mockResolvedValueOnce([{ id: 'r1', planId: 'pro' }])
      .mockResolvedValueOnce([
        live({ id: 'info' }),
        live({ id: 'crit', severity: 'CRITICAL' }),
        live({ id: 'other-plan', audience: 'PLAN', planIds: ['starter'] }),
        live({ id: 'my-plan', audience: 'PLAN', planIds: ['pro'] }),
        live({ id: 'other-rest', audience: 'RESTAURANTS', restaurantIds: ['r9'] }),
      ]);
    const res = await h.svc.active(user);
    expect(res.items.map((i) => i.id)).toEqual(['crit', 'info', 'my-plan']);
    expect(res.items[0]!.dismissible).toBe(false);
    expect(res.items[1]!.dismissible).toBe(true);
  });

  it('uses the database clock and skips what this user already closed', async () => {
    const h = make();
    h.query.mockResolvedValueOnce([{ id: 'r1', planId: null }]).mockResolvedValueOnce([]);
    await h.svc.active(user);
    const sql = String(h.query.mock.calls[1]![0]);
    expect(sql).toContain('NOW()');
    expect(sql).toContain('platform_announcement_dismissals');
    expect(h.query.mock.calls[1]![1]).toBe('u1');
  });

  it('lets a user close a normal banner, once', async () => {
    const h = make();
    h.query.mockResolvedValueOnce([{ id: 'r1', planId: null }]).mockResolvedValueOnce([live({})]);
    await h.svc.dismiss(user, 'a');
    expect(String(h.exec.mock.calls[0]![0])).toContain('ON CONFLICT DO NOTHING');
  });

  it('will not close a critical banner or one meant for another restaurant', async () => {
    const h = make();
    h.query.mockResolvedValueOnce([{ id: 'r1', planId: null }]).mockResolvedValueOnce([live({ severity: 'CRITICAL' })]);
    await expect(h.svc.dismiss(user, 'a')).rejects.toThrow(/cannot be closed/);
    const h2 = make();
    h2.query.mockResolvedValueOnce([{ id: 'r1', planId: null }]).mockResolvedValueOnce([live({ audience: 'RESTAURANTS', restaurantIds: ['r9'] })]);
    await expect(h2.svc.dismiss(user, 'a')).rejects.toThrow(NotFoundException);
    expect(h.exec).not.toHaveBeenCalled();
    expect(h2.exec).not.toHaveBeenCalled();
  });
});

describe('announcement routes', () => {
  const rolesOf = (m: string) => Reflect.getMetadata(PLATFORM_ROLES_KEY, (PlatformAnnouncementsController.prototype as any)[m]) as string[];
  it('are for Super Admin and Platform Admin only, on every route', () => {
    expect([...ANNOUNCEMENT_ROLES]).toEqual(['SUPER_ADMIN', 'PLATFORM_ADMIN']);
    for (const m of ['list', 'options', 'get', 'create', 'update', 'publish', 'expire', 'remove']) {
      expect(rolesOf(m)).toEqual(['SUPER_ADMIN', 'PLATFORM_ADMIN']);
    }
  });
});
