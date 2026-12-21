import { credentialChanged } from '../credentialChange';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useNotificationStore } from '@/stores';

export function useAuthFilesFeedback() {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);

  const notifyFailure = useCallback(
    (key: string, error: unknown, fallback = '') => {
      if (credentialChanged(error)) {
        showNotification(t('credential_desk.edit_changed'), 'warning');
        return;
      }
      const message = error instanceof Error ? error.message : fallback;
      showNotification(`${t(key)}: ${message}`, 'error');
    },
    [showNotification, t]
  );

  return { t, showNotification, showConfirmation, notifyFailure };
}

export type AuthFilesFeedback = ReturnType<typeof useAuthFilesFeedback>;
