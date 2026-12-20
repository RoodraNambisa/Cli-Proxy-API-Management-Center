import type { TFunction } from 'i18next';
import type { NotificationType } from '@/types';
import { SERVER_ID_MISMATCH } from '@/services/api/serverIdentity';

export type EditorFeedback = {
  t: TFunction;
  showNotification: (message: string, type?: NotificationType) => void;
};

// A changed instance already has a persistent inline warning.
export function isInstanceMismatch(error: unknown) {
  return (error as { code?: unknown } | null)?.code === SERVER_ID_MISMATCH;
}

export function notifyRestart(
  { t, showNotification }: EditorFeedback,
  restartFields: string[] | undefined,
  commercialModeChanged?: boolean
) {
  if (restartFields) {
    const fields = restartFields.join(', ');
    showNotification(
      fields
        ? t('yaml_documents.restart_fields', {
            fields,
            defaultValue: 'Configuration saved. Restart the service to apply {{fields}}.',
          })
        : t('yaml_documents.restart', {
            defaultValue: 'Configuration saved. Restart the service to apply all changes.',
          }),
      'warning'
    );
  } else if (commercialModeChanged) {
    showNotification(t('notification.commercial_mode_restart_required'), 'warning');
  }
}
