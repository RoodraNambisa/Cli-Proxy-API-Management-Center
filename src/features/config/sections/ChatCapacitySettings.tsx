import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconExternalLink } from '@/components/ui/icons';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import {
  ToggleRow,
  SectionGrid,
  SectionStack,
  SettingInput,
} from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function ChatCapacitySettings({
  values,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  navigate,
  focusTarget,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const errors = imageCapacityErrors(t, validationErrors);
  const chatGptWebImageCapacityDirty = hasDirtyConfigField(dirtyFields, [
    'chatgptWebImageMaxInFlight',
    'chatgptWebImageAdmissionQueueSize',
    'chatgptWebImageAdmissionWaitMilliseconds',
    'chatgptWebImageMaxFinalizers',
    'chatgptWebImageCompletionReserveMegabytes',
    'chatgptWebImageMemoryCapacityMegabytes',
    'chatgptWebImagePollConcurrency',
    'chatgptWebImagePollStallBreakerEnabled',
    'chatgptWebImagePollStallSeconds',
    'chatgptWebImageRequestTimeoutSeconds',
    'chatgptWebImageBootstrapTimeoutSeconds',
    'chatgptWebImageBootstrapRetries',
    'chatgptWebImageMemoryFinalizerConcurrency',
  ]);

  const chatGptWebImageCapacityErrorCount = Object.values(errors).filter(Boolean).length;
  return (
    <>
      <SettingsDisclosure
        id="config-chatgpt-web-image-capacity"
        title={t('config_management.settings_center.chatgpt_web.image_capacity_title')}
        description={t('config_management.settings_center.chatgpt_web.image_capacity_description')}
        summary={t('config_management.settings_center.chatgpt_web.image_capacity_summary', {
          inFlight: values.chatgptWebImageMaxInFlight,
          queue: values.chatgptWebImageAdmissionQueueSize,
        })}
        focusTarget={focusTarget}
        targetIds={[
          'config-chatgpt-web-image-max-in-flight',
          'config-chatgpt-web-image-admission-queue-size',
          'config-chatgpt-web-image-admission-wait-milliseconds',
          'config-chatgpt-web-image-max-finalizers',
          'config-chatgpt-web-image-completion-reserve-megabytes',
          'config-chatgpt-web-image-memory-capacity-megabytes',
          'config-chatgpt-web-image-poll-concurrency',
          'config-chatgpt-web-image-poll-stall-breaker-enabled',
          'config-chatgpt-web-image-poll-stall-seconds',
          'config-chatgpt-web-image-request-timeout-seconds',
          'config-chatgpt-web-image-bootstrap-timeout-seconds',
          'config-chatgpt-web-image-bootstrap-retries',
          'config-chatgpt-web-image-memory-finalizer-concurrency',
        ]}
        dirty={chatGptWebImageCapacityDirty}
        errorCount={chatGptWebImageCapacityErrorCount}
      >
        <SectionStack>
          <SectionGrid>
            <SettingInput
              id="config-chatgpt-web-image-memory-capacity-megabytes"
              type="number"
              min={1}
              step={1}
              label={t(
                'config_management.settings_center.chatgpt_web.image_memory_capacity_megabytes'
              )}
              hint={t(
                'config_management.settings_center.chatgpt_web.image_memory_capacity_megabytes_description'
              )}
              error={errors.memoryCapacityMegabytes}
              value={values.chatgptWebImageMemoryCapacityMegabytes}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  chatgptWebImageMemoryCapacityMegabytes: event.target.value,
                })
              }
            />
            <SettingInput
              id="config-chatgpt-web-image-max-in-flight"
              type="number"
              min={1}
              step={1}
              label={t('config_management.settings_center.chatgpt_web.image_max_in_flight')}
              hint={t(
                'config_management.settings_center.chatgpt_web.image_max_in_flight_description'
              )}
              error={errors.maxInFlight}
              value={values.chatgptWebImageMaxInFlight}
              disabled={disabled}
              onChange={(event) => onChange({ chatgptWebImageMaxInFlight: event.target.value })}
            />
            <SettingInput
              id="config-chatgpt-web-image-poll-concurrency"
              type="number"
              min={1}
              step={1}
              label={t('config_management.settings_center.chatgpt_web.image_poll_concurrency')}
              hint={t(
                'config_management.settings_center.chatgpt_web.image_poll_concurrency_description'
              )}
              error={errors.pollConcurrency}
              value={values.chatgptWebImagePollConcurrency}
              disabled={disabled}
              onChange={(event) => onChange({ chatgptWebImagePollConcurrency: event.target.value })}
            />
          </SectionGrid>
          <div id="config-chatgpt-web-image-poll-stall-breaker-enabled">
            <ToggleRow
              title={t(
                'config_management.settings_center.chatgpt_web.image_poll_stall_breaker_enabled'
              )}
              description={t(
                'config_management.settings_center.chatgpt_web.image_poll_stall_breaker_enabled_description'
              )}
              checked={values.chatgptWebImagePollStallBreakerEnabled}
              disabled={disabled}
              onChange={(chatgptWebImagePollStallBreakerEnabled) =>
                onChange({ chatgptWebImagePollStallBreakerEnabled })
              }
            />
          </div>
          <ImageProcessingLimits
            values={values}
            onChange={onChange}
            disabled={disabled}
            errors={errors}
          />
        </SectionStack>
      </SettingsDisclosure>
      <div className={styles.providerHubActions}>
        <Button
          type="button"
          variant="secondary"
          onClick={() => navigate('/ai-providers/chatgpt-web')}
        >
          {t('config_management.settings_center.chatgpt_web.login_tasks')}
          <IconExternalLink size={15} />
        </Button>
      </div>
    </>
  );
}

