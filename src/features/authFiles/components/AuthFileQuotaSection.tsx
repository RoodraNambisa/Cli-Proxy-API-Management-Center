import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import type { QuotaStatusState } from '@/components/quota/QuotaCard';
import { useCredentialQuotaRequest, type QuotaAction } from '../hooks/useCredentialQuotaRefresh';
import {
  ANTIGRAVITY_CONFIG,
  CLAUDE_CONFIG,
  CODEX_CONFIG,
  KIMI_CONFIG,
  XAI_CONFIG,
  type QuotaConfig,
} from '@/components/quota';
import { Button } from '@/components/ui/Button';
import { useNotificationStore, useQuotaStore } from '@/stores';
import { quotaIdentity } from '@/stores/useQuotaStore';
import type { AuthFileItem, CodexRateLimitResetCredit } from '@/types';
import { formatShanghaiDateTime } from '@/utils/quota';
import {
  isRuntimeOnlyAuthFile,
  resolveQuotaErrorMessage,
  type QuotaProviderType,
} from '@/features/authFiles/constants';
import { QuotaProgressBar } from '@/features/authFiles/components/QuotaProgressBar';
import styles from '@/pages/AuthFilesPage.module.scss';

type QuotaState = QuotaStatusState & { resetCredits?: CodexRateLimitResetCredit[] };
export type AuthFileQuotaSectionProps = {
  file: AuthFileItem;
  quotaType: QuotaProviderType;
  disableControls: boolean;
  statusUpdating?: boolean;
};

export function AuthFileQuotaSection({ quotaType, ...props }: AuthFileQuotaSectionProps) {
  switch (quotaType) {
    case 'antigravity':
      return <QuotaDetails {...props} config={ANTIGRAVITY_CONFIG} />;
    case 'claude':
      return <QuotaDetails {...props} config={CLAUDE_CONFIG} />;
    case 'codex':
      return <QuotaDetails {...props} config={CODEX_CONFIG} />;
    case 'kimi':
      return <QuotaDetails {...props} config={KIMI_CONFIG} />;
    case 'xai':
      return <QuotaDetails {...props} config={XAI_CONFIG} />;
  }
}

