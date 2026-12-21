import type { TFunction } from 'i18next';

// A conflict can also mean a duplicate alias, a busy task or a retained
// credential. Only the server's explicit category calls for a fresh selection.
export function credentialChanged(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('status' in error) || error.status !== 409)
    return false;
  const detail = 'details' in error ? error.details : error;
  return (
    !!detail &&
    typeof detail === 'object' &&
    'error_category' in detail &&
    detail.error_category === 'credential_changed'
  );
}

export function withSelectionHint(t: TFunction, message: string, changed: boolean) {
  return changed ? `${message} ${t('credential_desk.edit_changed')}` : message;
}
