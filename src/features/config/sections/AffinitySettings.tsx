import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { hasDirtyConfigField } from '@/features/config/settingsFields';
import { ToggleRow, SectionGrid, FieldShell } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function AffinitySettings({
  values,
  baselineValues,
  disabled,
  dirtyFields,
  onChange,
  rebindSupported,
  focusTarget,
  spilloverSupported,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const rebindDisabled =
    disabled || !values.routingSessionAffinity || !values.routingSessionAffinityFailover;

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
    <SettingsDisclosure
      id="config-network-session"
      title={t('config_management.settings_center.disclosures.session_access.title')}
      description={t('config_management.settings_center.disclosures.session_access.description')}
      focusTarget={focusTarget}
      targetIds={[
        'config-session-affinity',
        'config-session-affinity-failover',
        'config-session-affinity-capacity-spillover',
        'config-session-affinity-across-priorities',
        'config-session-affinity-subagents',
        'config-session-affinity-use-history',
        'config-session-affinity-lcp',
        'config-force-model-prefix',
        'config-ws-auth',
        'config-session-affinity-ttl',
        'config-rebind-policy',
        'never-models',
      ]}
      dirty={sessionSettingsDirty}
    >
      <SectionGrid>
        <ToggleRow
          id="config-session-affinity"
          title={t('config_management.visual.sections.network.session_affinity')}
          notice={
            values.routingSessionAffinity && baselineValues.legacySessionAffinity
              ? t('config_management.visual.sections.network.session_affinity_legacy')
              : undefined
          }
          checked={values.routingSessionAffinity}
          disabled={disabled}
          onChange={(routingSessionAffinity) => onChange({ routingSessionAffinity })}
        />
        <ToggleRow
          id="config-session-affinity-failover"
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
        {spilloverSupported && (
          <ToggleRow
            id="config-session-affinity-capacity-spillover"
            title={t('fill_order.spillover')}
            description={t('fill_order.spillover_hint')}
            checked={values.routingSessionAffinityCapacitySpillover}
            disabled={disabled}
            onChange={(routingSessionAffinityCapacitySpillover) =>
              onChange({ routingSessionAffinityCapacitySpillover })
            }
          />
        )}
        <ToggleRow
          id="config-session-affinity-across-priorities"
          title={t('config_management.visual.sections.network.session_affinity_across_priorities')}
          description={t(
            'config_management.visual.sections.network.session_affinity_across_priorities_desc'
          )}
          checked={values.routingSessionAffinityAcrossPriorities}
          disabled={disabled}
          onChange={(routingSessionAffinityAcrossPriorities) =>
            onChange({ routingSessionAffinityAcrossPriorities })
          }
        />
        <ToggleRow
          id="config-session-affinity-subagents"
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
        <ToggleRow
          id="config-session-affinity-use-history"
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
        <ToggleRow
          id="config-session-affinity-lcp"
          title={t('config_management.visual.sections.network.session_affinity_lcp')}
          description={t('config_management.visual.sections.network.session_affinity_lcp_desc')}
          notice={
            !values.routingSessionAffinityUseHistory
              ? t('config_management.visual.sections.network.session_affinity_lcp_paused')
              : undefined
          }
          checked={values.routingSessionAffinityLCP}
          disabled={disabled || !values.routingSessionAffinityUseHistory}
          onChange={(routingSessionAffinityLCP) => onChange({ routingSessionAffinityLCP })}
        />
        <ToggleRow
          id="config-force-model-prefix"
          title={t('config_management.visual.sections.network.force_model_prefix')}
          description={t('config_management.visual.sections.network.force_model_prefix_desc')}
          checked={values.forceModelPrefix}
          disabled={disabled}
          onChange={(forceModelPrefix) => onChange({ forceModelPrefix })}
        />
        <ToggleRow
          id="config-ws-auth"
          title={t('config_management.visual.sections.network.ws_auth')}
          description={t('config_management.visual.sections.network.ws_auth_desc')}
          checked={values.wsAuth}
          disabled={disabled}
          onChange={(wsAuth) => onChange({ wsAuth })}
        />
      </SectionGrid>
      <SectionGrid>
        <Input
          id="config-session-affinity-ttl"
          label={t('config_management.visual.sections.network.session_affinity_ttl')}
          placeholder="1h"
          value={values.routingSessionAffinityTTL}
          onChange={(e) => onChange({ routingSessionAffinityTTL: e.target.value })}
          disabled={disabled}
        />
        {rebindSupported && (
          <FieldShell
            compactHint
            labelId="rebind-policy"
            htmlFor="config-rebind-policy"
            hintId="rebind-policy-hint"
            label={t('route_policy.policy')}
            hint={t('route_policy.policy_hint')}
          >
            <Select
              id="config-rebind-policy"
              ariaDescribedBy="rebind-policy-hint"
              ariaLabelledBy="rebind-policy"
              value={values.routingRebind}
              options={(['any', 'quota', 'never'] as const).map((value) => ({
                value,
                label: t(`route_policy.${value}`),
              }))}
              disabled={rebindDisabled}
              onChange={(value) =>
                onChange({ routingRebind: value as typeof values.routingRebind })
              }
            />
          </FieldShell>
        )}
      </SectionGrid>
      {rebindSupported && (
        <FieldShell
          compactHint
          htmlFor="never-models"
          hintId="never-models-hint"
          label={t('route_policy.models')}
          hint={t('route_policy.models_hint')}
        >
          <textarea
            className={`input ${styles.fieldTextarea}`}
            rows={3}
            aria-describedby="never-models-hint"
            id="never-models"
            disabled={rebindDisabled}
            value={values.routingNeverModels}
            onChange={(e) => onChange({ routingNeverModels: e.target.value })}
          />
        </FieldShell>
      )}
    </SettingsDisclosure>
  );
}
