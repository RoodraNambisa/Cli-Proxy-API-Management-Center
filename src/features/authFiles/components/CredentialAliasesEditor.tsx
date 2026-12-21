import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { aliasesInvalid, type CredentialAlias } from '@/domain/credentials/aliases';
import styles from '@/components/config/VisualConfigEditor.module.scss';

export function CredentialAliasesEditor({
  rows,
  onChange,
  disabled,
}: {
  rows: CredentialAlias[];
  onChange: (rows: CredentialAlias[]) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const patch = (index: number, values: Partial<CredentialAlias>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...values } : row)));
  return (
    <section className={styles.blockStack}>
      <div className={styles.ruleCardHeader}>
        <strong className={styles.ruleCardTitle}>{t('oauth_model_alias.credential_title')}</strong>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={disabled}
          onClick={() => onChange([...rows, { name: '', alias: '', fork: true }])}
        >
          {t('oauth_model_alias.add_alias')}
        </Button>
      </div>
      <div className="hint">{t('oauth_model_alias.credential_hint')}</div>
      {rows.map((row, i) => (
        <div className={styles.ruleCard} key={i}>
          <div className={styles.sectionGrid}>
            <Input
              label={t('oauth_model_alias.alias_name_placeholder')}
              disabled={disabled}
              value={row.name}
              onChange={(e) => patch(i, { name: e.target.value })}
            />
            <Input
              label={t('oauth_model_alias.alias_placeholder')}
              disabled={disabled}
              value={row.alias}
              onChange={(e) => patch(i, { alias: e.target.value })}
            />
          </div>
          <Input
            label={t('common.model_display_name_label')}
            disabled={disabled}
            value={row['display-name'] ?? ''}
            onChange={(e) => patch(i, { 'display-name': e.target.value })}
          />
          <div className={styles.ruleCardHeader}>
            <ToggleSwitch
              label={t('oauth_model_alias.alias_fork_label')}
              checked={Boolean(row.fork)}
              disabled={disabled}
              onChange={(fork) => patch(i, { fork })}
            />
            <ToggleSwitch
              label={t('oauth_model_alias.force_mapping')}
              checked={Boolean(row['force-mapping'])}
              disabled={disabled}
              onChange={(value) => patch(i, { 'force-mapping': value })}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => onChange(rows.filter((_, index) => i !== index))}
            >
              {t('common.delete')}
            </Button>
          </div>
        </div>
      ))}
      {aliasesInvalid(rows) && (
        <div className="error-box" role="alert">
          {t('oauth_model_alias.credential_invalid')}
        </div>
      )}
    </section>
  );
}
