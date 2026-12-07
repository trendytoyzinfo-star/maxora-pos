/** Rules for ops tasks (the team's to-do board). No database. */

export const TASK_STATUSES = ['TODO', 'DOING', 'DONE'] as const;
export const TASK_PRIORITIES = ['LOW', 'NORMAL', 'HIGH'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export interface NewTask {
  title: string;
  details: string;
  priority: TaskPriority;
  restaurantId: string | null;
  assigneeId: string | null;
  dueAt: Date | null;
  source: 'MANUAL' | 'HEALTH';
}

const obj = (b: unknown): Record<string, unknown> => (b && typeof b === 'object' ? (b as Record<string, unknown>) : {});
const line = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const idOrNull = (v: unknown) => {
  const s = line(v);
  return s === '' ? null : s;
};

function parseTitle(v: unknown): string {
  const t = line(v);
  if (t.length < 3 || t.length > 120) throw new Error('Title must be 3 to 120 characters');
  return t;
}
function parseDetails(v: unknown): string {
  const t = typeof v === 'string' ? v.trim() : '';
  if (t.length > 1000) throw new Error('Details can be at most 1000 characters');
  return t;
}
function parsePriority(v: unknown): TaskPriority {
  if (!(TASK_PRIORITIES as readonly unknown[]).includes(v)) throw new Error('Priority must be LOW, NORMAL or HIGH');
  return v as TaskPriority;
}
function parseDue(v: unknown): Date | null {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new Error('Due date is not valid');
  return d;
}

export function parseNewTask(body: unknown): NewTask {
  const b = obj(body);
  return {
    title: parseTitle(b.title),
    details: parseDetails(b.details),
    priority: b.priority === undefined ? 'NORMAL' : parsePriority(b.priority),
    restaurantId: idOrNull(b.restaurantId),
    assigneeId: idOrNull(b.assigneeId),
    dueAt: parseDue(b.dueAt),
    source: b.source === 'HEALTH' ? 'HEALTH' : 'MANUAL',
  };
}

export interface TaskPatch {
  title?: string;
  details?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  assigneeId?: string | null;
  dueAt?: Date | null;
}

/** Only the fields that were sent. */
export function parseTaskPatch(body: unknown): TaskPatch {
  const b = obj(body);
  const p: TaskPatch = {};
  if ('title' in b) p.title = parseTitle(b.title);
  if ('details' in b) p.details = parseDetails(b.details);
  if ('priority' in b) p.priority = parsePriority(b.priority);
  if ('status' in b) {
    if (!(TASK_STATUSES as readonly unknown[]).includes(b.status)) throw new Error('Status must be TODO, DOING or DONE');
    p.status = b.status as TaskStatus;
  }
  if ('assigneeId' in b) p.assigneeId = idOrNull(b.assigneeId);
  if ('dueAt' in b) p.dueAt = parseDue(b.dueAt);
  if (Object.keys(p).length === 0) throw new Error('Nothing to change');
  return p;
}

/** Title for a task made from an at-risk restaurant. */
export function healthTaskTitle(restaurantName: string, score: number): string {
  return `Check in with ${restaurantName} (health ${score})`.slice(0, 120);
}
