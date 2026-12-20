import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNotificationStore, useQuotaStore } from '@/stores';
import type { AuthFileItem, CodexRateLimitResetCredit } from '@/types';
import { formatShanghaiDateTime } from '@/utils/quota';
import { credentialIdentity } from '@/utils/credentialIdentity';

export function useResetCreditConfirmation(
  enabled: boolean,
  credential?: string,
  credits?: CodexRateLimitResetCredit[]
) {
  const { t } = useTranslation();
  const pending = useRef<(() => Promise<void>) | null>(null);

  useLayoutEffect(
    () => () => {
      const notifications = useNotificationStore.getState();
      if (pending.current && notifications.confirmation.options?.onConfirm === pending.current)
        notifications.hideConfirmation();
      pending.current = null;
    },
    [enabled, credential, credits]
  );

  return (
    file: AuthFileItem,
    credit: CodexRateLimitResetCredit,
    spend: (creditId: string) => Promise<void>
  ) => {
    const creditId = credit.id.trim();
    if (!enabled || !creditId || file.disabled) return;
    const generation = useQuotaStore.getState().generation;
    const identity = credentialIdentity(file);
    const onConfirm = async () => {
      if (pending.current !== onConfirm) return;
      // Consume the confirmation before yielding, even if the request fails.
      pending.current = null;
      const store = useQuotaStore.getState();
      const current = store.identities.get(file.name);
      if (
        useNotificationStore.getState().confirmation.options?.onConfirm !== onConfirm ||
        generation !== store.generation ||
        (current !== undefined && current !== identity) ||
        !store.codexQuota[file.name]?.resetCredits?.includes(credit)
      )
        return;
      await spend(creditId);
    };
    pending.current = onConfirm;
    useNotificationStore.getState().showConfirmation({
      title: t('codex_quota.reset_confirm_title'),
      message: t('codex_quota.reset_credit_confirm_message', {
        name: file.name,
        expiresAt: formatShanghaiDateTime(credit.expiresAt) || credit.expiresAt,
      }),
      confirmText: t('codex_quota.reset_confirm_button'),
      variant: 'primary',
      onConfirm,
    });
  };
}
