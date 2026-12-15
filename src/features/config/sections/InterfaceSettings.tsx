import { readTrafficVisibility } from '@/features/traffic/visibility';
import { useTranslation } from 'react-i18next';
import { IconEye } from '@/components/ui/icons';
import { ConfigSection } from '@/components/config/ConfigSection';
import { useFrontendFeatureStore } from '@/stores';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { ToggleRow, SectionStack } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function InterfaceSettings({
  values,
  disabled,
  onChange,
  activePageId,
  credentialUsageCostSupported,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const codexAgentIdentityConversionVisible = useFrontendFeatureStore(
    (state) => state.visibility.codexAgentIdentityConversion
  );

  const setFrontendFeatureVisible = useFrontendFeatureStore((state) => state.setFeatureVisible);

  const trafficVisibility = values.trafficVisibility ?? readTrafficVisibility(undefined);
  return (
    <>
      <ConfigSection
        id="config-traffic-visibility"
        hidden={activePageId !== 'global-interface'}
        icon={<IconEye size={16} />}
        title={t('traffic.visibility_title')}
        description={t('traffic.visibility_server')}
      >
        <SectionStack>
          <ToggleRow
            title={t('traffic.show_keys')}
            description={t('traffic.visibility_hint')}
            checked={trafficVisibility.apiKeyTraffic}
            disabled={disabled}
            onChange={(visible) =>
              onChange({ trafficVisibility: { ...trafficVisibility, apiKeyTraffic: visible } })
            }
          />
          <ToggleRow
            title={t('traffic.show_credentials')}
            description={t('traffic.credential_visibility_hint')}
            checked={trafficVisibility.credentialTraffic}
            disabled={disabled}
            onChange={(visible) =>
              onChange({ trafficVisibility: { ...trafficVisibility, credentialTraffic: visible } })
            }
          />
          {credentialUsageCostSupported && (
            <ToggleRow
              id="config-credential-usage-cost"
              title={t('traffic.show_credential_cost')}
              description={t('traffic.credential_cost_hint')}
              checked={values.credentialUsageCost}
              disabled={disabled}
              onChange={(credentialUsageCost) => onChange({ credentialUsageCost })}
            />
          )}
        </SectionStack>
      </ConfigSection>
      <ConfigSection
        id="config-frontend-features"
        hidden={activePageId !== 'global-interface'}
        icon={<IconEye size={16} />}
        title={t('config_management.settings_center.frontend_features.title')}
        description={t('config_management.settings_center.frontend_features.description')}
      >
        <SectionStack>
          <div className={styles.localPreferenceNotice}>
            {t('config_management.settings_center.frontend_features.local_only')}
          </div>
          <ToggleRow
            title={t('config_management.settings_center.frontend_features.codex_agent_identity')}
            description={t(
              'config_management.settings_center.frontend_features.codex_agent_identity_description'
            )}
            checked={codexAgentIdentityConversionVisible}
            onChange={(visible) =>
              setFrontendFeatureVisible('codexAgentIdentityConversion', visible)
            }
          />
        </SectionStack>
      </ConfigSection>
    </>
  );
}
