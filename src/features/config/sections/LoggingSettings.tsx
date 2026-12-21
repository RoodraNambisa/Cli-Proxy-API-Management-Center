import { storageDefaultsFor, type StorageDefaults } from '@/domain/config/observabilityDefaults';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ConfigSection } from '@/components/config/ConfigSection';
import editorStyles from '@/components/config/VisualConfigEditor.module.scss';
import { IconScrollText } from '@/components/ui/icons';
import { Select } from '@/components/ui/Select';
import { FieldShell, SettingInput, ToggleRow } from '@/features/config/SettingsLayout';
import { supportsRequestCapture } from '@/domain/config/requestCapture';
import { getValidationMessage } from '@/features/config/settingsFields';
import type { SettingsSectionProps } from '@/features/config/settingsTypes';
import { formatBytes } from '@/utils/format';
import { managementConnectionKey } from '@/utils/managementConnectionKey';
import { historyStorageApi } from '@/services/api/historyStorage';
import type { LogStatus } from '@/services/api/logs';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';
import type { LogDirectorySnapshot } from '@/types/historyStorage';
import { LoggingSettingsCapture } from './LoggingSettingsCapture';
import styles from './ObservabilitySettings.module.scss';

const remote = 'config_management.visual.sections.remote.';
const system = 'config_management.visual.sections.system.';
const workspace = 'observability_workspace.';
const detailId = 'config-management-diagnostics-detail-level';
const policyId = 'config-request-log';

type LogSettingsProps = Pick<
  SettingsSectionProps,
  | 'values'
  | 'baselineValues'
  | 'disabled'
  | 'onChange'
  | 'validationErrors'
  | 'logManagementV2Supported'
> & {
  commercialActive: boolean;
  storageActive: boolean;
  drawer?: { status?: LogStatus | null };
};

function DirectorySize() {
  const { t, i18n } = useTranslation();
  const [storage, setStorage] = useState<LogDirectorySnapshot | null>();
  useEffect(() => {
    const controller = new AbortController();
    // Read once for this connection. History only reports the directory aggregate.
    void historyStorageApi.getStorageHistory(undefined, controller.signal).then(
      (history) => {
        if (!controller.signal.aborted) setStorage(history.logs.storage);
      },
      () => {
        if (!controller.signal.aborted) setStorage(null);
      }
    );
    return () => controller.abort();
  }, []);
  if (storage === undefined) return <span>{t('common.loading')}</span>;
  return (
    <span>
      {storage?.available
        ? t(workspace + 'directory_size', {
            size: formatBytes(storage.total_bytes),
            files: storage.file_count.toLocaleString(i18n.language),
          })
        : t(workspace + 'storage_unavailable')}
    </span>
  );
}

function filePolicy(all: boolean, errors: boolean, supported: boolean): 'off' | 'errors' | 'all' {
  if (all) return 'all';
  return errors || !supported ? 'errors' : 'off';
}

