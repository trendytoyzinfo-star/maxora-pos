import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import { CATEGORIES, DRILL_EVERY_DAYS, drillStatus, parseChangeNote, parseDrill, parseRunbook, type Step } from './runbook-rules';

const NOW_UTC = `(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')`;

export interface RunbookRow {
  id: string; title: string; category: string; summary: string; steps: Step[]; version: number; status: string;
  lastDrillAt: Date | null; updatedByName: string | null; updatedAt: Date; createdAt: Date;
}
export interface VersionRow { id: string; version: number; title: string; category: string; summary: string; steps: Step[]; changeNote: string; savedByName: string | null; savedAt: Date }
export interface DrillRow { id: string; runbookVersion: number; drilledAt: Date; result: string; notes: string; minutes: number | null; byName: string | null; createdAt: Date }

const COLS = `id, title, category, summary, steps, version, status, "lastDrillAt", "updatedByName", "updatedAt", "createdAt"`;

@Injectable()
export class PlatformRunbooksService {
  constructor(private readonly prisma: PrismaService, private readonly audit: PlatformAuditService) {}

  private async nameOf(id: string) {
    const r = await this.prisma.$queryRawUnsafe<Array<{ name: string }>>(`SELECT name FROM platform_users WHERE id = $1`, id);
    return r[0]?.name ?? 'Maxora';
  }

  async list(status?: string, search?: string) {
    const like = (search ?? '').trim();
    const rows = await this.prisma.$queryRawUnsafe<RunbookRow[]>(
      `SELECT ${COLS} FROM platform_runbooks WHERE ($1::text = '' OR POSITION(LOWER($1) IN LOWER(title || ' ' || summary)) > 0) ORDER BY category, title`, like.slice(0, 80),
    );
    const all = rows.map((r) => ({ ...r, stepCount: r.steps.length, drill: drillStatus(r.lastDrillAt) }));
    const active = all.filter((r) => r.status === 'ACTIVE');
    const counts = { ACTIVE: active.length, ARCHIVED: all.length - active.length, neverDrilled: active.filter((r) => r.drill === 'NEVER').length, overdue: active.filter((r) => r.drill === 'OVERDUE').length };
    const data = (status === 'ARCHIVED' ? all.filter((r) => r.status === 'ARCHIVED') : active).map(({ steps, ...rest }) => rest);
    return { data, counts, categories: CATEGORIES, drillEveryDays: DRILL_EVERY_DAYS };
  }

  async get(id: string) {
    const r = await this.prisma.$queryRawUnsafe<RunbookRow[]>(`SELECT ${COLS} FROM platform_runbooks WHERE id = $1`, id);
    if (!r[0]) throw new NotFoundException('Runbook not found');
    const versions = await this.prisma.$queryRawUnsafe<VersionRow[]>(
      `SELECT id, version, title, category, summary, steps, "changeNote", "savedByName", "savedAt" FROM platform_runbook_versions WHERE "runbookId" = $1 ORDER BY version DESC`, id,
    );
    const drills = await this.prisma.$queryRawUnsafe<DrillRow[]>(
      `SELECT id, "runbookVersion", "drilledAt", result, notes, minutes, "byName", "createdAt" FROM platform_runbook_drills WHERE "runbookId" = $1 ORDER BY "drilledAt" DESC, "createdAt" DESC LIMIT 100`, id,
    );
    return { ...r[0], drill: drillStatus(r[0].lastDrillAt), versions, drills };
  }

