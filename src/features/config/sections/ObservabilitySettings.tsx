import { useConfigStore } from '@/stores/useConfigStore';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { IconDiamond } from '@/components/ui/icons';
import { ConfigSection } from '@/components/config/ConfigSection';
import type { VisualConfigValues } from '@/types/visualConfig';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage } from '@/features/config/settingsFields';
import { ToggleRow, SectionGrid, SectionStack, FieldShell } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function ObservabilitySettings({
  values,
  validationErrors,
  disabled,
  onChange,
  activePageId,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const logsMaxSizeError = getValidationMessage(t, validationErrors?.logsMaxTotalSizeMb);

  const logsRetentionDaysError = getValidationMessage(t, validationErrors?.logsRetentionDays);

  const usageStatisticsPersistIntervalError = getValidationMessage(
    t,
    validationErrors?.usageStatisticsPersistIntervalSeconds
  );

  const usageStatisticsDetailRetentionDaysError = getValidationMessage(
    t,
    validationErrors?.usageStatisticsDetailRetentionDays
  );

  const usageStatisticsMaxStorageMegabytesError = getValidationMessage(
    t,
    validationErrors?.usageStatisticsMaxStorageMegabytes
  );

  const usageIdsSupported = useConfigStore(
    (state) => typeof state.config?.raw?.['usage-correlation-id-mode'] === 'string'
  );
  return (
    <>
      <ConfigSection
        id="system"
        hidden={activePageId !== 'global-observability'}
        icon={<IconDiamond size={16} />}
        title={t('config_management.visual.sections.system.title')}
        description={t('config_management.visual.sections.system.description')}
      >
        <SectionStack>
          <SectionGrid>
            <div id="config-system-mode" className={styles.pageGroup}>
              <ToggleRow
                title={t('config_management.visual.sections.system.debug')}
                description={t('config_management.visual.sections.system.debug_desc')}
                checked={values.debug}
                disabled={disabled}
                onChange={(debug) => onChange({ debug })}
              />
              <ToggleRow
                title={t('config_management.visual.sections.system.commercial_mode')}
                description={t('config_management.visual.sections.system.commercial_mode_desc')}
                checked={values.commercialMode}
                disabled={disabled}
                onChange={(commercialMode) => onChange({ commercialMode })}
              />
            </div>
            <div id="config-logging" className={styles.pageGroup}>
              <ToggleRow
                title={t('config_management.visual.sections.system.logging_to_file')}
                description={t('config_management.visual.sections.system.logging_to_file_desc')}
                checked={values.loggingToFile}
                disabled={disabled}
                onChange={(loggingToFile) => onChange({ loggingToFile })}
              />
            </div>
            <div id="config-usage-statistics" className={styles.pageGroup}>
              <ToggleRow
                title={t('config_management.visual.sections.system.usage_statistics')}
                description={t('config_management.visual.sections.system.usage_statistics_desc')}
                checked={values.usageStatisticsEnabled}
                disabled={disabled}
                onChange={(usageStatisticsEnabled) => onChange({ usageStatisticsEnabled })}
              />
              <ToggleRow
                title={t('config_management.visual.sections.system.usage_statistics_persistence')}
                description={t(
                  'config_management.visual.sections.system.usage_statistics_persistence_desc'
                )}
                checked={values.usageStatisticsPersistenceEnabled}
                disabled={disabled}
                onChange={(usageStatisticsPersistenceEnabled) =>
                  onChange({ usageStatisticsPersistenceEnabled })
                }
              />
              {usageIdsSupported && (
                <FieldShell
                  label={t('config_management.visual.sections.system.usage_id_mode')}
                  hint={t('config_management.visual.sections.system.usage_id_hint')}
                >
                  <Select
                    ariaLabel={t('config_management.visual.sections.system.usage_id_mode')}
                    value={values.usageCorrelationIdMode}
                    options={['masked', 'raw', 'off'].map((value) => ({
                      value,
                      label: t(`config_management.visual.sections.system.usage_id_${value}`),
                    }))}
                    disabled={disabled}
                    onChange={(value) =>
                      onChange({
                        usageCorrelationIdMode:
                          value as VisualConfigValues['usageCorrelationIdMode'],
                      })
                    }
                  />
                </FieldShell>
              )}
            </div>
            <div id="config-pprof" className={styles.pageGroup}>
              <ToggleRow
                title={t('config_management.visual.sections.system.pprof_enable')}
                description={t('config_management.visual.sections.system.pprof_enable_desc')}
                checked={values.pprofEnable}
                disabled={disabled}
                onChange={(pprofEnable) => onChange({ pprofEnable })}
              />
            </div>
          </SectionGrid>

          <SectionGrid>
            <Input
              label={t('config_management.visual.sections.system.logs_max_size')}
              type="number"
              min={0}
              placeholder="0"
              value={values.logsMaxTotalSizeMb}
              onChange={(e) => onChange({ logsMaxTotalSizeMb: e.target.value })}
              disabled={disabled}
              error={logsMaxSizeError}
            />
            <Input
              label={t('config_management.visual.sections.system.logs_retention_days')}
              type="number"
              min={0}
              placeholder="0"
              value={values.logsRetentionDays}
              onChange={(e) => onChange({ logsRetentionDays: e.target.value })}
              disabled={disabled}
              hint={t('config_management.visual.sections.system.logs_retention_days_desc')}
              error={logsRetentionDaysError}
            />
            <Input
              label={t('config_management.visual.sections.system.usage_statistics_persist')}
              type="number"
              min={0}
              placeholder="0"
              value={values.usageStatisticsPersistIntervalSeconds}
              onChange={(e) => onChange({ usageStatisticsPersistIntervalSeconds: e.target.value })}
              disabled={disabled}
              hint={t('config_management.visual.sections.system.usage_statistics_persist_desc')}
              error={usageStatisticsPersistIntervalError}
            />
            <Input
              label={t('config_management.visual.sections.system.usage_statistics_retention_days')}
              type="number"
              min={0}
              placeholder="0"
              value={values.usageStatisticsDetailRetentionDays}
              onChange={(e) => onChange({ usageStatisticsDetailRetentionDays: e.target.value })}
              disabled={disabled}
              hint={t(
                'config_management.visual.sections.system.usage_statistics_retention_days_desc'
              )}
              error={usageStatisticsDetailRetentionDaysError}
            />
            <Input
              label={t('config_management.visual.sections.system.usage_statistics_max_storage')}
              type="number"
              min={0}
              placeholder="0"
              value={values.usageStatisticsMaxStorageMegabytes}
              onChange={(e) => onChange({ usageStatisticsMaxStorageMegabytes: e.target.value })}
              disabled={disabled}
              hint={t('config_management.visual.sections.system.usage_statistics_max_storage_desc')}
              error={usageStatisticsMaxStorageMegabytesError}
            />
            <Input
              label={t('config_management.visual.sections.system.pprof_addr')}
              placeholder="127.0.0.1:8316"
              value={values.pprofAddr}
              onChange={(e) => onChange({ pprofAddr: e.target.value })}
              disabled={disabled || !values.pprofEnable}
              hint={t('config_management.visual.sections.system.pprof_addr_desc')}
            />
          </SectionGrid>
        </SectionStack>
      </ConfigSection>
    </>
  );
}
