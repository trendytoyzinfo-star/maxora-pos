/** Runbooks and drills: checking what the team types, and deciding how current a drill is. Pure functions. */

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const CATEGORIES = ['Printers and devices', 'Payments', 'Data and backups', 'Access and security', 'Outages', 'Support', 'General'] as const;
export const MAX_STEPS = 40;
export const DRILL_EVERY_DAYS = 90; // a runbook not practised for this long is overdue
export const DRILL_RESULTS = ['PASSED', 'NEEDS_WORK'] as const;
export type DrillResult = (typeof DRILL_RESULTS)[number];
export type DrillStatus = 'NEVER' | 'OVERDUE' | 'CURRENT';

export interface Step { text: string; detail: string }
export interface RunbookInput { title: string; category: string; summary: string; steps: Step[] }

export function parseRunbook(body: unknown): Result<RunbookInput> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  if (title.length < 3 || title.length > 100) return { ok: false, error: 'Title must be 3 to 100 characters' };
  const category = typeof b.category === 'string' && b.category.trim() ? b.category.trim() : 'General';
  if (!(CATEGORIES as readonly string[]).includes(category)) return { ok: false, error: 'Choose a category from the list' };
  const summary = typeof b.summary === 'string' ? b.summary.trim() : '';
  if (summary.length > 240) return { ok: false, error: 'Summary can be at most 240 characters' };
  const raw = Array.isArray(b.steps) ? b.steps : [];
  const steps: Step[] = [];
  for (const [i, r] of raw.entries()) {
    const s = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const text = typeof s.text === 'string' ? s.text.trim() : '';
    const detail = typeof s.detail === 'string' ? s.detail.trim() : '';
    if (!text && !detail) continue; // blank row, ignore
    if (text.length < 3) return { ok: false, error: `Step ${steps.length + 1} (row ${i + 1}) needs at least 3 characters` };
    if (text.length > 300) return { ok: false, error: `Step ${steps.length + 1}: at most 300 characters (put extra words in the detail)` };
    if (detail.length > 500) return { ok: false, error: `Step ${steps.length + 1}: detail can be at most 500 characters` };
    steps.push({ text, detail });
  }
  if (steps.length < 1) return { ok: false, error: 'Add at least one step' };
  if (steps.length > MAX_STEPS) return { ok: false, error: `At most ${MAX_STEPS} steps` };
  return { ok: true, value: { title, category, summary, steps } };
}

/** Saving an existing runbook needs a short note on what changed, kept in its history. */
export function parseChangeNote(body: unknown): Result<string> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const n = typeof b.changeNote === 'string' ? b.changeNote.trim() : '';
  if (n.length < 3) return { ok: false, error: 'Write a short note on what you changed (at least 3 characters)' };
  if (n.length > 200) return { ok: false, error: 'The change note can be at most 200 characters' };
  return { ok: true, value: n };
}

export interface DrillInput { drilledAt: Date; result: DrillResult; notes: string; minutes: number | null }

export function parseDrill(body: unknown, now: Date = new Date()): Result<DrillInput> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (!DRILL_RESULTS.includes(b.result as DrillResult)) return { ok: false, error: 'Result must be PASSED or NEEDS_WORK' };
  const d = typeof b.drilledAt === 'string' ? new Date(b.drilledAt) : new Date(NaN);
  if (Number.isNaN(d.getTime())) return { ok: false, error: 'Choose the date of the drill' };
  if (d.getTime() > now.getTime() + 86_400_000) return { ok: false, error: 'The drill date cannot be in the future' };
  if (d.getTime() < now.getTime() - 5 * 365 * 86_400_000) return { ok: false, error: 'The drill date is too far in the past' };
  const notes = typeof b.notes === 'string' ? b.notes.trim() : '';
  if (b.result === 'NEEDS_WORK' && notes.length < 5) return { ok: false, error: 'Say what needs work (at least 5 characters)' };
  if (notes.length > 1000) return { ok: false, error: 'Notes can be at most 1000 characters' };
  let minutes: number | null = null;
  if (b.minutes !== undefined && b.minutes !== null && b.minutes !== '') {
    const m = Number(b.minutes);
    if (!Number.isInteger(m) || m < 0 || m > 1440) return { ok: false, error: 'Minutes must be a whole number from 0 to 1440' };
    minutes = m;
  }
  return { ok: true, value: { drilledAt: d, result: b.result as DrillResult, notes, minutes } };
}

export function drillStatus(lastDrillAt: Date | null, now: Date = new Date()): DrillStatus {
  if (!lastDrillAt) return 'NEVER';
  return now.getTime() - lastDrillAt.getTime() > DRILL_EVERY_DAYS * 86_400_000 ? 'OVERDUE' : 'CURRENT';
}