function imageCapacityErrors(
  t: ReturnType<typeof useTranslation>['t'],
  validationErrors: SettingsSectionProps['validationErrors']
) {
  return {
    maxInFlight: getValidationMessage(t, validationErrors?.chatgptWebImageMaxInFlight),
    admissionQueueSize: getValidationMessage(
      t,
      validationErrors?.chatgptWebImageAdmissionQueueSize
    ),
    admissionWaitMilliseconds: getValidationMessage(
      t,
      validationErrors?.chatgptWebImageAdmissionWaitMilliseconds
    ),
    maxFinalizers: getValidationMessage(t, validationErrors?.chatgptWebImageMaxFinalizers),
    completionReserveMegabytes: getValidationMessage(
      t,
      validationErrors?.chatgptWebImageCompletionReserveMegabytes
    ),
    memoryCapacityMegabytes: getValidationMessage(
      t,
      validationErrors?.chatgptWebImageMemoryCapacityMegabytes
    ),
    pollConcurrency: getValidationMessage(t, validationErrors?.chatgptWebImagePollConcurrency),
    pollStallSeconds: getValidationMessage(t, validationErrors?.chatgptWebImagePollStallSeconds),
    requestTimeoutSeconds: getValidationMessage(
      t,
      validationErrors?.chatgptWebImageRequestTimeoutSeconds
    ),
    bootstrapTimeout: getValidationMessage(
      t,
      validationErrors?.chatgptWebImageBootstrapTimeoutSeconds
    ),
    bootstrapRetries: getValidationMessage(t, validationErrors?.chatgptWebImageBootstrapRetries),
    memoryFinalizerConcurrency: getValidationMessage(
      t,
      validationErrors?.chatgptWebImageMemoryFinalizerConcurrency
    ),
  };
}
function ImageProcessingLimits({
  values,
  onChange,
  disabled,
  errors,
}: Pick<SettingsSectionProps, 'values' | 'onChange' | 'disabled'> & {
  errors: ReturnType<typeof imageCapacityErrors>;
}) {
  const { t } = useTranslation();
  return (
    <SectionGrid>
      <SettingInput
        id="config-chatgpt-web-image-poll-stall-seconds"
        type="number"
        min={30}
        max={3600}
        step={1}
        label={t('config_management.settings_center.chatgpt_web.image_poll_stall_seconds')}
        hint={t(
          'config_management.settings_center.chatgpt_web.image_poll_stall_seconds_description'
        )}
        error={errors.pollStallSeconds}
        value={values.chatgptWebImagePollStallSeconds}
        disabled={disabled}
        onChange={(event) => onChange({ chatgptWebImagePollStallSeconds: event.target.value })}
      />
      <SettingInput
        id="config-chatgpt-web-image-request-timeout-seconds"
        type="number"
        min={0}
        max={86400}
        step={1}
        placeholder="0"
        label={t('config_management.settings_center.chatgpt_web.image_request_timeout_seconds')}
        hint={t(
          'config_management.settings_center.chatgpt_web.image_request_timeout_seconds_description'
        )}
        error={errors.requestTimeoutSeconds}
        value={values.chatgptWebImageRequestTimeoutSeconds}
        disabled={disabled}
        onChange={(event) => onChange({ chatgptWebImageRequestTimeoutSeconds: event.target.value })}
      />
      <SettingInput
        id="config-chatgpt-web-image-bootstrap-timeout-seconds"
        type="number"
        min={0}
        max={3600}
        step={1}
        placeholder="0"
        label={t('config_management.settings_center.chatgpt_web.image_bootstrap_timeout_seconds')}
        hint={t(
          'config_management.settings_center.chatgpt_web.image_bootstrap_timeout_seconds_description'
        )}
        error={errors.bootstrapTimeout}
        value={values.chatgptWebImageBootstrapTimeoutSeconds}
        disabled={disabled}
        onChange={(event) =>
          onChange({ chatgptWebImageBootstrapTimeoutSeconds: event.target.value })
        }
      />
      <SettingInput
        id="config-chatgpt-web-image-bootstrap-retries"
        type="number"
        min={0}
        max={5}
        step={1}
        placeholder="0"
        label={t('config_management.settings_center.chatgpt_web.image_bootstrap_retries')}
        hint={t(
          'config_management.settings_center.chatgpt_web.image_bootstrap_retries_description'
        )}
        error={errors.bootstrapRetries}
        value={values.chatgptWebImageBootstrapRetries}
        disabled={disabled}
        onChange={(event) => onChange({ chatgptWebImageBootstrapRetries: event.target.value })}
      />
      <SettingInput
        id="config-chatgpt-web-image-admission-queue-size"
        type="number"
        min={0}
        step={1}
        label={t('config_management.settings_center.chatgpt_web.image_admission_queue_size')}
        hint={t(
          'config_management.settings_center.chatgpt_web.image_admission_queue_size_description'
        )}
        error={errors.admissionQueueSize}
        value={values.chatgptWebImageAdmissionQueueSize}
        disabled={disabled}
        onChange={(event) => onChange({ chatgptWebImageAdmissionQueueSize: event.target.value })}
      />
      <SettingInput
        id="config-chatgpt-web-image-admission-wait-milliseconds"
        type="number"
        min={0}
        step={1}
        label={t('config_management.settings_center.chatgpt_web.image_admission_wait_milliseconds')}
        hint={t(
          'config_management.settings_center.chatgpt_web.image_admission_wait_milliseconds_description'
        )}
        error={errors.admissionWaitMilliseconds}
        value={values.chatgptWebImageAdmissionWaitMilliseconds}
        disabled={disabled}
        onChange={(event) =>
          onChange({
            chatgptWebImageAdmissionWaitMilliseconds: event.target.value,
          })
        }
      />
      <SettingInput
        id="config-chatgpt-web-image-max-finalizers"
        type="number"
        min={1}
        step={1}
        label={t('config_management.settings_center.chatgpt_web.image_max_finalizers')}
        hint={t('config_management.settings_center.chatgpt_web.image_max_finalizers_description')}
        error={errors.maxFinalizers}
        value={values.chatgptWebImageMaxFinalizers}
        disabled={disabled}
        onChange={(event) => onChange({ chatgptWebImageMaxFinalizers: event.target.value })}
      />
      <SettingInput
        id="config-chatgpt-web-image-completion-reserve-megabytes"
        type="number"
        min={0}
        step={1}
        label={t(
          'config_management.settings_center.chatgpt_web.image_completion_reserve_megabytes'
        )}
        hint={t(
          'config_management.settings_center.chatgpt_web.image_completion_reserve_megabytes_description'
        )}
        error={errors.completionReserveMegabytes}
        value={values.chatgptWebImageCompletionReserveMegabytes}
        disabled={disabled}
        onChange={(event) =>
          onChange({
            chatgptWebImageCompletionReserveMegabytes: event.target.value,
          })
        }
      />
      <SettingInput
        id="config-chatgpt-web-image-memory-finalizer-concurrency"
        type="number"
        min={1}
        step={1}
        label={t(
          'config_management.settings_center.chatgpt_web.image_memory_finalizer_concurrency'
        )}
        hint={t(
          'config_management.settings_center.chatgpt_web.image_memory_finalizer_concurrency_description'
        )}
        error={errors.memoryFinalizerConcurrency}
        value={values.chatgptWebImageMemoryFinalizerConcurrency}
        disabled={disabled}
        onChange={(event) =>
          onChange({
            chatgptWebImageMemoryFinalizerConcurrency: event.target.value,
          })
        }
      />
    </SectionGrid>
  );
}
