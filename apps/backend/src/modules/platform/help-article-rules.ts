/** Help articles: checking what the team types, and making the web address (slug). Pure, no database. */

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const MAX_TITLE = 120;
export const MAX_BODY = 20000;
export const CATEGORIES = ['Getting started', 'Orders and billing', 'Kitchen and printers', 'Menu and stock', 'Staff and access', 'Reports', 'Account and plan', 'General'] as const;

export interface ArticleInput {
  title: string; slug: string; category: string; summary: string; body: string; sortOrder: number;
}

/** "Set up a KOT printer!" -> "set-up-a-kot-printer" */
export function slugify(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

export function parseArticle(body: unknown): Result<ArticleInput> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  if (title.length < 3 || title.length > MAX_TITLE) return { ok: false, error: `Title must be 3 to ${MAX_TITLE} characters` };
  const text = typeof b.body === 'string' ? b.body.trim() : '';
  if (text.length < 10) return { ok: false, error: 'Write at least a few words in the article' };
  if (text.length > MAX_BODY) return { ok: false, error: `Article is too long (most ${MAX_BODY} characters)` };
  const category = typeof b.category === 'string' && b.category.trim() ? b.category.trim() : 'General';
  if (!(CATEGORIES as readonly string[]).includes(category)) return { ok: false, error: 'Choose a category from the list' };
  const summary = typeof b.summary === 'string' ? b.summary.trim() : '';
  if (summary.length > 240) return { ok: false, error: 'Summary can be at most 240 characters' };
  const slug = slugify(typeof b.slug === 'string' && b.slug.trim() ? b.slug : title);
  if (!slug) return { ok: false, error: 'Could not make a web address from the title. Use letters or numbers.' };
  const so = b.sortOrder === undefined || b.sortOrder === null || b.sortOrder === '' ? 100 : Number(b.sortOrder);
  if (!Number.isInteger(so) || so < 0 || so > 9999) return { ok: false, error: 'Order must be a whole number from 0 to 9999' };
  return { ok: true, value: { title, slug, category, summary, body: text, sortOrder: so } };
}

/** A publish needs a real article, not a stub. */
export function canPublishArticle(a: { body: string; summary: string }): Result<true> {
  if (a.body.trim().length < 40) return { ok: false, error: 'Write a little more before publishing (at least 40 characters).' };
  return { ok: true, value: true };
}
