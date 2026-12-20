import type { Dispatch, SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import type { ChatGptWebImageUsageQuality } from '@/types';
import {
  MAX_USAGE_CACHE_MEGABYTES,
  MAX_ORPHAN_RETENTION_MINUTES,
  type UsageDraft,
  type UsageCacheSupport,
} from './usageCacheDraft';
import styles from './ChatGptWebUsageCachePanel.module.scss';

const FALLBACK_TOKEN_FIELDS = [
  ['fallbackInputTextTokens', 'fallback_input_text'],
  ['fallbackInputImageTokens', 'fallback_input_image'],
  ['fallbackOutputTextTokens', 'fallback_output_text'],
  ['fallbackOutputImageTokens', 'fallback_output_image'],
] as const;

type SettingsProps = {
  draft: UsageDraft;
  setDraft: Dispatch<SetStateAction<UsageDraft>>;
  support: UsageCacheSupport;
  controlsDisabled: boolean;
};

const DISK_FIELDS = {
  thresholdMB: { id: 'threshold', label: 'threshold', min: 1, max: MAX_USAGE_CACHE_MEGABYTES },
  maxDiskMB: { id: 'max-disk', label: 'max_disk', min: 1, max: MAX_USAGE_CACHE_MEGABYTES },
  minAvailableDiskMB: {
    id: 'min-available',
    label: 'min_available',
    min: 0,
    max: MAX_USAGE_CACHE_MEGABYTES,
  },
  maxFilesystemUsedPercent: { id: 'max-used-percent', label: 'max_used_percent', min: 1, max: 100 },
  orphanRetentionMinutes: {
    id: 'orphan-retention',
    label: 'orphan_retention',
    min: 0,
    max: MAX_ORPHAN_RETENTION_MINUTES,
  },
};

function DiskFields({ draft, setDraft, support, controlsDisabled }: SettingsProps) {
  const { t } = useTranslation();
  const diskDisabled = controlsDisabled || !draft.estimate || !draft.cacheEnabled;
  const guardDisabled = diskDisabled || !draft.resourceGuardEnabled;
  const orphanCleanupSupported = support.orphanCleanup === 'supported';
  const numberField = (field: keyof typeof DISK_FIELDS, disabled: boolean) => {
    const { id, label, min, max } = DISK_FIELDS[field];
    const inputId = `chatgpt-web-usage-${id}`;
    return (
      <label htmlFor={inputId}>
        <span>{t(`chatgpt_web.usage_cache.${label}`)}</span>
        <input
          id={inputId}
          type="number"
          min={min}
          max={max}
          step={1}
          value={draft[field]}
          onChange={(event) => setDraft((current) => ({ ...current, [field]: event.target.value }))}
          disabled={disabled}
        />
        <small>{t(`chatgpt_web.usage_cache.${label}_hint`)}</small>
      </label>
    );
  };

  return (
    <div className={styles.settingsGrid} aria-disabled={!draft.estimate}>
      {numberField('thresholdMB', diskDisabled)}
      {numberField('maxDiskMB', diskDisabled)}
      <label htmlFor="chatgpt-web-usage-quality">
        <span>{t('chatgpt_web.usage_cache.auto_quality')}</span>
        <select
          id="chatgpt-web-usage-quality"
          value={draft.autoQuality}
          onChange={(event) =>
            setDraft((current) => ({
              ...current,
              autoQuality: event.target.value as ChatGptWebImageUsageQuality,
            }))
          }
          disabled={controlsDisabled || !draft.estimate}
        >
          <option value="low">{t('chatgpt_web.usage_cache.quality_low')}</option>
          <option value="medium">{t('chatgpt_web.usage_cache.quality_medium')}</option>
          <option value="high">{t('chatgpt_web.usage_cache.quality_high')}</option>
        </select>
        <small>{t('chatgpt_web.usage_cache.auto_quality_hint')}</small>
      </label>

      {support.resourceGuard === 'supported' ? (
        <>
          {numberField('minAvailableDiskMB', guardDisabled)}
          {numberField('maxFilesystemUsedPercent', guardDisabled)}
        </>
      ) : null}
      {orphanCleanupSupported ? numberField('orphanRetentionMinutes', controlsDisabled) : null}
      <label className={styles.pathField} htmlFor="chatgpt-web-usage-path">
        <span>{t('chatgpt_web.usage_cache.path')}</span>
        <input
          id="chatgpt-web-usage-path"
          type="text"
          value={draft.path}
          placeholder={t('chatgpt_web.usage_cache.path_placeholder')}
          onChange={(event) => setDraft((current) => ({ ...current, path: event.target.value }))}
          disabled={diskDisabled}
        />
        <small>
          {t(
            orphanCleanupSupported
              ? 'chatgpt_web.usage_cache.path_hint'
              : 'chatgpt_web.usage_cache.path_hint_legacy'
          )}
        </small>
      </label>
    </div>
  );
}

export function UsageCacheSettings(props: SettingsProps) {
  const { t } = useTranslation();
  const { draft, setDraft, support, controlsDisabled } = props;
  return (
    <>
      <div className={styles.toggleRow}>
        <div>
          <strong>{t('chatgpt_web.usage_cache.estimate')}</strong>
          <span>{t('chatgpt_web.usage_cache.estimate_description')}</span>
        </div>
        <ToggleSwitch
          checked={draft.estimate}
          onChange={(estimate) => setDraft((current) => ({ ...current, estimate }))}
          disabled={controlsDisabled}
          ariaLabel={t('chatgpt_web.usage_cache.estimate')}
        />
      </div>

      {support.fallbackUsage === 'supported' ? (
        <>
          <div className={styles.toggleRow}>
            <div>
              <strong>{t('chatgpt_web.usage_cache.fallback_enabled')}</strong>
              <span>{t('chatgpt_web.usage_cache.fallback_enabled_description')}</span>
            </div>
            <ToggleSwitch
              checked={draft.fallbackEnabled}
              onChange={(fallbackEnabled) =>
                setDraft((current) => ({ ...current, fallbackEnabled }))
              }
              disabled={controlsDisabled || draft.estimate}
              ariaLabel={t('chatgpt_web.usage_cache.fallback_enabled')}
            />
          </div>
          <div className={styles.settingsGrid}>
            {FALLBACK_TOKEN_FIELDS.map(([field, labelKey]) => (
              <label key={field} htmlFor={`chatgpt-web-usage-${field}`}>
                <span>{t(`chatgpt_web.usage_cache.${labelKey}`)}</span>
                <input
                  id={`chatgpt-web-usage-${field}`}
                  type="number"
                  min={0}
                  step={1}
                  value={draft[field]}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, [field]: event.target.value }))
                  }
                  disabled={controlsDisabled || draft.estimate || !draft.fallbackEnabled}
                />
                <small>{t(`chatgpt_web.usage_cache.${labelKey}_hint`)}</small>
              </label>
            ))}
          </div>
        </>
      ) : support.fallbackUsage === 'unsupported' && !draft.estimate ? (
        <p className={styles.securityNotice}>{t('chatgpt_web.usage_cache.fallback_unsupported')}</p>
      ) : null}

      <div className={styles.toggleRow}>
        <div>
          <strong>{t('chatgpt_web.usage_cache.disk_enabled')}</strong>
          <span>{t('chatgpt_web.usage_cache.disk_enabled_description')}</span>
        </div>
        <ToggleSwitch
          checked={draft.cacheEnabled}
          onChange={(cacheEnabled) => setDraft((current) => ({ ...current, cacheEnabled }))}
          disabled={controlsDisabled || !draft.estimate}
          ariaLabel={t('chatgpt_web.usage_cache.disk_enabled')}
        />
      </div>

      {support.resourceGuard === 'supported' ? (
        <div className={styles.toggleRow}>
          <div>
            <strong>{t('chatgpt_web.usage_cache.resource_guard')}</strong>
            <span>{t('chatgpt_web.usage_cache.resource_guard_description')}</span>
          </div>
          <ToggleSwitch
            checked={draft.resourceGuardEnabled}
            onChange={(resourceGuardEnabled) =>
              setDraft((current) => ({ ...current, resourceGuardEnabled }))
            }
            disabled={controlsDisabled || !draft.estimate || !draft.cacheEnabled}
            ariaLabel={t('chatgpt_web.usage_cache.resource_guard')}
          />
        </div>
      ) : support.resourceGuard === 'unsupported' ? (
        <p className={styles.securityNotice}>
          {t('chatgpt_web.usage_cache.resource_guard_unsupported')}
        </p>
      ) : null}

      <DiskFields {...props} />
    </>
  );
}
