import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { IconExternalLink } from '@/components/ui/icons';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { SectionGrid } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function RetrySettings({
  values,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  navigate,
  focusTarget,
  maxRetryCredentialsError,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const requestRetryError = getValidationMessage(t, validationErrors?.requestRetry);

  const maxRetryIntervalError = getValidationMessage(t, validationErrors?.maxRetryInterval);

  const retrySettingsDirty = hasDirtyConfigField(dirtyFields, [
    'requestRetry',
    'maxRetryCredentials',
    'maxRetryInterval',
  ]);

  const retrySettingsErrorCount = [
    requestRetryError,
    maxRetryCredentialsError,
    maxRetryIntervalError,
  ].filter(Boolean).length;
  return (
    <>
      <SettingsDisclosure
        id="config-network-retry"
        title={t('config_management.settings_center.disclosures.retry.title')}
        description={t('config_management.settings_center.disclosures.retry.description')}
        focusTarget={focusTarget}
        targetIds={[
          'config-request-retry',
          'config-credential-request-retry',
          'config-max-retry-credentials',
          'config-max-retry-interval',
        ]}
        dirty={retrySettingsDirty}
        errorCount={retrySettingsErrorCount}
      >
        <SectionGrid>
          <Input
            id="config-request-retry"
            label={t('config_management.visual.sections.network.request_retry')}
            type="number"
            placeholder="3"
            value={values.requestRetry}
            onChange={(e) => onChange({ requestRetry: e.target.value })}
            disabled={disabled}
            hint={t('config_management.visual.sections.network.request_retry_hint')}
            error={requestRetryError}
          />
          <Input
            id="config-max-retry-credentials"
            label={t('config_management.visual.sections.network.max_retry_credentials')}
            type="number"
            placeholder="0"
            value={values.maxRetryCredentials}
            onChange={(e) => onChange({ maxRetryCredentials: e.target.value })}
            disabled={disabled}
            hint={t('config_management.visual.sections.network.max_retry_credentials_hint')}
            error={maxRetryCredentialsError}
          />
          <Input
            id="config-max-retry-interval"
            label={t('config_management.visual.sections.network.max_retry_interval')}
            type="number"
            placeholder="30"
            value={values.maxRetryInterval}
            onChange={(e) => onChange({ maxRetryInterval: e.target.value })}
            disabled={disabled}
            hint={t('config_management.visual.sections.network.max_retry_interval_hint')}
            error={maxRetryIntervalError}
          />
        </SectionGrid>
        <div id="config-credential-request-retry" className={styles.providerHubActions}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => navigate('/ai-providers')}
          >
            {t('ai_providers.request_retry_manage')}
            <IconExternalLink size={14} />
          </Button>
        </div>
      </SettingsDisclosure>
    </>
  );
}
