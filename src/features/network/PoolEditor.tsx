import { useTranslation } from 'react-i18next';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import styles from '@/features/providerCredentials/ProviderCredentialEditor.module.scss';
import { validPool, type PoolSettings } from '@/domain/network/settings';

export function PoolEditor({
  value,
  onChange,
  disabled,
  inherited,
}: {
  value?: PoolSettings | null;
  onChange: (value: PoolSettings | null) => void;
  disabled: boolean;
  inherited: boolean;
}) {
  const { t } = useTranslation();
  const mode = value == null ? 'default' : value.enabled === false ? 'disabled' : 'enabled';
  return (
    <section className={styles.section}>
      <strong id="credential-pool-label">{t('network_settings.pool')}</strong>
      <Select
        ariaLabelledBy="credential-pool-label"
        value={mode}
        disabled={disabled}
        fullWidth
        options={[
          {
            value: 'default',
            label: t(inherited ? 'network_settings.inherit' : 'network_settings.default'),
          },
          { value: 'enabled', label: t('network_settings.pool_on') },
          { value: 'disabled', label: t('network_settings.pool_off') },
        ]}
        onChange={(v) => onChange(v === 'default' ? null : { enabled: v === 'enabled' })}
      />
      <div className={styles.hint}>{t('network_settings.pool_hint')}</div>
      {mode === 'enabled' && (
        <div className={styles.grid}>
          <Input
            disabled={disabled}
            label={t('network_settings.idle')}
            placeholder="300s"
            value={value?.['idle-conn-timeout'] ?? '300s'}
            onChange={(e) => onChange({ ...value, 'idle-conn-timeout': e.target.value })}
          />
          <Input
            disabled={disabled}
            type="number"
            min={0}
            max={100}
            label={t('network_settings.count')}
            value={value?.['max-idle-conns-per-host'] ?? 2}
            onChange={(e) =>
              onChange({
                ...value,
                'max-idle-conns-per-host':
                  e.target.value === '' ? undefined : Number(e.target.value),
              })
            }
          />
        </div>
      )}
      {!validPool(value) && (
        <div className="error-box" role="alert">
          {t('network_settings.pool_invalid')}
        </div>
      )}
    </section>
  );
}
