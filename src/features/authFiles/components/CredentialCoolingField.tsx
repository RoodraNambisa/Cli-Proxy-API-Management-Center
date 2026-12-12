import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/ui/Select';

export function CredentialCoolingField({
  value,
  onChange,
  disabled,
  batch = false,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  batch?: boolean;
}) {
  const id = useId();
  const { t } = useTranslation();
  return (
    <div className="form-group">
      <label htmlFor={id}>{t('credential_editor.cooling')}</label>
      <Select
        id={id}
        fullWidth
        disabled={disabled}
        value={value || 'inherit'}
        ariaLabel={t('credential_editor.cooling')}
        onChange={(next) => onChange(next === 'inherit' ? '' : next)}
        options={[
          {
            value: 'inherit',
            label: t(batch ? 'credential_editor.keep' : 'credential_editor.cooling_default'),
          },
          { value: 'false', label: t('credential_editor.cooling_on') },
          { value: 'true', label: t('credential_editor.cooling_off') },
        ]}
      />
    </div>
  );
}
