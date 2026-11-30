export interface Plan {
  id: string;
  name: string;
  monthlyPriceInr: number;
  maxBranches: number | null;
  maxStaff: number | null;
  maxTables: number | null;
  trialDays: number;
  active: boolean;
  restaurantCount?: number;
}

export async function platformRequest<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const res = await fetch(`/api/platform/${path}`, {
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message ?? `Request failed (${res.status})`);
  return data as T;
}

export const limitText = (n: number | null) => (n === null ? "Unlimited" : String(n));

export const planCard: React.CSSProperties = {
  background: "var(--plt-surface)",
  border: "1px solid var(--plt-border)",
  borderRadius: 16,
  padding: 24,
  marginBottom: 20,
};

export const planButton: React.CSSProperties = {
  background: "var(--plt-bg)",
  border: "1px solid var(--plt-border)",
  borderRadius: 8,
  padding: "8px 14px",
  color: "var(--plt-text)",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
};

export const planInput: React.CSSProperties = {
  width: "100%",
  background: "var(--plt-bg)",
  border: "1px solid var(--plt-border)",
  borderRadius: 8,
  padding: "8px 12px",
  color: "var(--plt-text)",
  fontSize: 13,
  boxSizing: "border-box",
};

export interface FeatureFlag {
  key: string;
  name: string;
  description: string;
  defaultEnabled: boolean;
  overrideCount?: number;
}

export interface RestaurantFlag extends FeatureFlag {
  /** null = follows the default */
  override: boolean | null;
  effective: boolean;
}
