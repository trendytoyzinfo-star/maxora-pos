import {
  isSameSalesDay,
  pointsKey,
  reopenBlockReason,
  salesDayStart,
  tzOffsetMs,
  type ReopenFacts,
} from './reopen-rules';

const IST = 'Asia/Kolkata';
const at = (iso: string) => new Date(iso);

describe('tzOffsetMs', () => {
  it('is +5:30 for India', () => {
    expect(tzOffsetMs(at('2026-12-05T10:00:00Z'), IST)).toBe(19_800_000);
  });
});

describe('salesDayStart (day starts 03:00)', () => {
  it('after 03:00 the day began today at 03:00 local', () => {
    // 2026-12-05 12:00 IST = 06:30Z; day began 2026-12-05 03:00 IST = 2026-12-04 21:30Z
    expect(salesDayStart(at('2026-12-05T06:30:00Z'), IST, 180).toISOString()).toBe('2026-12-04T21:30:00.000Z');
  });
  it('before 03:00 the day began yesterday at 03:00 local', () => {
    // 2026-12-05 01:00 IST = 2026-12-04 19:30Z; day began 2026-12-04 03:00 IST = 2026-12-03 21:30Z
    expect(salesDayStart(at('2026-12-04T19:30:00Z'), IST, 180).toISOString()).toBe('2026-12-03T21:30:00.000Z');
  });
  it('midnight start behaves like a calendar day', () => {
    expect(salesDayStart(at('2026-12-05T06:30:00Z'), IST, 0).toISOString()).toBe('2026-12-04T18:30:00.000Z');
  });
});

describe('isSameSalesDay', () => {
  it('a 23:30 sale can still be reopened at 01:00 the next morning', () => {
    const billed = at('2026-12-04T18:00:00Z'); // 23:30 IST on the 4th
    const now = at('2026-12-04T19:30:00Z'); // 01:00 IST on the 5th
    expect(isSameSalesDay(billed, now, IST, 180)).toBe(true);
  });
  it('is locked once 03:00 has passed', () => {
    const billed = at('2026-12-04T18:00:00Z');
    const now = at('2026-12-04T22:00:00Z'); // 03:30 IST on the 5th
    expect(isSameSalesDay(billed, now, IST, 180)).toBe(false);
  });
});

const ok: ReopenFacts = {
  status: 'PAID',
  billedAt: at('2026-12-05T05:00:00Z'),
  now: at('2026-12-05T06:00:00Z'),
  timezone: IST,
  salesDayStartMinutes: 180,
  refundCount: 0,
  gatewayPaidCount: 0,
  closedSincePaid: false,
  hasFiscalRecord: false,
  paidReferralReward: false,
};

describe('reopenBlockReason', () => {
  it('allows a normal same-day paid bill', () => {
    expect(reopenBlockReason(ok)).toBeNull();
  });
  it.each([
    [{ status: 'OPEN' }, /Only a paid bill/],
    [{ billedAt: null }, /no payment time/],
    [{ now: at('2026-12-05T23:00:00Z') }, /trading day/],
    [{ closedSincePaid: true }, /drawer was closed/],
    [{ refundCount: 1 }, /refund/i],
    [{ gatewayPaidCount: 1 }, /online/i],
    [{ hasFiscalRecord: true }, /VERI\*FACTU/],
    [{ paidReferralReward: true }, /referral/],
  ])('blocks %j', (patch, re) => {
    expect(reopenBlockReason({ ...ok, ...(patch as object) })).toMatch(re as RegExp);
  });
});

describe('pointsKey', () => {
  it('keeps the original key for the first payment and numbers later ones', () => {
    expect(pointsKey('earn', 'o1', 0)).toBe('earn:o1');
    expect(pointsKey('earn', 'o1', 2)).toBe('earn:o1:r2');
    expect(pointsKey('redeem', 'o1', 1)).toBe('redeem:o1:r1');
  });
});
