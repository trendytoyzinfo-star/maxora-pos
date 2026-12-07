import { bandFor, scoreRestaurant, type HealthFacts } from './health-rules';

const NOW = new Date('2026-12-09T10:00:00Z');
const old = new Date('2026-06-01T00:00:00Z');
const base: HealthFacts = {
  status: 'ACTIVE',
  billingStatus: 'CURRENT',
  trialEndsAt: null,
  createdAt: old,
  orders7: 40,
  ordersPrev7: 40,
  openTickets: 0,
  urgentTickets: 0,
  ownerBlocked: false,
};

describe('scoreRestaurant', () => {
  it('a busy, clean restaurant scores 100 and is Healthy', () => {
    const r = scoreRestaurant(base, NOW);
    expect(r.score).toBe(100);
    expect(r.band).toBe('HEALTHY');
    expect(r.reasons).toEqual([]);
  });
  it('no orders for an older restaurant costs 40', () => {
    expect(scoreRestaurant({ ...base, orders7: 0, ordersPrev7: 0 }, NOW).score).toBe(60);
  });
  it('a restaurant that joined this week is only lightly marked for no orders', () => {
    const r = scoreRestaurant({ ...base, orders7: 0, ordersPrev7: 0, createdAt: new Date('2026-12-08T00:00:00Z') }, NOW);
    expect(r.score).toBe(90);
    expect(r.band).toBe('HEALTHY');
  });
  it('low order counts step down', () => {
    expect(scoreRestaurant({ ...base, orders7: 5, ordersPrev7: 5 }, NOW).score).toBe(80);
    expect(scoreRestaurant({ ...base, orders7: 20, ordersPrev7: 20 }, NOW).score).toBe(90);
  });
  it('a fall of half or more is marked', () => {
    expect(scoreRestaurant({ ...base, orders7: 20, ordersPrev7: 50 }, NOW).score).toBe(75);
    expect(scoreRestaurant({ ...base, orders7: 32, ordersPrev7: 50 }, NOW).score).toBe(100);
  });
  it('tickets cost 5 each up to 15, urgent adds 10', () => {
    expect(scoreRestaurant({ ...base, openTickets: 2 }, NOW).score).toBe(90);
    expect(scoreRestaurant({ ...base, openTickets: 6 }, NOW).score).toBe(85);
    expect(scoreRestaurant({ ...base, openTickets: 1, urgentTickets: 1 }, NOW).score).toBe(85);
  });
  it('billing, trial and blocked owner', () => {
    expect(scoreRestaurant({ ...base, billingStatus: 'OVERDUE' }, NOW).score).toBe(85);
    expect(scoreRestaurant({ ...base, billingStatus: 'GRACE' }, NOW).score).toBe(90);
    expect(scoreRestaurant({ ...base, status: 'TRIAL', trialEndsAt: new Date('2026-12-01') }, NOW).score).toBe(85);
    expect(scoreRestaurant({ ...base, status: 'TRIAL', trialEndsAt: new Date('2026-12-20') }, NOW).score).toBe(100);
    expect(scoreRestaurant({ ...base, ownerBlocked: true }, NOW).score).toBe(80);
  });
  it('suspended with no orders is At risk and never below 0', () => {
    const r = scoreRestaurant(
      { ...base, status: 'SUSPENDED', orders7: 0, ordersPrev7: 0, billingStatus: 'OVERDUE', ownerBlocked: true, openTickets: 3, urgentTickets: 1 },
      NOW,
    );
    expect(r.score).toBe(0);
    expect(r.band).toBe('AT_RISK');
  });
});

describe('bandFor', () => {
  it('has clear edges', () => {
    expect(bandFor(75)).toBe('HEALTHY');
    expect(bandFor(74)).toBe('WATCH');
    expect(bandFor(50)).toBe('WATCH');
    expect(bandFor(49)).toBe('AT_RISK');
  });
});
