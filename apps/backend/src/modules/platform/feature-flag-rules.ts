/**
 * Pure feature-flag rules — no database, no framework.
 * A restaurant override wins; with no override the flag's default applies.
 */

export interface FlagInput {
  key: string;
  name: string;
  description: string;
  defaultEnabled: boolean;
}

const KEY_PATTERN = /^[a-z][a-z0-9_.-]{1,47}$/;

export function parseFlag(body: unknown): FlagInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const key = typeof b.key === 'string' ? b.key.trim() : '';
  if (!KEY_PATTERN.test(key)) {
    throw new Error(
      'Key must be 2 to 48 characters: lowercase letters, digits, dot, dash or underscore, starting with a letter',
    );
  }
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (name.length < 2 || name.length > 80) {
    throw new Error('Name must be 2 to 80 characters');
  }
  const description =
    b.description === undefined || b.description === null ? '' : b.description;
  if (typeof description !== 'string' || description.trim().length > 500) {
    throw new Error('Description must be text up to 500 characters');
  }
  if (b.defaultEnabled !== undefined && typeof b.defaultEnabled !== 'boolean') {
    throw new Error('defaultEnabled must be true or false');
  }
  return {
    key,
    name,
    description: description.trim(),
    defaultEnabled: b.defaultEnabled ?? false,
  };
}

/** null = remove the override (follow the default). */
export function parseOverride(body: unknown): boolean | null {
  const enabled = (body as { enabled?: unknown } | undefined)?.enabled;
  if (enabled === null || typeof enabled === 'boolean') return enabled;
  throw new Error('enabled must be true, false or null');
}

export function effectiveEnabled(
  defaultEnabled: boolean,
  override: boolean | null | undefined,
): boolean {
  return override ?? defaultEnabled;
}

export function resolveFlags(
  flags: Array<{ key: string; defaultEnabled: boolean }>,
  overrides: Array<{ flagKey: string; enabled: boolean }>,
): Record<string, boolean> {
  const byKey = new Map(overrides.map((o) => [o.flagKey, o.enabled]));
  const out: Record<string, boolean> = {};
  for (const f of flags) out[f.key] = effectiveEnabled(f.defaultEnabled, byKey.get(f.key));
  return out;
}
