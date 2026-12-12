import { useTranslation } from 'react-i18next';
import { useConfigStore } from '@/stores/useConfigStore';
import { Link } from 'react-router-dom';
import { ConfigHelp } from '@/components/config/ConfigHelp';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { TierSelect } from '@/components/providers/ServiceTierPolicy';
import { IconChevronRight } from '@/components/ui/icons';
import type { VisualConfigValues } from '@/types/visualConfig';
import { prioritySection, tierSection } from '../findSettings';
import type { SettingsSectionProps } from '../settingsTypes';
import styles from './TierSettings.module.scss';

function tierPayloadTarget(values: VisualConfigValues, replacements: boolean) {
  const matches = (path: string) => path.trim() === 'service_tier';
  const modifiesTier = [
    values.payloadDefaultRules,
    values.payloadDefaultRawRules,
    values.payloadOverrideRules,
    values.payloadOverrideRawRules,
  ].some((rules) => rules.some((rule) => rule.params.some((p) => matches(p.path))));
  if (modifiesTier || values.payloadFilterRules.some((rule) => rule.params.some(matches)))
    return 'config-payload-rules';
  if (
    replacements &&
    values.payloadReplaceRules.some(
      (rule) => rule.role === 'paths' && rule.paths.split(/[\s,]+/).some(matches)
    )
  )
    return 'config-payload-replace';
}

export function TierSettings({
  values,
  dirtyFields,
  onChange,
  focusTarget,
  disabled,
  jumpTo,
  showReplacements,
}: SettingsSectionProps) {
  const { t } = useTranslation();
  const apiSupported = useConfigStore(
    (s) => s.config?.raw?.['api-credential-management-supported'] === true
  );
  const policy = values.routingServiceTierPolicy;
  const global = t(policy === 'inherit' ? 'tier_policy.inherit_legacy' : 'tier_policy.' + policy);
  const rules = values.routingPriorityOverrides.filter((rule) =>
    /^-?\d+$/.test(rule.priority.trim())
  );
  const payload = tierPayloadTarget(values, showReplacements);
  const arrow = <IconChevronRight size={14} aria-hidden="true" />;
  const goPriority = (priority?: string) =>
    jumpTo({
      pageId: 'global-network',
      targetId: prioritySection,
      priority,
      field: priority === undefined ? undefined : 'tier',
    });
  const goClient = (targetId: string) => jumpTo({ pageId: 'provider-codex', targetId });
  return (
    <SettingsDisclosure
      id={tierSection}
      title={t('settings_hub.tier')}
      focusTarget={focusTarget}
      dirty={dirtyFields.includes('routingServiceTierPolicy')}
      summary={global}
    >
      <div className={styles.content}>
        <div className={styles.global}>
          <div className={styles.label}>
            <label htmlFor="routing-service-tier-select">{t('settings_hub.global_tier')}</label>
            <ConfigHelp
              compact
              title={t('tier_policy.title')}
              text={t('tier_policy.global_hint')}
            />
          </div>
          <TierSelect
            id="routing-service-tier-select"
            value={policy}
            disabled={disabled}
            inheritLabel={t('tier_policy.inherit_legacy')}
            onChange={(routingServiceTierPolicy) => onChange({ routingServiceTierPolicy })}
          />
        </div>
        {policy === 'force-fast' && <p className={styles.note}>{t('settings_hub.policy_hint')}</p>}
        <div className={styles.rulesHeading}>
          <h4>{t('settings_hub.levels')}</h4>
          <button className={styles.link} type="button" onClick={() => goPriority()}>
            {t(rules.length ? 'settings_hub.rules' : 'settings_hub.new_rule')}
            {arrow}
          </button>
        </div>
        {rules.length > 0 && (
          <div className={styles.rows}>
            {rules.map((rule) => (
              <button
                key={rule.clientId}
                type="button"
                className={styles.row}
                onClick={() => goPriority(rule.priority.trim())}
              >
                <span>{t('settings_hub.priority', { value: rule.priority })}</span>
                <span className={styles.value}>
                  {rule.serviceTierPolicy && rule.serviceTierPolicy !== 'inherit' ? (
                    t('tier_policy.' + rule.serviceTierPolicy)
                  ) : (
                    <>
                      {t('tier_policy.source_global')} · {global}
                    </>
                  )}
                  {arrow}
                </span>
              </button>
            ))}
          </div>
        )}
        <div className={styles.line}>
          <span>{t('settings_hub.channels')}</span>
          <span className={styles.links}>
            <Link to="/auth-files?provider=codex" className={styles.link}>
              {t('settings_hub.credentials')}
              {arrow}
            </Link>
            {apiSupported && (
              <Link to="/auth-files?source=api" className={styles.link}>
                {t('settings_hub.channels_api')}
                {arrow}
              </Link>
            )}
          </span>
        </div>
        <div className={styles.line}>
          <span>{t('settings_hub.tiers_client')}</span>
          <div className={styles.links}>
            <button
              type="button"
              className={styles.link}
              onClick={() => goClient('config-codex-service-tier')}
            >
              {t(
                values.codexAllowClientServiceTier
                  ? 'settings_hub.client_on'
                  : 'settings_hub.client_off'
              )}
              {arrow}
            </button>
            <button
              type="button"
              className={styles.link}
              onClick={() => goClient('config-codex-service-tier-rules')}
            >
              {t('settings_hub.client_rules', { count: values.codexServiceTierRules.length })}
              {arrow}
            </button>
          </div>
        </div>
        {payload && (
          <div className={styles.line}>
            <span className={styles.note}>{t('settings_hub.payload_conflict')}</span>
            <button
              type="button"
              className={styles.link}
              onClick={() => jumpTo({ pageId: 'advanced-payload', targetId: payload })}
            >
              Payload{arrow}
            </button>
          </div>
        )}
      </div>
    </SettingsDisclosure>
  );
}
