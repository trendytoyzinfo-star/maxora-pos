import { healthTaskTitle, parseNewTask, parseTaskPatch } from './ops-task-rules';

describe('parseNewTask', () => {
  it('accepts a plain task and sets defaults', () => {
    const t = parseNewTask({ title: '  Call   the owner ' });
    expect(t.title).toBe('Call the owner');
    expect(t.priority).toBe('NORMAL');
    expect(t.restaurantId).toBeNull();
    expect(t.dueAt).toBeNull();
    expect(t.source).toBe('MANUAL');
  });
  it('refuses a short title, bad priority and bad date', () => {
    expect(() => parseNewTask({ title: 'ab' })).toThrow(/Title/);
    expect(() => parseNewTask({ title: 'Fine title', priority: 'URGENT' })).toThrow(/Priority/);
    expect(() => parseNewTask({ title: 'Fine title', dueAt: 'not a date' })).toThrow(/Due date/);
    expect(() => parseNewTask({ title: 'Fine title', details: 'x'.repeat(1001) })).toThrow(/Details/);
  });
  it('keeps the health source', () => {
    expect(parseNewTask({ title: 'Fine title', source: 'HEALTH' }).source).toBe('HEALTH');
  });
});

describe('parseTaskPatch', () => {
  it('takes only what was sent', () => {
    expect(parseTaskPatch({ status: 'DOING' })).toEqual({ status: 'DOING' });
    expect(parseTaskPatch({ assigneeId: '' })).toEqual({ assigneeId: null });
  });
  it('refuses nothing-to-change and a bad status', () => {
    expect(() => parseTaskPatch({})).toThrow(/Nothing/);
    expect(() => parseTaskPatch({ status: 'WAITING' })).toThrow(/Status/);
  });
});

describe('healthTaskTitle', () => {
  it('names the restaurant and score', () => {
    expect(healthTaskTitle('Spice Hub', 32)).toBe('Check in with Spice Hub (health 32)');
  });
});
