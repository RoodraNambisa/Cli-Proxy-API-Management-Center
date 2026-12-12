import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useCodexImageSupport } from '@/hooks/useCodexImageSupport';
import {
  codexImageChoice,
  codexImageModeFromFile,
  normalizeCodexImageMode,
  type CodexImageMode,
} from '@/utils/codexImageGeneration';
import type { AuthFileItem } from '@/types/authFile';

type Props = {
  value?: CodexImageMode | null;
  onChange: (mode: CodexImageMode | null) => void;
  disabled?: boolean;
  id?: string;
};

export function CodexImageGenerationSelect({ value, onChange, disabled, id }: Props) {
  const { t } = useTranslation();
  const control = useId();
  const selected = codexImageChoice(value);
  return (
    <div id={id} className="form-group">
      <label htmlFor={control}>{t('codex_image_policy.label')}</label>
      <select
        className="input"
        id={control}
        value={selected}
        aria-describedby={`${control}-hint`}
        disabled={disabled}
        onChange={({ target }) =>
          onChange(target.value === 'inherit' ? null : normalizeCodexImageMode(target.value))
        }
      >
        {['inherit', 'false', 'chat', 'true', 'passthrough'].map((key) => (
          <option key={key} value={key}>
            {t(`codex_image_policy.modes.${key}`)}
          </option>
        ))}
      </select>
      <div id={`${control}-hint`} className="hint">
        {t(`codex_image_policy.hints.${selected}`)} {t('codex_image_policy.limit')}
      </div>
    </div>
  );
}

export function CodexImageGenerationSummary({
  file,
  className,
  labelClassName,
  valueClassName,
}: {
  file: AuthFileItem;
  className: string;
  labelClassName?: string;
  valueClassName?: string;
}) {
  const { t } = useTranslation();
  const supported = useCodexImageSupport();
  if (!supported && file.capabilities?.disable_image_generation !== true) return null;
  const choice = codexImageChoice(codexImageModeFromFile(file));
  return (
    <div className={className} title={t('codex_image_policy.limit')}>
      <span className={labelClassName}>{t('codex_image_policy.label')}</span>
      <strong className={valueClassName}>{t(`codex_image_policy.modes.${choice}`)}</strong>
    </div>
  );
}
