// Read, replace and cache each collection using the same provider definition.
export const sources = {
  gemini: {
    field: 'geminiApiKeys',
    section: 'gemini-api-key',
    read: 'getGeminiKeys',
    save: 'saveGeminiKeys',
    remove: 'deleteGeminiKey',
    deleted: 'gemini_key_deleted',
  },
  interactions: {
    field: 'interactionsApiKeys',
    section: 'interactions-api-key',
    read: 'getInteractionsKeys',
    save: 'saveInteractionsKeys',
    remove: 'deleteInteractionsKey',
    deleted: 'interactions_key_deleted',
  },
  codex: {
    field: 'codexApiKeys',
    section: 'codex-api-key',
    read: 'getCodexConfigs',
    save: 'saveCodexConfigs',
    remove: 'deleteCodexConfig',
    deleted: 'codex_config_deleted',
  },
  claude: {
    field: 'claudeApiKeys',
    section: 'claude-api-key',
    read: 'getClaudeConfigs',
    save: 'saveClaudeConfigs',
    remove: 'deleteClaudeConfig',
    deleted: 'claude_config_deleted',
  },
  vertex: {
    field: 'vertexApiKeys',
    section: 'vertex-api-key',
    read: 'getVertexConfigs',
    save: 'saveVertexConfigs',
    remove: 'deleteVertexConfig',
    deleted: 'vertex_config_deleted',
  },
  openai: {
    field: 'openaiCompatibility',
    section: 'openai-compatibility',
    read: 'getOpenAIProviders',
    deleted: 'openai_provider_deleted',
  },
} as const;
