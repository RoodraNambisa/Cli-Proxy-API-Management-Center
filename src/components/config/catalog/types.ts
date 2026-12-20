export type ConfigPageGroupId = 'global' | 'providers' | 'advanced';

export type ConfigPageId =
  | 'global-basics'
  | 'global-interface'
  | 'global-credentials'
  | 'global-network'
  | 'global-request'
  | 'global-observability'
  | 'global-streaming'
  | 'provider-codex'
  | 'provider-antigravity'
  | 'provider-chatgpt-web'
  | 'provider-grok'
  | 'advanced-payload';

export type ConfigPageDefinition = {
  id: ConfigPageId;
  group: ConfigPageGroupId;
  titleKey: string;
  descriptionKey: string;
  dirtyPrefixes: string[];
};

export type ConfigSearchDefinition = {
  id: string;
  pageId: ConfigPageId;
  labelKey: string;
  yamlKeys: string[];
  fieldTargets?: Record<string, string>;
  aliases?: string[];
  aliasPrefixes?: string[];
  capability?: keyof ReturnType<
    typeof import('@/features/config/useSettingsCapabilities').useSettingsCapabilities
  >;
};
