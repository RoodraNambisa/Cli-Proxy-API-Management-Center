import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { SettingsDisclosure } from './SettingsDisclosure';
import { useCodexStateOptions } from '@/hooks/useCodexStateOptions';
import { responseGuardError, type CodexResponseGuard } from '@/utils/codexResponseGuard';
import { GuardSettingsEditor } from './responseGuard/GuardSettingsEditor';
import { GuardRulesEditor } from './responseGuard/GuardRulesEditor';
import { GuardPreviewPanel } from './responseGuard/GuardPreviewPanel';
import styles from './CodexResponseGuardEditor.module.scss';

export { GuardSettingsEditor };

export function CodexResponseGuardEditor({
  value,
  onChange,
  disabled,
  dirty,
  focusTarget,
}: {
  value: CodexResponseGuard;
  onChange: (v: CodexResponseGuard) => void;
  disabled?: boolean;
  dirty?: boolean;
  focusTarget?: string;
}) {
  const { t } = useTranslation();
  const text = (key: string) => t(`response_guard.${key}`);
  const catalog = useCodexStateOptions('response-guard');
  const invalid = responseGuardError(value);
  return (
    <SettingsDisclosure
      id="config-codex-response-guard"
      title={text('title')}
      description={text('description')}
      dirty={dirty}
      focusTarget={focusTarget}
      errorCount={invalid ? 1 : 0}
      summary={value.enabled ? text('enabled') : text('disabled')}
    >
      <div className={styles.heading}>
        <ToggleSwitch
          label={text('enable')}
          checked={value.enabled}
          disabled={disabled}
          onChange={(enabled) =>
            onChange({
              ...value,
              enabled,
              ...(enabled && value.mode === undefined ? { mode: 'observe' } : {}),
            })
          }
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={catalog.loading}
          onClick={() => void catalog.refresh()}
        >
          {text('check_support')}
        </Button>
      </div>
      {catalog.error && (
        <p role="alert" className="error-box">
          {catalog.error}
        </p>
      )}
      {catalog.data.features?.response_guard === true ? (
        <p className="hint">{text('supported')}</p>
      ) : (
        <p className="hint">
          {text(catalog.data.features === undefined ? 'support_unknown' : 'upgrade')}
        </p>
      )}
      <p className="hint">{text('independent')}</p>
      {invalid && (
        <p className="error-box" role="alert">
          {text('invalid')}
        </p>
      )}
      <h4>{text('defaults')}</h4>
      <GuardSettingsEditor value={value} onChange={onChange} disabled={disabled} />
      <GuardRulesEditor value={value} onChange={onChange} disabled={disabled} catalog={catalog} />
      <GuardPreviewPanel
        key={catalog.scope}
        value={value}
        catalog={catalog}
        disabled={disabled || invalid}
      />
    </SettingsDisclosure>
  );
}
