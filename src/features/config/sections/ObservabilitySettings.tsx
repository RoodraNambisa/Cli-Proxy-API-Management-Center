import { useTranslation } from 'react-i18next';
import { ConfigSection } from '@/components/config/ConfigSection';
import { Select } from '@/components/ui/Select';
import { IconChartLine, IconDiamond, IconTimer } from '@/components/ui/icons';
import { FieldShell, SettingInput, ToggleRow } from '@/features/config/SettingsLayout';
import { getValidationMessage } from '@/features/config/settingsFields';
import type { SettingsSectionProps } from '@/features/config/settingsTypes';
import { usageMemoryFields } from '@/features/config/usageMemory';
import { useConfigStore } from '@/stores/useConfigStore';
import type { VisualConfigValues } from '@/types/visualConfig';
import styles from './ObservabilitySettings.module.scss';

const system = 'config_management.visual.sections.system';
const usageId = 'config-usage-correlation-id-mode';
const memoryPolicyId = 'config-usage-memory-policy';

export function ObservabilitySettings({
  values,
  baselineValues,
  validationErrors,
  disabled,
  onChange,
  activePageId,
  focusTarget,
  usageMemoryRetentionSupported,
}: SettingsSectionProps) {
  const { t } = useTranslation();
  const usageIdsSupported = useConfigStore(
    (state) => typeof state.config?.raw?.['usage-correlation-id-mode'] === 'string'
  );
  const savedPprof = useConfigStore((state) => state.config?.pprof?.enable);
  if (activePageId !== 'global-observability') return null;

  const rawIds = usageIdsSupported && values.usageCorrelationIdMode === 'raw';
  const showUpgrade = !usageIdsSupported && focusTarget === usageId;
  const pprofChanged = typeof savedPprof === 'boolean' && savedPprof !== values.pprofEnable;

  function numberField(
    id: string,
    field:
      | 'logsRetentionDays'
      | 'logsMaxTotalSizeMb'
      | (typeof usageMemoryFields)[number]['field']
      | 'usageStatisticsPersistIntervalSeconds'
      | 'usageStatisticsDetailRetentionDays'
      | 'usageStatisticsMaxStorageMegabytes',
    label: string,
    hint: string,
    limit?: (typeof usageMemoryFields)[number]
  ) {
    const error = getValidationMessage(t, validationErrors?.[field]);
    return (
      <SettingInput
        key={id}
        id={id}
        label={label}
        hint={hint}
        type="number"
        min={0}
        max={limit?.max}
        step={limit ? 1 : undefined}
        placeholder={String(limit?.defaultValue ?? 0)}
        value={values[field]}
        disabled={disabled}
        onChange={(event) => onChange({ [field]: event.target.value })}
        error={error}
        aria-describedby={limit ? memoryPolicyId : undefined}
      />
    );
  }

  return (
    <>
      <ConfigSection
        id="system"
        className={styles.group}
        icon={<IconDiamond size={16} />}
        title={t('observability_workspace.runtime')}
        description={['debug', 'commercial_mode', 'logging_to_file']
          .map((key) => [t(`${system}.${key}`), t(`${system}.${key}_desc`)].join(' · '))
          .join('\n')}
      >
        <div className={styles.triple}>
          <div id="config-system-mode" className={styles.switchTarget}>
            <ToggleRow
              title={t(`${system}.debug`)}
              checked={values.debug}
              disabled={disabled}
              onChange={(debug) => onChange({ debug })}
            />
          </div>
          <div id="config-commercial-mode" className={styles.switchTarget}>
            <ToggleRow
              title={t(`${system}.commercial_mode`)}
              notice={
                values.commercialMode !== baselineValues.commercialMode
                  ? t('observability_workspace.restart')
                  : undefined
              }
              checked={values.commercialMode}
              disabled={disabled}
              onChange={(commercialMode) => onChange({ commercialMode })}
            />
          </div>
          <div id="config-logging-to-file" className={styles.switchTarget}>
            <ToggleRow
              title={t(`${system}.logging_to_file`)}
              checked={values.loggingToFile}
              disabled={disabled}
              onChange={(loggingToFile) => onChange({ loggingToFile })}
            />
          </div>
        </div>
        <div className={styles.fields}>
          {numberField(
            'config-logging',
            'logsRetentionDays',
            t(`${system}.logs_retention_days`),
            t(`${system}.logs_retention_days_desc`)
          )}
          {numberField(
            'config-logs-max-total-size-mb',
            'logsMaxTotalSizeMb',
            t(`${system}.logs_max_size`),
            t('observability_workspace.log_size_hint')
          )}
        </div>
      </ConfigSection>

      <ConfigSection
        className={styles.group}
        icon={<IconChartLine size={16} />}
        title={t('observability_workspace.usage')}
        description={t(`${system}.usage_statistics_persistence_desc`)}
      >
        <div className={styles.pair}>
          <div id="config-usage-statistics" className={styles.switchTarget}>
            <ToggleRow
              title={t(`${system}.usage_statistics`)}
              checked={values.usageStatisticsEnabled}
              disabled={disabled}
              onChange={(usageStatisticsEnabled) => onChange({ usageStatisticsEnabled })}
            />
          </div>
          <div id="config-usage-persistence" className={styles.switchTarget}>
            <ToggleRow
              title={t(`${system}.usage_statistics_persistence`)}
              notice={
                values.usageStatisticsEnabled && !values.usageStatisticsPersistenceEnabled
                  ? t('observability_workspace.memory_only')
                  : undefined
              }
              checked={values.usageStatisticsPersistenceEnabled}
              disabled={disabled}
              onChange={(usageStatisticsPersistenceEnabled) =>
                onChange({ usageStatisticsPersistenceEnabled })
              }
            />
          </div>
        </div>
        <div className={usageIdsSupported ? styles.fields : styles.legacyFields}>
          {usageIdsSupported && (
            <FieldShell
              label={t(`${system}.usage_id_mode`)}
              htmlFor={usageId}
              hint={t(`${system}.usage_id_hint`)}
              hintId={usageId + '-details'}
              compactHint
            >
              <div>
                <Select
                  id={usageId}
                  ariaLabel={t(`${system}.usage_id_mode`)}
                  ariaDescribedBy={
                    usageId + '-details' + (rawIds ? ' ' + usageId + '-warning' : '')
                  }
                  value={values.usageCorrelationIdMode}
                  options={['masked', 'raw', 'off'].map((value) => ({
                    value,
                    label: t(`${system}.usage_id_${value}`),
                  }))}
                  disabled={disabled}
                  onChange={(value) =>
                    onChange({
                      usageCorrelationIdMode: value as VisualConfigValues['usageCorrelationIdMode'],
                    })
                  }
                />
                {rawIds && (
                  <p className={styles.notice} role="status" id={usageId + '-warning'}>
                    {t('observability_workspace.raw_warning')}
                  </p>
                )}
              </div>
            </FieldShell>
          )}
          {numberField(
            'config-usage-persist-interval',
            'usageStatisticsPersistIntervalSeconds',
            t(`${system}.usage_statistics_persist`),
            t(`${system}.usage_statistics_persist_desc`)
          )}
          {numberField(
            'config-usage-retention-days',
            'usageStatisticsDetailRetentionDays',
            t(`${system}.usage_statistics_retention_days`),
            t(`${system}.usage_statistics_retention_days_desc`)
          )}
          {numberField(
            'config-usage-max-storage',
            'usageStatisticsMaxStorageMegabytes',
            t(`${system}.usage_statistics_max_storage`),
            t(`${system}.usage_statistics_max_storage_desc`)
          )}
        </div>
        {usageMemoryRetentionSupported && (
          <>
            <div className={`${styles.fields} ${styles.memoryFields}`}>
              {usageMemoryFields.map((limit) =>
                numberField(
                  limit.id,
                  limit.field,
                  t(limit.labelKey),
                  t(limit.labelKey + '_desc'),
                  limit
                )
              )}
            </div>
            <p className={styles.notice} id={memoryPolicyId}>
              {t('observability_workspace.memory_policy')}
            </p>
          </>
        )}
        {showUpgrade && (
          <p id={usageId} className={styles.notice} role="status">
            {t(`${system}.usage_id_upgrade`)}
          </p>
        )}
      </ConfigSection>

      <ConfigSection
        className={styles.group}
        icon={<IconTimer size={16} />}
        title={t('observability_workspace.diagnostics')}
        description={t(`${system}.pprof_enable_desc`)}
      >
        <div className={styles.pair}>
          <div id="config-pprof" className={styles.switchTarget}>
            <ToggleRow
              title={t(`${system}.pprof_enable`)}
              notice={
                pprofChanged
                  ? t('observability_workspace.server_state', {
                      state: t(savedPprof ? 'common.enabled' : 'common.disabled'),
                    })
                  : undefined
              }
              checked={values.pprofEnable}
              disabled={disabled}
              onChange={(pprofEnable) => onChange({ pprofEnable })}
            />
          </div>
          <SettingInput
            id="config-pprof-addr"
            label={t(`${system}.pprof_addr`)}
            hint={t(`${system}.pprof_addr_desc`)}
            placeholder="127.0.0.1:8316"
            value={values.pprofAddr}
            disabled={disabled || !values.pprofEnable}
            onChange={(event) => onChange({ pprofAddr: event.target.value })}
          />
        </div>
        {values.pprofEnable && (
          <p className={styles.notice}>{t('observability_workspace.local_only')}</p>
        )}
      </ConfigSection>
    </>
  );
}