function QuotaDetails<T extends QuotaState, Data, Credits>({
  file,
  disableControls,
  statusUpdating = false,
  config,
}: Omit<AuthFileQuotaSectionProps, 'quotaType'> & { config: QuotaConfig<T, Data, Credits> }) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const [busy, setBusy] = useState<{ action: QuotaAction } | null>(null);
  const pendingConfirm = useRef<(() => Promise<void>) | null>(null);
  const currentLayer = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const quotaReadBlocked =
    !currentLayer ||
    disableControls ||
    isRuntimeOnlyAuthFile(file) ||
    (config.type === 'codex' &&
      (file.retained_for_dependents === true || file.deletion_state === 'retained_for_dependents'));

  const quotaLocked = quotaReadBlocked || statusUpdating;
  const fileIdentity = useMemo(() => quotaIdentity(file), [file]);
  const quota = useQuotaStore((state) => {
    const identity = state.identities.get(file.name);
    if (identity !== undefined && identity !== fileIdentity) return undefined;
    return config.storeSelector(state)[file.name];
  });
  const { prepare, isCurrent } = useCredentialQuotaRequest(
    config,
    file.disabled ? 'disabled:' + fileIdentity : fileIdentity,
    !quotaLocked
  );
  const resetCreditsRefreshing = busy?.action === 'credits';
  const resettingCreditId = typeof busy?.action === 'object' ? busy.action.creditId : null;
  const quotaStatus = busy?.action === 'usage' ? 'loading' : (quota?.status ?? 'idle');

  const refresh = async (action: QuotaAction) => {
    if (quotaLocked || quotaStatus === 'loading' || busy) return;
    const load = prepare(file, action, 'card');
    if (!load) return;
    const request = { action };
    setBusy(request);
    try {
      const result = await load();
      if (!result || !isCurrent()) return;
      const key =
        action === 'usage'
          ? 'auth_files.quota_refresh'
          : action === 'credits'
            ? 'auth_files.reset_credits_refresh'
            : 'codex_quota.reset';
      showNotification(
        t(key + (result.success ? '_success' : '_failed'), {
          name: file.name,
          message: result.message,
        }),
        result.success ? 'success' : result.warning ? 'warning' : 'error'
      );
    } finally {
      setBusy((current) => (current === request ? null : current));
    }
  };

  useLayoutEffect(
    () => () => {
      const notifications = useNotificationStore.getState();
      if (
        pendingConfirm.current &&
        notifications.confirmation.options?.onConfirm === pendingConfirm.current
      )
        notifications.hideConfirmation();
      pendingConfirm.current = null;
    },
    [isCurrent, quota?.resetCredits]
  );

  const resetQuotaForFile = (credit: CodexRateLimitResetCredit) => {
    const creditId = credit.id.trim();
    if (!creditId || quotaLocked || file.disabled || busy || !config.resetQuota) return;
    const onConfirm = async () => {
      if (
        pendingConfirm.current !== onConfirm ||
        useNotificationStore.getState().confirmation.options?.onConfirm !== onConfirm ||
        !useQuotaStore.getState().codexQuota[file.name]?.resetCredits?.includes(credit)
      )
        return;
      pendingConfirm.current = null;
      await refresh({ creditId });
    };
    pendingConfirm.current = onConfirm;
    showConfirmation({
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

  const canRefreshQuota = !quotaLocked && !busy && quotaStatus !== 'loading';
  const supportsResetCredits = Boolean(
    config.fetchResetCredits && config.buildResetCreditsSuccessState
  );
  const quotaErrorMessage = resolveQuotaErrorMessage(
    t,
    quota?.errorStatus,
    quota?.error || t('common.unknown_error')
  );

  if (quotaReadBlocked && quotaStatus === 'idle') return null;

  return (
    <div className={styles.quotaSection}>
      {!quotaReadBlocked && (
        <div className={styles.quotaInlineActions}>
          <button
            type="button"
            className={styles.quotaInlineAction}
            onClick={() => void refresh('usage')}
            disabled={!canRefreshQuota}
            title={file.disabled ? t('auth_files.disabled_quota_refresh_hint') : undefined}
          >
            {t(`${config.i18nPrefix}.refresh_button`)}
          </button>
          {supportsResetCredits && (
            <button
              type="button"
              className={styles.quotaInlineAction}
              onClick={() => void refresh('credits')}
              disabled={!canRefreshQuota}
              title={file.disabled ? t('auth_files.disabled_quota_refresh_hint') : undefined}
            >
              {resetCreditsRefreshing
                ? t('codex_quota.reset_credits_loading')
                : t('codex_quota.refresh_reset_credits_button')}
            </button>
          )}
        </div>
      )}
      {quotaStatus === 'loading' ? (
        <div className={styles.quotaMessage}>{t(`${config.i18nPrefix}.loading`)}</div>
      ) : quotaStatus === 'error' ? (
        <div className={styles.quotaError}>
          {t(`${config.i18nPrefix}.load_failed`, {
            message: quotaErrorMessage,
          })}
        </div>
      ) : quota && quotaStatus !== 'idle' ? (
        config.renderQuotaItems(quota, t, {
          styles,
          QuotaProgressBar,
          renderResetCreditAction: config.resetQuota
            ? (credit: CodexRateLimitResetCredit) => (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className={styles.codexResetCreditAction}
                  onClick={() => resetQuotaForFile(credit)}
                  disabled={
                    quotaLocked ||
                    file.disabled ||
                    resetCreditsRefreshing ||
                    resettingCreditId !== null
                  }
                  loading={resettingCreditId === credit.id.trim()}
                  title={t('codex_quota.use_reset_credit_button')}
                  aria-label={t('codex_quota.use_reset_credit_button')}
                >
                  {t('codex_quota.use_reset_credit_button')}
                </Button>
              )
            : undefined,
        })
      ) : null}
    </div>
  );
}
