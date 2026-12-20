// Strict boolean policies with a false default. Each row binds the form field,
// canonical YAML key and legacy/API name. Different defaults stay explicit.
export const codexBooleanPolicies = [
  ['codexAllowClientServiceTier', 'allow-client-service-tier', 'allowClientServiceTier'],
  ['codexPassthroughPromptCacheKey', 'passthrough-prompt-cache-key', 'passthroughPromptCacheKey'],
  ['codexStreamBootstrapBuffering', 'stream-bootstrap-buffering', 'streamBootstrapBuffering'],
  ['codexResponseSteering', 'response-steering', 'responseSteering'],
  ['codexEstimateClaudeInputTokens', 'estimate-claude-input-tokens', 'estimateClaudeInputTokens'],
  ['codexObserveQuota', 'observe-quota', 'observeQuota'],
  [
    'codexOrphanDelegationCompatibility',
    'orphan-delegation-compatibility',
    'orphanDelegationCompatibility',
  ],
  ['codexOptimizeMultiAgentV2', 'optimize-multi-agent-v2', 'optimizeMultiAgentV2'],
] as const;

export const codexPolicyFields = codexBooleanPolicies.map(([field]) => field);
export type CodexPolicyValues = Record<(typeof codexBooleanPolicies)[number][0], boolean>;
export type CodexPolicySettings = Partial<
  Record<(typeof codexBooleanPolicies)[number][2], boolean>
>;
