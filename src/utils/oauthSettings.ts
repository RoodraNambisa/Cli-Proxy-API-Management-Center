import { isValidModelContextLength } from './modelContextLength';

export type OAuthWindowRule = {
  provider: string;
  name: string;
  alias: string;
  limit: string;
  extra?: Record<string, unknown>;
};

export function readOAuthSettings(input: unknown): OAuthWindowRule[] {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return [];
  return Object.entries(input).flatMap(([provider, items]) => {
    if (!Array.isArray(items)) return [];
    return items.map((item) => {
      const { name, alias, 'max-context-length': limit, ...extra } = item ?? {};
      return {
        provider,
        name: String(name ?? ''),
        alias: String(alias ?? ''),
        limit: String(limit ?? ''),
        extra,
      };
    });
  });
}

export function validOAuthWindow(rule: OAuthWindowRule) {
  return Boolean(
    rule.provider.trim() &&
    rule.name.trim() &&
    (!rule.limit.trim() ||
      (/^\d+$/.test(rule.limit.trim()) && isValidModelContextLength(Number(rule.limit))))
  );
}

export function serializeOAuthSettings(rows: OAuthWindowRule[]) {
  const data = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const provider = row.provider.trim();
    const rules = data.get(provider) ?? [];
    rules.push({
      ...row.extra,
      name: row.name.trim(),
      ...(row.alias.trim() && { alias: row.alias.trim() }),
      ...(row.limit.trim() && { 'max-context-length': Number(row.limit) }),
    });
    data.set(provider, rules);
  }
  return Object.fromEntries(data);
}