  private async assertTitleFree(title: string, exceptId?: string) {
    const r = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM platform_runbooks WHERE LOWER(title) = LOWER($1) AND ($2::text IS NULL OR id <> $2)`, title, exceptId ?? null,
    );
    if (r[0]) throw new ConflictException('A runbook with this title already exists');
  }

  async create(body: unknown, actorId: string, ip?: string) {
    const p = parseRunbook(body);
    if (!p.ok) throw new BadRequestException(p.error);
    const v = p.value;
    await this.assertTitleFree(v.title);
    const name = await this.nameOf(actorId);
    const id = randomUUID();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_runbooks (id, title, category, summary, steps, "createdById", "createdByName", "updatedById", "updatedByName")
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$6,$7)`, id, v.title, v.category, v.summary, JSON.stringify(v.steps), actorId, name,
    );
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_runbook_versions (id, "runbookId", version, title, category, summary, steps, "changeNote", "savedById", "savedByName")
       VALUES ($1,$2,1,$3,$4,$5,$6::jsonb,'First version',$7,$8)`, randomUUID(), id, v.title, v.category, v.summary, JSON.stringify(v.steps), actorId, name,
    );
    await this.audit.record({ actorId, action: 'RUNBOOK_CREATED', entity: 'Runbook', entityId: id, after: { title: v.title }, ip });
    return this.get(id);
  }

  /** Every save makes a new version. The old ones stay in the history. */
  async update(id: string, body: unknown, actorId: string, ip?: string) {
    const before = await this.get(id);
    const p = parseRunbook(body);
    if (!p.ok) throw new BadRequestException(p.error);
    const n = parseChangeNote(body);
    if (!n.ok) throw new BadRequestException(n.error);
    await this.assertTitleFree(p.value.title, id);
    await this.saveVersion(id, before.version, p.value, n.value, actorId);
    await this.audit.record({ actorId, action: 'RUNBOOK_UPDATED', entity: 'Runbook', entityId: id, before: { title: before.title, version: before.version }, after: { title: p.value.title, version: before.version + 1, note: n.value }, ip });
    return this.get(id);
  }

  private async saveVersion(id: string, currentVersion: number, v: { title: string; category: string; summary: string; steps: Step[] }, note: string, actorId: string) {
    const name = await this.nameOf(actorId);
    const next = currentVersion + 1;
    // The version only moves if nobody saved in between, so two editors can never both become the same version number.
    const moved = await this.prisma.$executeRawUnsafe(
      `UPDATE platform_runbooks SET title=$2, category=$3, summary=$4, steps=$5::jsonb, version=$6, "updatedById"=$7, "updatedByName"=$8, "updatedAt"=${NOW_UTC}
        WHERE id=$1 AND version=$9`, id, v.title, v.category, v.summary, JSON.stringify(v.steps), next, actorId, name, currentVersion,
    );
    if (moved === 0) throw new ConflictException('Someone else saved this runbook a moment ago. Reload it and try again.');
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_runbook_versions (id, "runbookId", version, title, category, summary, steps, "changeNote", "savedById", "savedByName")
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)`, randomUUID(), id, next, v.title, v.category, v.summary, JSON.stringify(v.steps), note, actorId, name,
    );
  }

  /** Bring an old version back as a new version (history is never rewritten). */
  async restore(id: string, version: number, actorId: string, ip?: string) {
    const cur = await this.get(id);
    const old = cur.versions.find((x) => x.version === version);
    if (!old) throw new NotFoundException('That version does not exist');
    if (old.version === cur.version) throw new BadRequestException('That is already the current version');
    await this.assertTitleFree(old.title, id);
    await this.saveVersion(id, cur.version, old, `Restored version ${old.version}`, actorId);
    await this.audit.record({ actorId, action: 'RUNBOOK_RESTORED', entity: 'Runbook', entityId: id, after: { restoredFrom: old.version, version: cur.version + 1 }, ip });
    return this.get(id);
  }

  async recordDrill(id: string, body: unknown, actorId: string, ip?: string) {
    const rb = await this.get(id);
    if (rb.status !== 'ACTIVE') throw new BadRequestException('This runbook is archived');
    const p = parseDrill(body);
    if (!p.ok) throw new BadRequestException(p.error);
    const v = p.value;
    const name = await this.nameOf(actorId);
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_runbook_drills (id, "runbookId", "runbookVersion", "drilledAt", result, notes, minutes, "byId", "byName")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, randomUUID(), id, rb.version, v.drilledAt, v.result, v.notes, v.minutes, actorId, name,
    );
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_runbooks SET "lastDrillAt" = (SELECT MAX("drilledAt") FROM platform_runbook_drills WHERE "runbookId" = $1) WHERE id = $1`, id,
    );
    await this.audit.record({ actorId, action: 'RUNBOOK_DRILL_RECORDED', entity: 'Runbook', entityId: id, after: { result: v.result, version: rb.version }, ip });
    return this.get(id);
  }

  async setArchived(id: string, archived: boolean, actorId: string, ip?: string) {
    const rb = await this.get(id);
    await this.prisma.$executeRawUnsafe(`UPDATE platform_runbooks SET status = $2, "updatedAt" = ${NOW_UTC} WHERE id = $1`, id, archived ? 'ARCHIVED' : 'ACTIVE');
    await this.audit.record({ actorId, action: archived ? 'RUNBOOK_ARCHIVED' : 'RUNBOOK_UNARCHIVED', entity: 'Runbook', entityId: id, after: { title: rb.title }, ip });
    return this.get(id);
  }
}
