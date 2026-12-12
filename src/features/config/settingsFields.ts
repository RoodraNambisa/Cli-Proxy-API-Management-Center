import { useTranslation } from 'react-i18next';
import type {
  PayloadParamValidationErrorCode,
  VisualConfigValidationErrorCode,
} from '@/types/visualConfig';

export function getValidationMessage(
  t: ReturnType<typeof useTranslation>['t'],
  errorCode?: VisualConfigValidationErrorCode | PayloadParamValidationErrorCode
) {
  if (!errorCode) return undefined;
  return t(`config_management.visual.validation.${errorCode}`);
}

export function limitOverrideSummary(
  value: string | undefined,
  t: ReturnType<typeof useTranslation>['t']
) {
  if (!value?.trim()) return '';
  return Number(value) === 0 ? t('traffic.unlimited') : value;
}
export function hasDirtyConfigField(dirtyFields: string[], prefixes: string[]) {
  return dirtyFields.some((field) =>
    prefixes.some((prefix) => field === prefix || field.startsWith(`${prefix}.`))
  );
}
