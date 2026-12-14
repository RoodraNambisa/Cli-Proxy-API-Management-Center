import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { SettingInput, ToggleRow } from '@/features/config/SettingsLayout';
import {
  captureFields,
  captureLimits,
  captureMaximum,
} from '@/features/config/document/requestCapture';
import { getValidationMessage } from '@/features/config/settingsFields';
import type { SettingsSectionProps } from '@/features/config/settingsTypes';
import { useLoggingSettingsText } from './LoggingSettingsMessages';
import styles from './ObservabilitySettings.module.scss';

const id = 'config-request-capture';
const targets = ['allowed', ...captureLimits.map(({ key }) => key)].map((key) => id + '-' + key);

export function LoggingSettingsCapture({
  values,
  baselineValues,
  disabled,
  onChange,
  validationErrors,
}: Pick<
  SettingsSectionProps,
  'values' | 'baselineValues' | 'disabled' | 'onChange' | 'validationErrors'
>) {
  const { t } = useTranslation();
  const text = useLoggingSettingsText();
  const [params] = useSearchParams();
  const allowed = values.requestCaptureAllowed;
  return (
    <SettingsDisclosure
      id={id}
      title={text('limits')}
      description={text('manualHint')}
      summary={allowed ? text('manual') : t('common.disabled')}
      focusTarget={params.get('section') ?? undefined}
      targetIds={targets}
      dirty={captureFields.some((field) => values[field] !== baselineValues[field])}
      errorCount={captureLimits.filter(({ field }) => validationErrors?.[field]).length}
    >
      <ToggleRow
        id={id + '-allowed'}
        title={text('manual')}
        checked={allowed}
        disabled={disabled}
        onChange={(requestCaptureAllowed) => onChange({ requestCaptureAllowed })}
      />
      <div className={styles.fields}>
        {captureLimits.map((limit) => {
          const { field, key, defaultValue } = limit;
          const max = captureMaximum(limit, values);
          const error = validationErrors?.[field];
          const zero = defaultValue
            ? text('defaultZero') + ' ' + defaultValue
            : text(key === 'max-record-kib' ? 'shared' : 'concurrent');
          const range = text('range') + ' 0–' + max;
          return (
            <SettingInput
              key={key}
              id={id + '-' + key}
              label={text(key)}
              hint={range + ' · ' + zero}
              type="number"
              min={0}
              max={max}
              step={1}
              disabled={disabled}
              value={values[field]}
              error={error === 'request_capture_range' ? range : getValidationMessage(t, error)}
              onChange={(event) => onChange({ [field]: event.target.value })}
            />
          );
        })}
      </div>
      <p className={styles.notice}>
        {text('shared')} · {text('concurrent')}
      </p>
    </SettingsDisclosure>
  );
}
