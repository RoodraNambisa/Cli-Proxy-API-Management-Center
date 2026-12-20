import { useTranslation } from 'react-i18next';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import {
  ACCOUNT_INFO_FIELDS,
  type AccountInfoDraft,
  type AccountInfoField,
  type AccountInfoValidationErrors,
} from './accountInfoDraft';
import styles from './ChatGptWebSentinelPanel.module.scss';

type AccountInfoSettingsProps = {
  draft: AccountInfoDraft;
  errors: AccountInfoValidationErrors;
  onChange: <K extends AccountInfoField>(field: K, value: AccountInfoDraft[K]) => void;
  controlsDisabled: boolean;
  periodicRefreshSupported: boolean;
  diagnosticsSupported: boolean;
  rawQuotaSupported: boolean;
};

export function AccountInfoSettings({
  draft,
  errors,
  onChange,
  controlsDisabled,
  periodicRefreshSupported,
  diagnosticsSupported,
  rawQuotaSupported,
}: AccountInfoSettingsProps) {
  const { t } = useTranslation();
  return (
    <>
      <div className={styles.runtimeRow}>
        <div>
          <strong>{t('chatgpt_web.account_info.auto_refresh_enabled')}</strong>
          <span>{t('chatgpt_web.account_info.auto_refresh_enabled_description')}</span>
        </div>
        <ToggleSwitch
          checked={draft.autoRefreshEnabled}
          onChange={(value) => onChange('autoRefreshEnabled', value)}
          disabled={controlsDisabled}
          ariaLabel={t('chatgpt_web.account_info.auto_refresh_enabled')}
        />
      </div>

      <div className={styles.runtimeRow}>
        <div>
          <strong>{t('chatgpt_web.account_info.raw_quota.enabled')}</strong>
          <span>{t('chatgpt_web.account_info.raw_quota.enabled_description')}</span>
          {!rawQuotaSupported ? (
            <span className={styles.validationError}>
              {t('chatgpt_web.account_info.raw_quota.unsupported')}
            </span>
          ) : null}
        </div>
        <ToggleSwitch
          checked={draft.rawQuotaResponseEnabled}
          onChange={(value) => onChange('rawQuotaResponseEnabled', value)}
          disabled={controlsDisabled || !rawQuotaSupported}
          ariaLabel={t('chatgpt_web.account_info.raw_quota.enabled')}
        />
      </div>

      <div className={styles.runtimeRow}>
        <div>
          <strong>{t('chatgpt_web.account_info.diagnostics.enabled')}</strong>
          <span>{t('chatgpt_web.account_info.diagnostics.enabled_description')}</span>
          {!diagnosticsSupported ? (
            <span className={styles.validationError}>
              {t('chatgpt_web.account_info.diagnostics.unsupported')}
            </span>
          ) : null}
        </div>
        <ToggleSwitch
          checked={draft.diagnosticsEnabled}
          onChange={(value) => onChange('diagnosticsEnabled', value)}
          disabled={controlsDisabled || !diagnosticsSupported}
          ariaLabel={t('chatgpt_web.account_info.diagnostics.enabled')}
        />
      </div>

      <div className={styles.settingsGrid}>
        {ACCOUNT_INFO_FIELDS.map((definition) => {
          const inputId = `chatgpt-web-account-info-${definition.field}`;
          const hintId = `${inputId}-hint`;
          const errorId = `${inputId}-error`;
          const unsupportedId = `${inputId}-unsupported`;
          const errorKey = errors[definition.field];
          const fieldUnsupported =
            definition.field === 'periodicMinutes' && !periodicRefreshSupported;
          return (
            <label key={definition.field} htmlFor={inputId}>
              <span>{t(`chatgpt_web.account_info.${definition.labelKey}`)}</span>
              <input
                id={inputId}
                type="number"
                min={definition.min}
                max={definition.max}
                step={1}
                value={draft[definition.field]}
                onChange={(event) => onChange(definition.field, event.target.value)}
                disabled={controlsDisabled || fieldUnsupported}
                aria-invalid={Boolean(errorKey)}
                aria-describedby={[
                  hintId,
                  fieldUnsupported ? unsupportedId : '',
                  errorKey ? errorId : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              />
              <small id={hintId}>{t(`chatgpt_web.account_info.${definition.labelKey}_hint`)}</small>
              {fieldUnsupported ? (
                <small id={unsupportedId}>
                  {t('chatgpt_web.account_info.periodic_unsupported')}
                </small>
              ) : null}
              {errorKey ? (
                <small id={errorId} className={styles.validationError} role="alert">
                  {t(errorKey)}
                </small>
              ) : null}
            </label>
          );
        })}
      </div>
    </>
  );
}
