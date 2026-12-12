import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useOAuthModelProviders } from '@/hooks/useOAuthModelProviders';
import { MAX_MODEL_CONTEXT_LENGTH } from '@/utils/modelContextLength';
import { validOAuthWindow, type OAuthWindowRule } from '@/utils/oauthSettings';
import { ConfigTable, ConfigTableRow } from './ConfigTable';
import styles from './VisualConfigEditor.module.scss';

export function OAuthSettingsEditor({
  value,
  onChange,
  disabled,
}: {
  value: OAuthWindowRule[];
  onChange: (rules: OAuthWindowRule[]) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const labels = [
    t('oauth_model_alias.provider_label'),
    t('oauth_model_alias.alias_name_placeholder'),
    t('common.model_alias_placeholder'),
    t('common.model_context_length_label'),
  ];
  const patch = (index: number, update: Partial<OAuthWindowRule>) =>
    onChange(value.map((row, i) => (i === index ? { ...row, ...update } : row)));
  const oauth = useOAuthModelProviders();
  const providers = [...oauth];
  for (const row of value) {
    if (!providers.some((p) => p.value === row.provider))
      providers.push({ value: row.provider, label: row.provider });
  }
  return (
    <div className={styles.blockStack}>
      <div className="hint">{t('common.model_context_length_hint')}</div>
      {value.length > 0 && (
        <ConfigTable
          label={t('oauth_model_alias.windows_title')}
          columns={[...labels, t('config_management.visual.common.actions')]}
        >
          {value.map((row, i) => (
            <ConfigTableRow
              key={i}
              title={row.alias || row.name || row.provider}
              labels={labels}
              invalid={!validOAuthWindow(row)}
              initialExpanded={!row.name}
              cells={[
                row.provider,
                row.name || '—',
                row.alias || '—',
                Number(row.limit) > 0 ? row.limit : t('common.model_context_length_inherit'),
              ]}
              actions={
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => onChange(value.filter((_, index) => index !== i))}
                >
                  {t('common.delete')}
                </Button>
              }
            >
              <div className={styles.sectionGrid}>
                <div className="form-group">
                  <label>{labels[0]}</label>
                  <Select
                    value={row.provider}
                    options={providers}
                    ariaLabel={labels[0]}
                    disabled={disabled}
                    onChange={(provider) => patch(i, { provider })}
                  />
                </div>
                <Input
                  label={labels[1]}
                  value={row.name}
                  disabled={disabled}
                  onChange={(e) => patch(i, { name: e.target.value })}
                />
                <Input
                  label={labels[2]}
                  value={row.alias}
                  disabled={disabled}
                  onChange={(e) => patch(i, { alias: e.target.value })}
                />
                <Input
                  label={labels[3]}
                  value={row.limit}
                  type="number"
                  min={0}
                  max={MAX_MODEL_CONTEXT_LENGTH}
                  placeholder={t('common.model_context_length_inherit')}
                  disabled={disabled}
                  onChange={(e) => patch(i, { limit: e.target.value })}
                />
              </div>
              {!validOAuthWindow(row) && (
                <div className="error-box" role="alert">
                  {t('config_management.visual.validation.oauth_settings')}
                </div>
              )}
            </ConfigTableRow>
          ))}
        </ConfigTable>
      )}
      <div className={styles.actionRow}>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={disabled}
          onClick={() =>
            onChange([
              ...value,
              {
                provider: value[value.length - 1]?.provider ?? 'codex',
                name: '',
                alias: '',
                limit: '',
              },
            ])
          }
        >
          {t('oauth_model_alias.windows_add')}
        </Button>
      </div>
    </div>
  );
}
