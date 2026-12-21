import { OAUTH_PROVIDER_OPTIONS, type RuntimeProviderOption } from '@/utils/providers';

export type CredentialAlias = {
  name: string;
  alias: string;
  fork?: boolean;
  'display-name'?: string;
  'force-mapping'?: boolean;
};

export const credentialAliasCapability = 'oauth-credential-model-aliases-supported';

export function canEditCredentialAliases(
  json: Record<string, unknown> | null,
  providers: readonly RuntimeProviderOption[] = OAUTH_PROVIDER_OPTIONS
) {
  if (!json || json.config_id) return false;
  const provider = String(json.type ?? '')
    .trim()
    .toLowerCase();
  const kind = String(json.auth_kind ?? '').trim().toLowerCase();
  if (kind === 'api_key' || kind === 'apikey') return false;
  // Devin and Meta OAuth files also store a transport credential in api_key.
  const oauthKey = kind === 'oauth' && (provider === 'devin' || provider === 'meta');
  if ((json.api_key || json['api-key']) && !oauthKey) return false;
  return providers.some((option) => option.value === provider);
}

export function readCredentialAliases(json: Record<string, unknown>): CredentialAlias[] {
  const raw = Object.prototype.hasOwnProperty.call(json, 'model_aliases') ? json.model_aliases : json['model-aliases'];
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => ({
    name: typeof item?.name === 'string' ? item.name : '',
    alias: typeof item?.alias === 'string' ? item.alias : '',
    ...(item?.fork === true && { fork: true }),
    ...(typeof item?.['display-name'] === 'string' && { 'display-name': item['display-name'] }),
    ...(item?.['force-mapping'] === true && { 'force-mapping': true }),
  }));
}

export function aliasesInvalid(rows: CredentialAlias[]) {
  const seen = new Set<string>();
  return rows.some((row) => {
    const key = row.alias.trim().toLowerCase();
    if (!key || !row.name.trim() || key === row.name.trim().toLowerCase() || seen.has(key))
      return true;
    seen.add(key);
    return false;
  });
}

export function serializeAliases(rows: CredentialAlias[]) {
  return rows.map((row) => ({
    name: row.name.trim(),
    alias: row.alias.trim(),
    ...(row.fork && { fork: true }),
    ...(row['display-name']?.trim() && { 'display-name': row['display-name'].trim() }),
    ...(row['force-mapping'] && { 'force-mapping': true }),
  }));
}
