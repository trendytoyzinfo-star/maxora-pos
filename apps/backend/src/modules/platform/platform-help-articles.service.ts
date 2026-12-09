import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import { likeEscape } from './orders-rules';
import { CATEGORIES, canPublishArticle, parseArticle } from './help-article-rules';

const NOW_UTC = `(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')`;
export interface Row {
  id: string; title: string; slug: string; category: string; summary: string; body: string; status: string;
  sortOrder: number; publishedAt: Date | null; createdByName: string | null; createdAt: Date; updatedAt: Date;
}
const COLS = `id, title, slug, category, summary, body, status, "sortOrder", "publishedAt", "createdByName", "createdAt", "updatedAt"`;

@Injectable()
export class PlatformHelpArticlesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: PlatformAuditService) {}

  async list(status?: string, category?: string, search?: string) {
    const like = (search ?? '').trim() ? `%${likeEscape((search ?? '').trim().slice(0, 80))}%` : null;
    const rows = await this.prisma.$queryRawUnsafe<Array<Omit<Row, 'body'>>>(
      `SELECT id, title, slug, category, summary, status, "sortOrder", "publishedAt", "createdByName", "createdAt", "updatedAt"
         FROM platform_help_articles
        WHERE ($1::text IS NULL OR title ILIKE $1 OR summary ILIKE $1)
        ORDER BY category, "sortOrder", title LIMIT 500`,
      like,
    );
    const counts = { DRAFT: rows.filter((r) => r.status !== 'PUBLISHED').length, PUBLISHED: rows.filter((r) => r.status === 'PUBLISHED').length };
    let data = rows;
    if (status === 'DRAFT' || status === 'PUBLISHED') data = data.filter((r) => (status === 'PUBLISHED') === (r.status === 'PUBLISHED'));
    if (category && (CATEGORIES as readonly string[]).includes(category)) data = data.filter((r) => r.category === category);
    return { data, counts, categories: CATEGORIES };
  }

  private async load(id: string): Promise<Row> {
    const r = await this.prisma.$queryRawUnsafe<Row[]>(`SELECT ${COLS} FROM platform_help_articles WHERE id = $1`, id);
    if (!r[0]) throw new NotFoundException('Article not found');
    return r[0];
  }
  get(id: string) { return this.load(id); }

  private async assertSlugFree(slug: string, exceptId?: string) {
    const r = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM platform_help_articles WHERE slug = $1 AND ($2::text IS NULL OR id <> $2)`, slug, exceptId ?? null,
    );
    if (r[0]) throw new ConflictException('Another article already uses this web address. Change the title or address.');
  }

  async create(body: unknown, actorId: string, ip?: string) {
    const p = parseArticle(body);
    if (!p.ok) throw new BadRequestException(p.error);
    const v = p.value;
    await this.assertSlugFree(v.slug);
    const who = await this.prisma.$queryRawUnsafe<Array<{ name: string }>>(`SELECT name FROM platform_users WHERE id = $1`, actorId);
    const id = randomUUID();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO platform_help_articles (id, title, slug, category, summary, body, "sortOrder", "createdById", "createdByName")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      id, v.title, v.slug, v.category, v.summary, v.body, v.sortOrder, actorId, who[0]?.name ?? 'Maxora',
    );
    await this.audit.record({ actorId, action: 'HELP_ARTICLE_CREATED', entity: 'HelpArticle', entityId: id, after: { title: v.title }, ip });
    return this.load(id);
  }

  async update(id: string, body: unknown, actorId: string, ip?: string) {
    const before = await this.load(id);
    const p = parseArticle(body);
    if (!p.ok) throw new BadRequestException(p.error);
    const v = p.value;
    await this.assertSlugFree(v.slug, id);
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_help_articles SET title=$2, slug=$3, category=$4, summary=$5, body=$6, "sortOrder"=$7, "updatedAt"=${NOW_UTC} WHERE id=$1`,
      id, v.title, v.slug, v.category, v.summary, v.body, v.sortOrder,
    );
    await this.audit.record({ actorId, action: 'HELP_ARTICLE_UPDATED', entity: 'HelpArticle', entityId: id, before: { title: before.title }, after: { title: v.title }, ip });
    return this.load(id);
  }

  async publish(id: string, actorId: string, ip?: string) {
    const a = await this.load(id);
    const ok = canPublishArticle(a);
    if (!ok.ok) throw new BadRequestException(ok.error);
    await this.prisma.$executeRawUnsafe(
      `UPDATE platform_help_articles SET status='PUBLISHED', "publishedAt"=COALESCE("publishedAt", ${NOW_UTC}), "updatedAt"=${NOW_UTC} WHERE id=$1`, id,
    );
    await this.audit.record({ actorId, action: 'HELP_ARTICLE_PUBLISHED', entity: 'HelpArticle', entityId: id, after: { title: a.title }, ip });
    return this.load(id);
  }

  async unpublish(id: string, actorId: string, ip?: string) {
    const a = await this.load(id);
    await this.prisma.$executeRawUnsafe(`UPDATE platform_help_articles SET status='DRAFT', "updatedAt"=${NOW_UTC} WHERE id=$1`, id);
    await this.audit.record({ actorId, action: 'HELP_ARTICLE_UNPUBLISHED', entity: 'HelpArticle', entityId: id, after: { title: a.title }, ip });
    return this.load(id);
  }

  async remove(id: string, actorId: string, ip?: string) {
    const a = await this.load(id);
    if (a.status === 'PUBLISHED') throw new BadRequestException('This article is published. Unpublish it first.');
    await this.prisma.$executeRawUnsafe(`DELETE FROM platform_help_articles WHERE id = $1`, id);
    await this.audit.record({ actorId, action: 'HELP_ARTICLE_DELETED', entity: 'HelpArticle', entityId: id, before: { title: a.title }, ip });
    return { ok: true };
  }

  // ── Restaurant app: published guides only ────────────────────────────────

  async published(search?: string) {
    const like = (search ?? '').trim() ? `%${likeEscape((search ?? '').trim().slice(0, 80))}%` : null;
    return this.prisma.$queryRawUnsafe<Array<{ id: string; title: string; slug: string; category: string; summary: string }>>(
      `SELECT id, title, slug, category, summary FROM platform_help_articles
        WHERE status = 'PUBLISHED' AND ($1::text IS NULL OR title ILIKE $1 OR summary ILIKE $1 OR body ILIKE $1)
        ORDER BY category, "sortOrder", title LIMIT 200`,
      like,
    );
  }

  async publishedBySlug(slug: string) {
    const r = await this.prisma.$queryRawUnsafe<Array<{ id: string; title: string; slug: string; category: string; summary: string; body: string; updatedAt: Date }>>(
      `SELECT id, title, slug, category, summary, body, "updatedAt" FROM platform_help_articles WHERE status = 'PUBLISHED' AND slug = $1`, slug,
    );
    if (!r[0]) throw new NotFoundException('Guide not found');
    return r[0];
  }
}
