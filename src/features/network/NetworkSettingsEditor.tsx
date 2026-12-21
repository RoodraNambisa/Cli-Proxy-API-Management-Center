import { useTranslation } from 'react-i18next';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { ClientIpCheck } from './ClientIpCheck';
import { networkErrors, networkLimits, type NetworkNumber, type NetworkSettings } from '@/domain/network/settings';

export function NetworkSettingsEditor({
  value,
  onChange,
  disabled,
  dirty,
  focusTarget,
}: {
  value: NetworkSettings;
  onChange: (next: NetworkSettings) => void;
  disabled?: boolean;
  dirty?: boolean;
  focusTarget?: string;
}) {
  const { t } = useTranslation();
  const errors = networkErrors(value);
  const numeric = (field: NetworkNumber) => (
    <Input
      type="number"
      min={0}
      max={networkLimits[field]}
      disabled={disabled}
      label={t('network_settings.' + field)}
      hint={t('network_settings.' + field + '_hint')}
      error={
        errors.has(field) ? t('network_settings.range', { max: networkLimits[field] }) : undefined
      }
      value={value[field]}
      onChange={(event) => onChange({ ...value, [field]: event.target.value })}
    />
  );
  return (
    <SettingsDisclosure
      id="config-network-settings"
      title={t('network_settings.title')}
      description={t('network_settings.description')}
      focusTarget={focusTarget}
      dirty={dirty}
      errorCount={errors.size}
    >
      <div className={styles.sectionStack}>
        <ToggleSwitch
          label={t('network_settings.compression')}
          checked={value.compression}
          disabled={disabled}
          onChange={(compression) => onChange({ ...value, compression })}
        />
        <div className={styles.sectionGrid}>
          {numeric('responseMin')}
          {numeric('requestMin')}
          <div className="form-group">
            <label id="network-ws-label">{t('network_settings.sockets')}</label>
            <Select
              ariaLabelledBy="network-ws-label"
              value={value.sockets}
              disabled={disabled}
              fullWidth
              options={['legacy', 'enabled', 'disabled'].map((key) => ({
                value: key,
                label: t('network_settings.' + key),
              }))}
              onChange={(sockets) =>
                onChange({ ...value, sockets: sockets as NetworkSettings['sockets'] })
              }
            />
            <div className="hint">{t('network_settings.ws_hint')}</div>
          </div>
          {numeric('handshake')}
          {numeric('body')}
          {numeric('shutdown')}
        </div>
        <Input
          label={t('network_settings.proxies')}
          placeholder="127.0.0.1, 192.0.2.0/24"
          hint={t('network_settings.proxies_hint')}
          value={value.proxies}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, proxies: e.target.value })}
          error={errors.has('proxies') ? t('network_settings.invalid_peer') : undefined}
        />
        <ClientIpCheck />
      </div>
    </SettingsDisclosure>
  );
}
