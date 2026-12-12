import { useConfigStore } from '@/stores/useConfigStore';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { hasDirtyConfigField } from '@/features/config/settingsFields';
import { ToggleRow, SectionGrid, PageGroup, FieldShell } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function AffinitySettings({
  values,
  disabled,
  dirtyFields,
  onChange,
  activePageId,
  focusTarget,
  spilloverSupported,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const rebindSupported = useConfigStore(
    (state) => state.config?.raw?.['session-affinity-rebind-supported'] === true
  );

  const sessionSettingsDirty = hasDirtyConfigField(dirtyFields, [
    'routingSessionAffinity',
    'routingSessionAffinityUseHistory',
    'routingSessionAffinityAcrossPriorities',
    'routingRebind',
    'routingNeverModels',
    'routingSessionAffinityCapacitySpillover',
    'routingSessionAffinitySubagents',
    'routingSessionAffinityLCP',
    'routingSessionAffinityFailover',
    'routingSessionAffinityTTL',
    'forceModelPrefix',
    'wsAuth',
  ]);
  return (
    <>
      <PageGroup active={activePageId === 'global-network'}>
        <SettingsDisclosure
          id="config-network-session"
          title={t('config_management.settings_center.disclosures.session_access.title')}
          description={t(
            'config_management.settings_center.disclosures.session_access.description'
          )}
          focusTarget={focusTarget}
          targetIds={[
            'config-force-model-prefix',
            'config-session-affinity',
            'config-session-affinity-use-history',
            'config-rebind-policy',
            'config-session-affinity-capacity-spillover',
            'config-session-affinity-across-priorities',
            'config-session-affinity-subagents',
            'config-session-affinity-lcp',
            'config-ws-auth',
          ]}
          dirty={sessionSettingsDirty}
        >
          <SectionGrid>
            <div id="config-force-model-prefix" className={styles.pageGroup}>
              <ToggleRow
                title={t('config_management.visual.sections.network.force_model_prefix')}
                description={t('config_management.visual.sections.network.force_model_prefix_desc')}
                checked={values.forceModelPrefix}
                disabled={disabled}
                onChange={(forceModelPrefix) => onChange({ forceModelPrefix })}
              />
            </div>
            <div id="config-session-affinity" className={styles.pageGroup}>
              <ToggleRow
                title={t('config_management.visual.sections.network.session_affinity')}
                checked={values.routingSessionAffinity}
                disabled={disabled}
                onChange={(routingSessionAffinity) => onChange({ routingSessionAffinity })}
              />
              <ToggleRow
                title={t('config_management.visual.sections.network.session_affinity_failover')}
                description={t(
                  'config_management.visual.sections.network.session_affinity_failover_desc'
                )}
                checked={values.routingSessionAffinityFailover}
                disabled={disabled}
                onChange={(routingSessionAffinityFailover) =>
                  onChange({ routingSessionAffinityFailover })
                }
              />
            </div>
            {rebindSupported && (
              <div id="config-rebind-policy" className={styles.pageGroup}>
                <FieldShell
                  labelId="rebind-policy"
                  label={t('route_policy.policy')}
                  hint={t('route_policy.policy_hint')}
                >
                  <Select
                    ariaLabelledBy="rebind-policy"
                    value={values.routingRebind}
                    options={(['any', 'quota', 'never'] as const).map((value) => ({
                      value,
                      label: t(`route_policy.${value}`),
                    }))}
                    disabled={
                      disabled ||
                      !values.routingSessionAffinity ||
                      !values.routingSessionAffinityFailover
                    }
                    onChange={(value) =>
                      onChange({ routingRebind: value as typeof values.routingRebind })
                    }
                  />
                </FieldShell>
                <FieldShell
                  htmlFor="never-models"
                  label={t('route_policy.models')}
                  hint={t('route_policy.models_hint')}
                >
                  <textarea
                    className={`input ${styles.fieldTextarea}`}
                    rows={3}
                    id="never-models"
                    disabled={
                      disabled ||
                      !values.routingSessionAffinity ||
                      !values.routingSessionAffinityFailover
                    }
                    value={values.routingNeverModels}
                    onChange={(e) => onChange({ routingNeverModels: e.target.value })}
                  />
                </FieldShell>
              </div>
            )}
            {spilloverSupported && (
              <div id="config-session-affinity-capacity-spillover" className={styles.pageGroup}>
                <ToggleRow
                  title={t('fill_order.spillover')}
                  description={t('fill_order.spillover_hint')}
                  checked={values.routingSessionAffinityCapacitySpillover}
                  disabled={disabled}
                  onChange={(routingSessionAffinityCapacitySpillover) =>
                    onChange({ routingSessionAffinityCapacitySpillover })
                  }
                />
              </div>
            )}
            <div id="config-session-affinity-across-priorities" className={styles.pageGroup}>
              <ToggleRow
                title={t(
                  'config_management.visual.sections.network.session_affinity_across_priorities'
                )}
                description={t(
                  'config_management.visual.sections.network.session_affinity_across_priorities_desc'
                )}
                checked={values.routingSessionAffinityAcrossPriorities}
                disabled={disabled}
                onChange={(routingSessionAffinityAcrossPriorities) =>
                  onChange({ routingSessionAffinityAcrossPriorities })
                }
              />
            </div>
            <div id="config-session-affinity-use-history" className={styles.pageGroup}>
              <ToggleRow
                title={t('config_management.visual.sections.network.session_affinity_use_history')}
                description={t(
                  'config_management.visual.sections.network.session_affinity_use_history_desc'
                )}
                checked={values.routingSessionAffinityUseHistory}
                disabled={disabled}
                onChange={(routingSessionAffinityUseHistory) =>
                  onChange({ routingSessionAffinityUseHistory })
                }
              />
            </div>
            <div id="config-session-affinity-subagents" className={styles.pageGroup}>
              <ToggleRow
                title={t('config_management.visual.sections.network.session_affinity_subagents')}
                description={t(
                  'config_management.visual.sections.network.session_affinity_subagents_desc'
                )}
                checked={values.routingSessionAffinitySubagents}
                disabled={disabled}
                onChange={(routingSessionAffinitySubagents) =>
                  onChange({ routingSessionAffinitySubagents })
                }
              />
            </div>
            <div
              id="config-session-affinity-lcp"
              className={`${styles.pageGroup} ${!values.routingSessionAffinityUseHistory ? styles.historyPolicyPaused : ''}`}
            >
              <ToggleRow
                title={t('config_management.visual.sections.network.session_affinity_lcp')}
                description={t(
                  'config_management.visual.sections.network.session_affinity_lcp_desc'
                )}
                notice={
                  !values.routingSessionAffinityUseHistory
                    ? t('config_management.visual.sections.network.session_affinity_lcp_paused')
                    : undefined
                }
                checked={values.routingSessionAffinityLCP}
                disabled={disabled || !values.routingSessionAffinityUseHistory}
                onChange={(routingSessionAffinityLCP) => onChange({ routingSessionAffinityLCP })}
              />
            </div>
            <Input
              label={t('config_management.visual.sections.network.session_affinity_ttl')}
              placeholder="1h"
              value={values.routingSessionAffinityTTL}
              onChange={(e) => onChange({ routingSessionAffinityTTL: e.target.value })}
              disabled={disabled}
            />
            <div id="config-ws-auth" className={styles.pageGroup}>
              <ToggleRow
                title={t('config_management.visual.sections.network.ws_auth')}
                description={t('config_management.visual.sections.network.ws_auth_desc')}
                checked={values.wsAuth}
                disabled={disabled}
                onChange={(wsAuth) => onChange({ wsAuth })}
              />
            </div>
          </SectionGrid>
        </SettingsDisclosure>
      </PageGroup>
    </>
  );
}
