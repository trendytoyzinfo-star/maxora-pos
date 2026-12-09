/** Menu templates: checking what the team types. Pure functions, no database. */

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const MAX_CATEGORIES = 30;
export const MAX_ITEMS = 300;
export const TAX_RATES = [0, 5, 12, 18, 28];

export interface TemplateItem { name: string; description: string; price: number; isVeg: boolean; taxRatePercent: number }
export interface TemplateCategory { name: string; items: TemplateItem[] }
export interface TemplateInput { name: string; cuisine: string; description: string; categories: TemplateCategory[] }

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const money = (n: number) => Math.round(n * 100) / 100;

export function parseTemplate(body: unknown): Result<TemplateInput> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const name = str(b.name, 80);
  if (name.length < 3) return { ok: false, error: 'Template name must be at least 3 characters' };
  if (typeof b.name === 'string' && b.name.trim().length > 80) return { ok: false, error: 'Template name can be at most 80 characters' };
  const cuisine = str(b.cuisine, 60);
  const description = str(b.description, 400);
  const rawCats = Array.isArray(b.categories) ? b.categories : [];
  if (rawCats.length > MAX_CATEGORIES) return { ok: false, error: `At most ${MAX_CATEGORIES} categories` };

  const categories: TemplateCategory[] = [];
  const seenCats = new Set<string>();
  let total = 0;
  for (const [ci, rc] of rawCats.entries()) {
    const c = (rc && typeof rc === 'object' ? rc : {}) as Record<string, unknown>;
    const cname = str(c.name, 60);
    if (!cname) return { ok: false, error: `Category ${ci + 1} needs a name` };
    if (seenCats.has(cname.toLowerCase())) return { ok: false, error: `Category "${cname}" is listed twice` };
    seenCats.add(cname.toLowerCase());
    const rawItems = Array.isArray(c.items) ? c.items : [];
    const items: TemplateItem[] = [];
    const seenItems = new Set<string>();
    for (const [ii, ri] of rawItems.entries()) {
      const it = (ri && typeof ri === 'object' ? ri : {}) as Record<string, unknown>;
      const iname = str(it.name, 80);
      const where = `"${cname}", item ${ii + 1}`;
      if (!iname) return { ok: false, error: `${where}: needs a name` };
      if (seenItems.has(iname.toLowerCase())) return { ok: false, error: `"${cname}": "${iname}" is listed twice` };
      seenItems.add(iname.toLowerCase());
      const price = typeof it.price === 'number' || (typeof it.price === 'string' && it.price.trim() !== '') ? Number(it.price) : NaN;
      if (!Number.isFinite(price) || price < 0 || price > 100000) return { ok: false, error: `${where} ("${iname}"): price must be between 0 and 100000` };
      const tax = it.taxRatePercent === undefined || it.taxRatePercent === null || it.taxRatePercent === '' ? 5 : Number(it.taxRatePercent);
      if (!TAX_RATES.includes(tax)) return { ok: false, error: `${where} ("${iname}"): tax must be one of ${TAX_RATES.join(', ')}` };
      items.push({ name: iname, description: str(it.description, 240), price: money(price), isVeg: it.isVeg !== false, taxRatePercent: tax });
      total++;
      if (total > MAX_ITEMS) return { ok: false, error: `At most ${MAX_ITEMS} items in one template` };
    }
    categories.push({ name: cname, items });
  }
  return { ok: true, value: { name, cuisine, description, categories } };
}

export const countItems = (cats: TemplateCategory[]) => cats.reduce((n, c) => n + c.items.length, 0);

/** A template needs something to import. */
export function canPublishTemplate(cats: TemplateCategory[]): Result<true> {
  if (countItems(cats) < 1) return { ok: false, error: 'Add at least one item before publishing.' };
  return { ok: true, value: true };
}

export interface ImportPlan {
  newCategories: string[]; // names to create
  reuseCategories: string[]; // names that already exist in the branch
  newItems: Array<{ category: string; item: TemplateItem }>;
  skippedItems: number; // already on the menu (same name in the same category)
}

/**
 * What an import would do to a branch. Existing categories are reused (name match, ignoring case) and an item
 * already in a category (same name) is skipped, so importing twice never doubles the menu.
 */
export function planImport(
  cats: TemplateCategory[],
  existing: Array<{ name: string; items: string[] }>,
): ImportPlan {
  const have = new Map(existing.map((e) => [e.name.trim().toLowerCase(), new Set(e.items.map((i) => i.trim().toLowerCase()))]));
  const plan: ImportPlan = { newCategories: [], reuseCategories: [], newItems: [], skippedItems: 0 };
  for (const c of cats) {
    const key = c.name.toLowerCase();
    const mine = have.get(key);
    if (mine) plan.reuseCategories.push(c.name); else plan.newCategories.push(c.name);
    for (const item of c.items) {
      if (mine?.has(item.name.toLowerCase())) { plan.skippedItems++; continue; }
      plan.newItems.push({ category: c.name, item });
    }
  }
  return plan;
}
