import { CodexServiceTiersEditor } from '@/components/config/CodexServiceTiersEditor';
import { type CodexClientTools } from '@/utils/codexClientTools';
import { CodexQuotaAutoDisableEditor } from '@/components/config/CodexQuotaAutoDisableEditor';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { ToggleRow, SectionGrid, PageGroup } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function CodexRequestSettings({
  values,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  activePageId,
  focusTarget,
  steeringSupported,
  streamTimeoutSupported,
  networkSupported,
  showToolSearch,
  showApplyPatch,
  showSessionInstructions,
  showSearchCache,
  countErrors,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const clientTools = values.codexClientTools;

  const changeClientTools = (patch: Partial<CodexClientTools>) =>
    onChange({ codexClientTools: { ...clientTools, ...patch } });
  return (
    <>
      <PageGroup active={activePageId === 'provider-codex'}>
        <SettingsDisclosure
          id="config-codex-request-policies"
          title={t('config_management.settings_center.codex_groups.requests')}
          description={t('config_management.settings_center.codex_groups.requests_desc')}
          focusTarget={focusTarget}
          targetIds={[
            'config-codex-service-tier',
            'config-codex-service-tier-rules',
            'config-codex-request-compression',
            'config-codex-prompt-cache',
            'config-codex-stream-bootstrap',
            'config-codex-stream-timeout',
            'config-codex-response-steering',
            'config-codex-input-token-estimate',
            'config-codex-quota-observation',
            'config-codex-quota-auto-disable',
          ]}
          dirty={hasDirtyConfigField(dirtyFields, [
            'codexAllowClientServiceTier',
            'codexServiceTierRules',
            'codexUpstreamRequestCompression',
            'codexPassthroughPromptCacheKey',
            'codexStreamBootstrapBuffering',
            'codexStreamBootstrapTimeout',
            'codexResponseSteering',
            'codexEstimateClaudeInputTokens',
            'codexObserveQuota',
            'codexQuotaAutoDisable',
          ])}
          errorCount={countErrors([
            'codexServiceTierRules',
            'codexQuotaAutoDisable',
            'codexStreamBootstrapTimeout',
          ])}
        >
          <SectionGrid>
            <div id="config-codex-service-tier">
              <ToggleRow
                title={t(
                  'config_management.visual.sections.network.codex_allow_client_service_tier'
                )}
                description={t(
                  'config_management.visual.sections.network.codex_allow_client_service_tier_desc'
                )}
                checked={values.codexAllowClientServiceTier}
                disabled={disabled}
                onChange={(codexAllowClientServiceTier) =>
                  onChange({ codexAllowClientServiceTier })
                }
              />
            </div>
            <div id="config-codex-request-compression">
              <ToggleRow
                title={t(
                  'config_management.visual.sections.network.codex_upstream_request_compression'
                )}
                description={t(
                  networkSupported
                    ? 'network_settings.request_hint'
                    : 'config_management.visual.sections.network.codex_upstream_request_compression_desc'
                )}
                checked={values.codexUpstreamRequestCompression === 'zstd'}
                disabled={disabled}
                onChange={(enabled) =>
                  onChange({ codexUpstreamRequestCompression: enabled ? 'zstd' : 'off' })
                }
              />
            </div>
            <div id="config-codex-prompt-cache">
              <ToggleRow
                title={t(
                  'config_management.visual.sections.network.codex_passthrough_prompt_cache_key'
                )}
                description={t(
                  'config_management.visual.sections.network.codex_passthrough_prompt_cache_key_desc'
                )}
                checked={values.codexPassthroughPromptCacheKey}
                disabled={disabled}
                onChange={(codexPassthroughPromptCacheKey) =>
                  onChange({ codexPassthroughPromptCacheKey })
                }
              />
            </div>

            <div id="config-codex-stream-bootstrap">
              <ToggleRow
                title={t(
                  'config_management.visual.sections.network.codex_stream_bootstrap_buffering'
                )}
                description={t(
                  'config_management.visual.sections.network.codex_stream_bootstrap_buffering_desc'
                )}
                checked={values.codexStreamBootstrapBuffering}
                disabled={disabled}
                onChange={(codexStreamBootstrapBuffering) =>
                  onChange({ codexStreamBootstrapBuffering })
                }
              />
            </div>

            {streamTimeoutSupported && (
              <Input
                id="config-codex-stream-timeout"
                label={t(
                  'config_management.visual.sections.network.codex_stream_bootstrap_timeout'
                )}
                hint={t(
                  'config_management.visual.sections.network.codex_stream_bootstrap_timeout_desc'
                )}
                placeholder="20s"
                value={values.codexStreamBootstrapTimeout}
                disabled={disabled || !values.codexStreamBootstrapBuffering}
                error={getValidationMessage(t, validationErrors?.codexStreamBootstrapTimeout)}
                onChange={(event) => onChange({ codexStreamBootstrapTimeout: event.target.value })}
              />
            )}

            {steeringSupported && (
              <div id="config-codex-response-steering">
                <ToggleRow
                  title={t('config_management.visual.sections.network.codex_response_steering')}
                  description={t(
                    'config_management.visual.sections.network.codex_response_steering_desc'
                  )}
                  checked={values.codexResponseSteering}
                  disabled={disabled}
                  onChange={(codexResponseSteering) => onChange({ codexResponseSteering })}
                />
              </div>
            )}

            <div id="config-codex-input-token-estimate">
              <ToggleRow
                title={t(
                  'config_management.visual.sections.network.codex_estimate_claude_input_tokens'
                )}
                description={t(
                  'config_management.visual.sections.network.codex_estimate_claude_input_tokens_desc'
                )}
                checked={values.codexEstimateClaudeInputTokens}
                disabled={disabled}
                onChange={(codexEstimateClaudeInputTokens) =>
                  onChange({ codexEstimateClaudeInputTokens })
                }
              />
            </div>

            <div id="config-codex-quota-observation">
              <ToggleRow
                title={t('config_management.visual.sections.network.codex_observe_quota')}
                description={t(
                  'config_management.visual.sections.network.codex_observe_quota_desc'
                )}
                checked={values.codexObserveQuota}
                disabled={disabled}
                onChange={(codexObserveQuota) => onChange({ codexObserveQuota })}
              />
            </div>
          </SectionGrid>
          <CodexServiceTiersEditor
            rules={values.codexServiceTierRules}
            enabled={values.codexAllowClientServiceTier}
            onChange={(codexServiceTierRules) => onChange({ codexServiceTierRules })}
            disabled={disabled}
            focusTarget={focusTarget}
            dirty={hasDirtyConfigField(dirtyFields, ['codexServiceTierRules'])}
          />
          <CodexQuotaAutoDisableEditor
            value={values.codexQuotaAutoDisable}
            observing={values.codexObserveQuota}
            onChange={(codexQuotaAutoDisable) => onChange({ codexQuotaAutoDisable })}
            disabled={disabled}
            focusTarget={focusTarget}
            dirty={hasDirtyConfigField(dirtyFields, ['codexQuotaAutoDisable'])}
          />
        </SettingsDisclosure>
      </PageGroup>

      {(showToolSearch || showApplyPatch || showSearchCache || showSessionInstructions) && (
        <PageGroup active={activePageId === 'provider-codex'}>
          <SettingsDisclosure
            id="config-codex-client-tools"
            title={t('codex_client_tools.title')}
            description={t('codex_client_tools.description')}
            focusTarget={focusTarget}
            targetIds={[
              'config-codex-tool-search',
              'config-codex-apply-patch',
              'config-codex-search-cache',
              'config-codex-session-instructions',
            ]}
            dirty={hasDirtyConfigField(dirtyFields, ['codexClientTools'])}
            errorCount={countErrors(['codexClientTools.cacheTTL', 'codexClientTools.cacheLimit'])}
          >
            <SectionGrid>
              {showToolSearch && (
                <div id="config-codex-tool-search">
                  <ToggleRow
                    title={t('codex_client_tools.search')}
                    description={t('codex_client_tools.search_hint')}
                    checked={clientTools.toolSearch}
                    disabled={disabled}
                    onChange={(toolSearch) => changeClientTools({ toolSearch })}
                  />
                </div>
              )}
              {showApplyPatch && (
                <div id="config-codex-apply-patch">
                  <ToggleRow
                    title={t('codex_client_tools.patch')}
                    description={t('codex_client_tools.patch_hint')}
                    checked={clientTools.applyPatch}
                    disabled={disabled}
                    onChange={(applyPatch) => changeClientTools({ applyPatch })}
                  />
                </div>
              )}
              {showSessionInstructions && (
                <div id="config-codex-session-instructions">
                  <ToggleRow
                    title={t('codex_client_tools.instructions')}
                    description={t('codex_client_tools.instructions_hint')}
                    checked={!clientTools.disableSessionInstructions}
                    disabled={disabled}
                    onChange={(enabled) =>
                      changeClientTools({ disableSessionInstructions: !enabled })
                    }
                  />
                </div>
              )}
              {showSearchCache && (
                <div id="config-codex-search-cache">
                  <ToggleRow
                    title={t('codex_client_tools.cache')}
                    description={t('codex_client_tools.cache_hint')}
                    checked={clientTools.cacheEnabled}
                    disabled={disabled}
                    onChange={(cacheEnabled) => changeClientTools({ cacheEnabled })}
                  />
                </div>
              )}
            </SectionGrid>
            {showSearchCache &&
              (clientTools.cacheEnabled ||
                validationErrors?.['codexClientTools.cacheTTL'] ||
                validationErrors?.['codexClientTools.cacheLimit']) && (
                <SectionGrid>
                  <Input
                    label={t('codex_client_tools.ttl')}
                    hint={t('codex_client_tools.ttl_hint')}
                    value={clientTools.cacheTTL}
                    disabled={disabled}
                    placeholder="24h"
                    error={getValidationMessage(t, validationErrors?.['codexClientTools.cacheTTL'])}
                    onChange={(event) => changeClientTools({ cacheTTL: event.target.value })}
                  />
                  <Input
                    label={t('codex_client_tools.limit')}
                    hint={t('codex_client_tools.limit_hint')}
                    type="number"
                    min={1}
                    max={65536}
                    value={clientTools.cacheLimit}
                    disabled={disabled}
                    error={getValidationMessage(
                      t,
                      validationErrors?.['codexClientTools.cacheLimit']
                    )}
                    onChange={(event) => changeClientTools({ cacheLimit: event.target.value })}
                  />
                </SectionGrid>
              )}
          </SettingsDisclosure>
        </PageGroup>
      )}

      <PageGroup active={activePageId === 'provider-codex'}>
        <SettingsDisclosure
          id="config-codex-collaboration"
          title={t('config_management.settings_center.codex_groups.collaboration')}
          description={t('config_management.settings_center.codex_groups.collaboration_desc')}
          focusTarget={focusTarget}
          targetIds={['config-codex-orphan-delegation', 'config-codex-multi-agent']}
          dirty={hasDirtyConfigField(dirtyFields, [
            'codexOrphanDelegationCompatibility',
            'codexOptimizeMultiAgentV2',
          ])}
        >
          <SectionGrid>
            <div id="config-codex-orphan-delegation">
              <ToggleRow
                title={t(
                  'config_management.visual.sections.network.codex_orphan_delegation_compatibility'
                )}
                description={t(
                  'config_management.visual.sections.network.codex_orphan_delegation_compatibility_desc'
                )}
                checked={values.codexOrphanDelegationCompatibility}
                disabled={disabled}
                onChange={(codexOrphanDelegationCompatibility) =>
                  onChange({ codexOrphanDelegationCompatibility })
                }
              />
            </div>

            <div id="config-codex-multi-agent">
              <ToggleRow
                title={t('config_management.visual.sections.network.codex_optimize_multi_agent_v2')}
                description={t(
                  'config_management.visual.sections.network.codex_optimize_multi_agent_v2_desc'
                )}
                checked={values.codexOptimizeMultiAgentV2}
                disabled={disabled}
                onChange={(codexOptimizeMultiAgentV2) => onChange({ codexOptimizeMultiAgentV2 })}
              />
            </div>
          </SectionGrid>
        </SettingsDisclosure>
      </PageGroup>
    </>
  );
}
