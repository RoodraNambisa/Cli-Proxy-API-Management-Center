import { providerCollections } from '@/services/api/providerSnapshot';
// Read, replace and cache each collection using the same provider definition.
export const sources = {
  gemini: {
    ...providerCollections.gemini,
    read: 'getGeminiKeys',
    save: 'saveGeminiKeys',
    deleted: 'gemini_key_deleted',
  },
  interactions: {
    ...providerCollections.interactions,
    read: 'getInteractionsKeys',
    save: 'saveInteractionsKeys',
    deleted: 'interactions_key_deleted',
  },
  codex: {
    ...providerCollections.codex,
    read: 'getCodexConfigs',
    save: 'saveCodexConfigs',
    deleted: 'codex_config_deleted',
  },
  claude: {
    ...providerCollections.claude,
    read: 'getClaudeConfigs',
    save: 'saveClaudeConfigs',
    deleted: 'claude_config_deleted',
  },
  vertex: {
    ...providerCollections.vertex,
    read: 'getVertexConfigs',
    save: 'saveVertexConfigs',
    deleted: 'vertex_config_deleted',
  },
  xai: {
    ...providerCollections.xai,
    read: 'getXaiConfigs',
    save: 'saveXaiConfigs',
    deleted: 'xai_config_deleted',
  },
  openai: {
    ...providerCollections.openai,
    read: 'getOpenAIProviders',
    deleted: 'openai_provider_deleted',
  },
} as const;

// The xAI list has a dedicated page and shares the same edit and write safeguards.
export type ListFamily = keyof typeof sources;
export type KeyFamily = Exclude<ListFamily, 'openai'>;
