import { extendedTrialEnd, parseExtendTrial, searchTerm } from './control-centre-rules';

describe('parseExtendTrial', () => {
  it('accepts days and a reason', () => {
    expect(parseExtendTrial({ days: 7, reason: ' Needs more time ' })).toEqual({ days: 7, reason: 'Needs more time' });
  });
  it('refuses bad days and a missing reason', () => {
    expect(() => parseExtendTrial({ days: 0, reason: 'valid reason' })).toThrow(/Days/);
    expect(() => parseExtendTrial({ days: 61, reason: 'valid reason' })).toThrow(/Days/);
    expect(() => parseExtendTrial({ days: 2.5, reason: 'valid reason' })).toThrow(/Days/);
    expect(() => parseExtendTrial({ days: 5, reason: 'no' })).toThrow(/reason/);
  });
});

describe('extendedTrialEnd', () => {
  const now = new Date('2026-12-09T00:00:00Z');
  it('adds to the end date when the trial is still running', () => {
    expect(extendedTrialEnd(new Date('2026-12-12T00:00:00Z'), now, 7).toISOString()).toBe('2026-12-19T00:00:00.000Z');
  });
  it('counts from today when it already ended or was never set', () => {
    expect(extendedTrialEnd(new Date('2026-12-01T00:00:00Z'), now, 7).toISOString()).toBe('2026-12-16T00:00:00.000Z');
    expect(extendedTrialEnd(null, now, 3).toISOString()).toBe('2026-12-12T00:00:00.000Z');
  });
});

describe('searchTerm', () => {
  it('needs 2 characters and escapes LIKE symbols', () => {
    expect(searchTerm('a')).toBeNull();
    expect(searchTerm(undefined)).toBeNull();
    expect(searchTerm('  100%_off ')).toBe('100\\%\\_off');
  });
});
