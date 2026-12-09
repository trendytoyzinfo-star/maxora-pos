import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import {
  canPublishTemplate, countItems, parseTemplate, planImport,
  type TemplateCategory,
} from './template-rules';

const NOW_UTC = `(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')`;

export interface TemplateRow {
  id: string; name: string; cuisine: string; description: string; categories: TemplateCategory[]; status: string;
  publishedAt: Date | null; createdByName: string | null; createdAt: Date; updatedAt: Date; imports: number;
}
const COLS = `t.id, t.name, t.cuisine, t.description, t.categories, t.status, t."publishedAt", t."createdByName", t."createdAt", t."updatedAt",
  (SELECT COUNT(*)::int FROM platform_menu_template_imports i WHERE i."templateId" = t.id) AS imports`;

@Injectable()
export class PlatformMenuTemplatesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: PlatformAuditService) {}

  private shape(r: TemplateRow) {
    return { ...r, categoryCount: r.categories.length, itemCount: countItems(r.categories) };
  }

  async list(status?: string) {
    const rows = await this.prisma.$queryRawUnsafe<TemplateRow[]>(`SELECT ${COLS} FROM platform_menu_templates t ORDER BY t.name`);
    const all = rows.map((r) => this.shape(r));
    const counts = { DRAFT: all.filter((t) => t.status !== 'PUBLISHED').length, PUBLISHED: all.filter((t) => t.status === 'PUBLISHED').length };
    const data = status === 'DRAFT' || status === 'PUBLISHED' ? all.filter((t) => (status === 'PUBLISHED') === (t.status === 'PUBLISHED')) : all;
    return { data: data.map(({ categories, ...rest }) => rest), counts };
  }

  private async load(id: string) {
    const r = await this.prisma.$queryRawUnsafe<TemplateRow[]>(`SELECT ${COLS} FROM platform_menu_templates t WHERE t.id = $1`, id);
    if (!r[0]) throw new NotFoundException('Template not found');
    return this.shape(r[0]);
  }
  get(id: string) { return this.load(id); }

  private async assertNameFree(name: string, exceptId?: string) {
    const r = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM platform_menu_templates WHERE LOWER(name) = LOWER($1) AND ($2::text IS NULL OR id <> $2)`, name, exceptId ?? null,
    );
    if (r[0]) throw new ConflictException('A template with this name already exists');
  }

  async create(body: unknown, actorId: string, ip?: string) {
    const p = parseTemplate(body);
    if (!p.ok) throw new BadRequestException(p.error);
    const v = p.value;
    await this.assertNameFree(v.name);
    const who = await this.prisma.$queryRawUnsafe<Array<{ name: string }>>(`SELECT name FROM platform_users WHERE id = $1`, actorId);
    const id = randomUUID();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_menu_templates (id, name, cuisine, description, categories, "createdById", "createdByName")
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7)`,
      id, v.name, v.cuisine, v.description, JSON.stringify(v.categories), actorId, who[0]?.name ?? 'Maxora',
    );
    await this.audit.record({ actorId, action: 'MENU_TEMPLATE_CREATED', entity: 'MenuTemplate', entityId: id, after: { name: v.name }, ip });
    return this.load(id);
  }

  async update(id: string, body: unknown, actorId: string, ip?: string) {
    const before = await this.load(id);
    const p = parseTemplate(body);
    if (!p.ok) throw new BadRequestException(p.error);
    const v = p.value;
    await this.assertNameFree(v.name, id);
    if (before.status === 'PUBLISHED') {
      const ok = canPublishTemplate(v.categories);
      if (!ok.ok) throw new BadRequestException('A published template needs at least one item. Unpublish it first.');
    }
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_menu_templates SET name=$2, cuisine=$3, description=$4, categories=$5::jsonb, "updatedAt"=${NOW_UTC} WHERE id=$1`,
      id, v.name, v.cuisine, v.description, JSON.stringify(v.categories),
    );
    await this.audit.record({ actorId, action: 'MENU_TEMPLATE_UPDATED', entity: 'MenuTemplate', entityId: id, before: { name: before.name }, after: { name: v.name }, ip });
    return this.load(id);
  }

  async publish(id: string, actorId: string, ip?: string) {
    const t = await this.load(id);
    const ok = canPublishTemplate(t.categories);
    if (!ok.ok) throw new BadRequestException(ok.error);
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_menu_templates SET status='PUBLISHED', "publishedAt"=COALESCE("publishedAt", ${NOW_UTC}), "updatedAt"=${NOW_UTC} WHERE id=$1`, id,
    );
    await this.audit.record({ actorId, action: 'MENU_TEMPLATE_PUBLISHED', entity: 'MenuTemplate', entityId: id, after: { name: t.name }, ip });
    return this.load(id);
  }

  async unpublish(id: string, actorId: string, ip?: string) {
    const t = await this.load(id);
    await this.prisma.$executeRawUnsafe(`UPDATE platform_menu_templates SET status='DRAFT', "updatedAt"=${NOW_UTC} WHERE id=$1`, id);
    await this.audit.record({ actorId, action: 'MENU_TEMPLATE_UNPUBLISHED', entity: 'MenuTemplate', entityId: id, after: { name: t.name }, ip });
    return this.load(id);
  }

  async remove(id: string, actorId: string, ip?: string) {
    const t = await this.load(id);
    if (t.status === 'PUBLISHED') throw new BadRequestException('This template is published. Unpublish it first.');
    await this.prisma.$executeRawUnsafe(`DELETE FROM platform_menu_templates WHERE id = $1`, id);
    await this.audit.record({ actorId, action: 'MENU_TEMPLATE_DELETED', entity: 'MenuTemplate', entityId: id, before: { name: t.name }, ip });
    return { ok: true };
  }

  // ── Restaurant app ───────────────────────────────────────────────────────

  async published(restaurantId: string) {
    const rows = await this.prisma.$queryRawUnsafe<TemplateRow[]>(
      `SELECT ${COLS} FROM platform_menu_templates t WHERE t.status = 'PUBLISHED' ORDER BY t.name`,
    );
    const branches = await this.prisma.branch.findMany({ where: { restaurantId }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
    return {
      branches,
      data: rows.map((r) => this.shape(r)).map(({ categories, ...rest }) => rest),
    };
  }

  async publishedOne(id: string) {
    const t = await this.load(id);
    if (t.status !== 'PUBLISHED') throw new NotFoundException('Template not found');
    return { id: t.id, name: t.name, cuisine: t.cuisine, description: t.description, categories: t.categories, categoryCount: t.categoryCount, itemCount: t.itemCount };
  }

  /** Copies a published template into one branch. Owners only. Never overwrites or removes anything. */
  async importInto(templateId: string, branchId: unknown, user: { id: string; restaurantId: string; roleName: string }) {
    if (user.roleName !== 'OWNER') throw new ForbiddenException('Only the owner can import a menu template');
    if (typeof branchId !== 'string' || !branchId) throw new BadRequestException('Choose a branch');
    const t = await this.publishedOne(templateId);
    const branch = await this.prisma.branch.findFirst({ where: { id: branchId, restaurantId: user.restaurantId }, select: { id: true } });
    if (!branch) throw new BadRequestException('That branch does not belong to your restaurant');

    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.menuCategory.findMany({
        where: { branchId }, select: { id: true, name: true, sortOrder: true, items: { select: { name: true } } },
      });
      const plan = planImport(t.categories, existing.map((c) => ({ name: c.name, items: c.items.map((i) => i.name) })));
      const idByName = new Map(existing.map((c) => [c.name.trim().toLowerCase(), c.id]));
      let order = existing.reduce((m, c) => Math.max(m, c.sortOrder), 0);
      for (const name of plan.newCategories) {
        order += 1;
        const c = await tx.menuCategory.create({ data: { branchId, name, sortOrder: order }, select: { id: true } });
        idByName.set(name.trim().toLowerCase(), c.id);
      }
      let sort = 0;
      for (const { category, item } of plan.newItems) {
        sort += 1;
        await tx.menuItem.create({
          data: {
            branchId, categoryId: idByName.get(category.trim().toLowerCase()) as string, name: item.name,
            description: item.description || null, price: item.price, taxRatePercent: item.taxRatePercent, isVeg: item.isVeg, sortOrder: sort,
          },
        });
      }
      return { categoriesAdded: plan.newCategories.length, itemsAdded: plan.newItems.length, itemsSkipped: plan.skippedItems };
    });

    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_menu_template_imports (id, "templateId", "restaurantId", "branchId", "userId", categories, items)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      randomUUID(), templateId, user.restaurantId, branchId, user.id, result.categoriesAdded, result.itemsAdded,
    );
    return result;
  }
}
