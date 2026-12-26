import type { TFunction } from 'i18next';

export { credentialChanged } from '@/domain/credentials/selection';

export function withSelectionHint(t: TFunction, message: string, changed: boolean) {
  return changed ? `${message} ${t('credential_desk.edit_changed')}` : message;
}
