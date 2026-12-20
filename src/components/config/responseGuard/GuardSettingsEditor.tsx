import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import {
  GUARD_DEFAULTS,
  GUARD_SELECT_FIELDS,
  GUARD_LIST_LIMIT,
  guardNameError,
  validGuardLengthInput,
  type GuardSettings,
} from '@/utils/codexResponseGuard';
import { StateValuePicker } from '../StateValuePicker';
import styles from '../CodexResponseGuardEditor.module.scss';

export function GuardSettingsEditor<T extends GuardSettings>({
  value,
  onChange,
  inherited = {},
  disabled,
}: {
  value: T;
  onChange: (v: T) => void;
  inherited?: GuardSettings;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const text = (key: string) => t(`response_guard.${key}`);
  const effective = { ...GUARD_DEFAULTS, ...inherited };
  const patch = (key: keyof GuardSettings, next: unknown) => {
    const updated = { ...value, [key]: next };
    if (next === undefined) delete updated[key];
    onChange(updated);
  };
  return (
    <div className={styles.settings}>
      <div className={styles.grid}>
        {Object.entries(GUARD_SELECT_FIELDS).map(([field, choices]) => {
          const key = field as keyof typeof GUARD_SELECT_FIELDS;
          return (
            <div className={styles.field} key={key}>
              <label>{text(key)}</label>
              <Select
                ariaLabel={text(key)}
                value={value[key] ?? 'inherit'}
                disabled={disabled}
                options={[
                  {
                    value: 'inherit',
                    label: `${text('inherit')} (${text(`${key}_${effective[key]}`)})`,
                  },
                  ...choices.map((v) => ({ value: v, label: text(`${key}_${v}`) })),
                ]}
                onChange={(v) => patch(key, v === 'inherit' ? undefined : v)}
              />
            </div>
          );
        })}
        <div className={styles.field}>
          <label>{text('match-model')}</label>
          <Select
            ariaLabel={text('match-model')}
            value={value['match-model'] === undefined ? 'inherit' : String(value['match-model'])}
            disabled={disabled}
            options={[
              {
                value: 'inherit',
                label: `${text('inherit')} (${text(effective['match-model'] ? 'yes' : 'no')})`,
              },
              { value: 'true', label: text('yes') },
              { value: 'false', label: text('no') },
            ]}
            onChange={(v) => patch('match-model', v === 'inherit' ? undefined : v === 'true')}
          />
        </div>
      </div>
      <div className={styles.grid}>
        {(['allowed-returned-models', 'lengths'] as const).map((key) => {
          const active = value[key] !== undefined;
          return (
            <div key={key} className={styles.list}>
              <ToggleSwitch
                checked={active}
                disabled={disabled}
                label={`${text('customize')} ${text(key)}`}
                onChange={(enabled) => patch(key, enabled ? [...effective[key]] : undefined)}
              />
              <StateValuePicker
                label={text(key)}
                value={(value[key] ?? effective[key]).map(String)}
                choices={[]}
                emptyLabel={text(key === 'lengths' ? 'lengths_empty' : 'models_empty')}
                hint={text(`${key}_hint`)}
                maxItems={GUARD_LIST_LIMIT}
                disabled={disabled || !active}
                onChange={(v) => patch(key, key === 'lengths' ? v.map(Number) : v)}
                validate={(v) =>
                  key === 'lengths'
                    ? validGuardLengthInput(v)
                      ? undefined
                      : text('invalid_length')
                    : guardNameError(v)
                      ? text('invalid_name')
                      : undefined
                }
              />
            </div>
          );
        })}
      </div>
      <div className={styles.grid}>
        {(['error-type', 'error-code', 'error-message'] as const).map((key) => (
          <Input
            key={key}
            label={text(key)}
            value={value[key] ?? ''}
            placeholder={`${text('inherit')}: ${effective[key]}`}
            disabled={disabled}
            onChange={(e) => patch(key, e.target.value || undefined)}
          />
        ))}
      </div>
    </div>
  );
}