export function LoggingSettings({
  values,
  baselineValues,
  disabled,
  onChange,
  validationErrors,
  logManagementV2Supported,
  commercialActive,
  storageActive,
  drawer,
}: LogSettingsProps) {
  const { t } = useTranslation();
  const status = drawer?.status;
  const config = useConfigStore((state) => state.config);
  const connection = useAuthStore((state) =>
    state.isAuthenticated && state.connectionStatus === 'connected' && !state.serverIdMismatch
      ? managementConnectionKey(state)
      : null
  );
  const labels = {
    off: t(workspace + 'off'),
    errors: t(workspace + 'errors_only'),
    all: t(workspace + 'all_requests'),
  };
  const defaults = baselineValues.storageDefaults ?? storageDefaultsFor(config?.raw);
  const supported = config?.raw
    ? logManagementV2Supported
    : (baselineValues.storageDefaults?.logManagementV2Supported ?? logManagementV2Supported);
  const selected = filePolicy(values.requestLog, values.requestErrorLog, supported);
  const rawAll = config?.raw?.['request-log'];
  const rawErrors = config?.raw?.['request-error-log'];
  const current =
    status?.mode ??
    filePolicy(
      config?.requestLog ?? (typeof rawAll === 'boolean' ? rawAll : baselineValues.requestLog),
      config?.requestErrorLog ??
        (typeof rawErrors === 'boolean' ? rawErrors : baselineValues.requestErrorLog),
      supported
    );
  const fullDetail = values.rmDiagnosticsDetailLevel === 'full';
  const stateLabel = (enabled: boolean) => t(enabled ? 'common.enabled' : 'common.disabled');
  const runtimeState = (enabled: boolean) =>
    drawer ? t(workspace + 'server_state', { state: stateLabel(enabled) }) : undefined;

  return (
    <ConfigSection
      id="config-logging"
      className={styles.group}
      icon={<IconScrollText size={16} />}
      title={t(workspace + 'runtime')}
      hideHeading={Boolean(drawer)}
    >
      <div className={styles.triple} id="system">
        <ToggleRow
          id="config-system-mode"
          title={t(system + 'debug')}
          description={t(system + 'debug_desc')}
          checked={values.debug}
          disabled={disabled}
          onChange={(debug) => onChange({ debug })}
        />
        <ToggleRow
          id="config-logging-to-file"
          title={t(system + 'logging_to_file')}
          description={t(system + 'logging_to_file_desc')}
          notice={runtimeState(
            status?.file_logging_enabled ?? config?.loggingToFile ?? baselineValues.loggingToFile
          )}
          checked={values.loggingToFile}
          disabled={disabled}
          onChange={(loggingToFile) => onChange({ loggingToFile })}
        />
        <ToggleRow
          id="config-management-live-logs"
          title={t(remote + 'live_logs')}
          description={t(remote + 'live_logs_desc')}
          notice={runtimeState(
            status?.live_logs_enabled ??
              config?.remoteManagement?.liveLogs?.enabled ??
              baselineValues.rmLiveLogs
          )}
          checked={values.rmLiveLogs}
          disabled={disabled}
          onChange={(rmLiveLogs) => onChange({ rmLiveLogs })}
        />
      </div>
      <div className={styles.fields}>
        <FieldShell
          label={t(remote + 'diagnostics_detail_level')}
          htmlFor={detailId}
          hint={t(remote + 'diagnostics_detail_level_desc')}
          hintId={detailId + '-details'}
          compactHint
        >
          <Select
            id={detailId}
            ariaLabel={t(remote + 'diagnostics_detail_level')}
            ariaDescribedBy={
              detailId + '-details' + (fullDetail ? ' ' + detailId + '-warning' : '')
            }
            value={values.rmDiagnosticsDetailLevel}
            options={['safe', 'full'].map((value) => ({
              value,
              label: t(remote + 'diagnostics_detail_' + value),
            }))}
            disabled={disabled}
            onChange={(value) =>
              onChange({ rmDiagnosticsDetailLevel: value === 'full' ? 'full' : 'safe' })
            }
          />
        </FieldShell>
        <FieldShell
          label={t(workspace + 'request_policy')}
          htmlFor={policyId}
          hint={t(workspace + 'policy_hint')}
          hintId={policyId + '-details'}
          compactHint
        >
          <div id={supported ? 'config-request-error-log' : undefined}>
            <Select
              id={policyId}
              ariaLabel={t(workspace + 'request_policy')}
              ariaDescribedBy={policyId + '-details ' + policyId + '-state'}
              value={selected}
              options={Object.entries(labels)
                .filter(([value]) => supported || value !== 'off')
                .map(([value, label]) => ({ value, label }))}
              disabled={disabled}
              onChange={(value) =>
                onChange({
                  requestLog: value === 'all',
                  ...(supported && value !== 'all' && { requestErrorLog: value === 'errors' }),
                })
              }
            />
          </div>
        </FieldShell>
      </div>
      {fullDetail && (
        <div
          className={editorStyles.diagnosticsRiskNotice}
          role="status"
          id={detailId + '-warning'}
        >
          {t(remote + 'diagnostics_detail_full_warning')}
        </div>
      )}
      <div id={policyId + '-state'} role="status" className={styles.notice}>
        {drawer && (
          <div>
            {commercialActive === values.commercialMode
              ? t(system + 'commercial_mode') + ' · ' + stateLabel(commercialActive)
              : t(workspace + 'commercial_state', {
                  current: stateLabel(commercialActive),
                  next: stateLabel(values.commercialMode),
                })}
          </div>
        )}
        {commercialActive
          ? t(workspace + 'commercial_blocked')
          : t(workspace + 'active_policy', { policy: labels[current] })}
        {!supported && ' ' + t(workspace + 'legacy_policy')}
        {selected === 'all' && ' ' + t(workspace + 'all_warning')}
      </div>
      <StorageLimits
        values={values}
        disabled={disabled}
        onChange={onChange}
        validationErrors={validationErrors}
        supported={supported}
        defaults={defaults}
      />
      {!drawer && (
        <div className={styles.storage}>
          <div>
            {storageActive && connection && <DirectorySize key={connection} />}
            <span>{t(workspace + 'storage_scope')}</span>
          </div>
          <Link to="/logs?tab=files">{t(workspace + 'request_files')}</Link>
        </div>
      )}
      {!drawer && supportsRequestCapture(config?.raw) && (
        <LoggingSettingsCapture
          values={values}
          baselineValues={baselineValues}
          disabled={disabled}
          onChange={onChange}
          validationErrors={validationErrors}
        />
      )}
    </ConfigSection>
  );
}

