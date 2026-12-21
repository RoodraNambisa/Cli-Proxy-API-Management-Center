export type ProviderKind =
  | 'codex'
  | 'claude'
  | 'gemini'
  | 'interactions'
  | 'xai'
  | 'meta'
  | 'vertex'
  | 'openai';
export type CredentialValues = import('@/utils/serviceTierPolicy').TierFields &
  Record<string, unknown> & {
    models?: Record<string, unknown>[] | null;
    priority?: number | null;
    'connection-pool'?: import('@/domain/network/settings').PoolSettings | null;
    'disable-image-generation'?: import('@/utils/codexImageGeneration').CodexImageMode | null;
  };
export type CredentialDetail = {
  capabilities?: { service_tier_policy?: boolean; disable_image_generation?: boolean };
  keys?: { id: string; name: string; disabled: boolean }[];
  id: string;
  kind: ProviderKind;
  revision: string;
  values: CredentialValues;
  parent?: CredentialValues;
  parent_id?: string;
  is_parent?: boolean;
};
export type ConfigRef = {
  id: string;
  kind: ProviderKind;
  revision: string;
  parent_id?: string;
  parent_name?: string;
  parent_disabled?: boolean;
};