type StorageLimitProps = Pick<
  LogSettingsProps,
  'values' | 'disabled' | 'onChange' | 'validationErrors'
> & { defaults: StorageDefaults; supported: boolean };
function StorageLimits({
  values,
  disabled,
  onChange,
  validationErrors,
  supported,
  defaults,
}: StorageLimitProps) {
  const { t } = useTranslation();
  function limit(
    id: string,
    field:
      | 'errorLogsMaxFiles'
      | 'requestLogRetentionMaxTotalSizeMb'
      | 'requestLogRetentionDays'
      | 'logsMaxTotalSizeMb'
      | 'logsRetentionDays',
    label: string,
    hint: string
  ) {
    return (
      <SettingInput
        id={id}
        type="number"
        min={0}
        max={field === 'requestLogRetentionDays' ? 36500 : undefined}
        step={1}
        data-settings-default-focus={field === 'logsRetentionDays' ? '' : undefined}
        placeholder={field === 'errorLogsMaxFiles' ? '10' : String(defaults[field])}
        label={t(label)}
        hint={t(hint)}
        value={values[field]}
        disabled={disabled}
        onChange={(event) => onChange({ [field]: event.target.value })}
        error={getValidationMessage(t, validationErrors?.[field])}
      />
    );
  }

  const directoryLimits = (
    <>
      {limit(
        'config-logs-max-total-size-mb',
        'logsMaxTotalSizeMb',
        system + 'logs_max_size',
        workspace + 'log_size_hint'
      )}
      {limit(
        'config-logs-retention-days',
        'logsRetentionDays',
        system + 'logs_retention_days',
        system + 'logs_retention_days_desc'
      )}
    </>
  );

  return (
    <>
      {' '}
      <div className={styles.legacyFields}>
        {limit(
          'config-error-logs-max-files',
          'errorLogsMaxFiles',
          workspace + 'error_count',
          workspace + 'error_count_hint'
        )}
        {supported ? (
          <>
            {limit(
              'config-request-log-retention-max-total-size-mb',
              'requestLogRetentionMaxTotalSizeMb',
              workspace + 'request_size',
              workspace + 'request_retention_hint'
            )}
            {limit(
              'config-request-log-retention-days',
              'requestLogRetentionDays',
              workspace + 'request_days',
              workspace + 'request_retention_hint'
            )}
          </>
        ) : (
          directoryLimits
        )}
      </div>
      {supported && <div className={styles.fields}>{directoryLimits}</div>}
    </>
  );
}
