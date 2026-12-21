import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { authFilesApi } from '@/services/api/authFiles';
import { oauthApi, type OAuthProvider } from '@/services/api/oauth';
import { getAuthKey } from './oauthProviderLabels';
import type { ProviderState } from './OAuthFormViews';
import { cancellable, getErrorMessage, type Feedback, type OAuthSession } from './oauthFlow';
const SUCCESS_RESET_DELAY_MS = 5000;

// Owned by the keyed page, independent of which provider rows are expanded.
export function useProviderProgress(
  { connection, signal }: OAuthSession,
  { t, showNotification }: Feedback
) {
  const mounted = useRef(false);
  const [states, setStates] = useState<Record<OAuthProvider, ProviderState>>(
    {} as Record<OAuthProvider, ProviderState>
  );
  const pollingTimers = useRef<Partial<Record<OAuthProvider, number>>>({});
  const countdownTimers = useRef<Partial<Record<OAuthProvider, number>>>({});
  const successResetTimers = useRef<Partial<Record<OAuthProvider, number>>>({});
  const attempts = useRef<Partial<Record<OAuthProvider, symbol>>>({});
  const activeSessions = useRef<Partial<Record<OAuthProvider, string>>>({});

  const clearTimers = useCallback(() => {
    Object.values(pollingTimers.current).forEach((timer) => {
      if (timer !== undefined) window.clearInterval(timer);
    });
    Object.values(successResetTimers.current).forEach((timer) => {
      if (timer !== undefined) window.clearTimeout(timer);
    });
    Object.values(countdownTimers.current).forEach((timer) => {
      if (timer !== undefined) window.clearInterval(timer);
    });
    pollingTimers.current = {};
    countdownTimers.current = {};
    successResetTimers.current = {};
  }, []);

  useLayoutEffect(() => {
    if (signal.aborted) return;
    mounted.current = true;
    const retire = () => {
      if (!mounted.current) return;
      mounted.current = false;
      clearTimers();
      const pendingStates = Object.values(activeSessions.current).filter((state): state is string =>
        Boolean(state)
      );
      activeSessions.current = {};
      attempts.current = {};
      if (signal.aborted) return;
      pendingStates.forEach((state) => {
        void oauthApi.cancelAuth(state, connection).catch(() => {});
      });
    };
    signal.addEventListener('abort', retire, { once: true });
    return () => {
      signal.removeEventListener('abort', retire);
      retire();
    };
  }, [clearTimers, connection, signal]);

  const updateProviderState = (provider: OAuthProvider, next: Partial<ProviderState>) => {
    setStates((prev) => ({
      ...prev,
      [provider]: { ...(prev[provider] ?? {}), ...next },
    }));
  };

  const clearPollingTimer = (provider: OAuthProvider) => {
    const timer = pollingTimers.current[provider];
    if (timer !== undefined) {
      window.clearInterval(timer);
      delete pollingTimers.current[provider];
    }
  };

  const clearSuccessResetTimer = (provider: OAuthProvider) => {
    const timer = successResetTimers.current[provider];
    if (timer !== undefined) {
      window.clearTimeout(timer);
      delete successResetTimers.current[provider];
    }
  };

  const clearCountdownTimer = (provider: OAuthProvider) => {
    const timer = countdownTimers.current[provider];
    if (timer !== undefined) {
      window.clearInterval(timer);
      delete countdownTimers.current[provider];
    }
  };

  const clearProviderTimers = (provider: OAuthProvider) => {
    clearPollingTimer(provider);
    clearCountdownTimer(provider);
    clearSuccessResetTimer(provider);
  };

  const resetProviderAttempt = (provider: OAuthProvider) => {
    clearProviderTimers(provider);
    setStates((prev) => ({ ...prev, [provider]: {} }));
  };

  const completeProviderAuth = (provider: OAuthProvider) => {
    delete attempts.current[provider];
    delete activeSessions.current[provider];
    clearPollingTimer(provider);
    clearCountdownTimer(provider);
    clearSuccessResetTimer(provider);
    updateProviderState(provider, {
      url: undefined,
      state: undefined,
      status: 'success',
      error: undefined,
      polling: false,
      callbackUrl: '',
      callbackSubmitting: false,
      callbackStatus: undefined,
      callbackError: undefined,
      flow: undefined,
      userCode: undefined,
      remainingSeconds: undefined,
      cancelling: false,
    });
    if (cancellable(provider)) {
      void authFilesApi.list().catch(() => {});
    }
    successResetTimers.current[provider] = window.setTimeout(() => {
      resetProviderAttempt(provider);
    }, SUCCESS_RESET_DELAY_MS);
  };

  const failProviderAuth = (
    provider: OAuthProvider,
    message: string,
    options?: { cancelPending?: boolean }
  ) => {
    const pendingState = activeSessions.current[provider];
    delete attempts.current[provider];
    delete activeSessions.current[provider];
    clearProviderTimers(provider);
    updateProviderState(provider, {
      status: 'error',
      error: message,
      callbackSubmitting: false,
      polling: false,
      remainingSeconds: undefined,
      cancelling: false,
    });
    if (options?.cancelPending && pendingState) {
      void oauthApi.cancelAuth(pendingState, connection).catch(() => {});
    }
  };

  const startCountdown = (provider: OAuthProvider, state: string, expiresIn?: number) => {
    clearCountdownTimer(provider);
    const durationSeconds = Number(expiresIn);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return;

    const safeDuration = Math.max(1, Math.floor(durationSeconds));
    let remainingSeconds = safeDuration;
    updateProviderState(provider, { remainingSeconds: safeDuration });

    countdownTimers.current[provider] = window.setInterval(() => {
      remainingSeconds = Math.max(0, remainingSeconds - 1);
      if (activeSessions.current[provider] !== state) {
        clearCountdownTimer(provider);
        return;
      }
      if (remainingSeconds > 0) {
        updateProviderState(provider, { remainingSeconds });
        return;
      }

      failProviderAuth(provider, t(getAuthKey(provider, 'oauth_timeout')), { cancelPending: true });
      showNotification(t(getAuthKey(provider, 'oauth_timeout')), 'error');
    }, 1000);
  };

  const startPolling = (provider: OAuthProvider, state: string) => {
    clearPollingTimer(provider);
    let reading = false;
    const timer = window.setInterval(async () => {
      if (reading) return;
      reading = true;
      try {
        const res = await oauthApi.getAuthStatus(state, connection);
        if (!mounted.current || pollingTimers.current[provider] !== timer) return;
        if (cancellable(provider) && activeSessions.current[provider] !== state) return;
        if (res.status === 'ok') {
          completeProviderAuth(provider);
          showNotification(t(getAuthKey(provider, 'oauth_status_success')), 'success');
        } else if (res.status === 'error') {
          const message = res.error || t(getAuthKey(provider, 'oauth_status_error'));
          failProviderAuth(provider, message);
          showNotification(
            `${t(getAuthKey(provider, 'oauth_status_error'))} ${res.error || ''}`,
            'error'
          );
        }
      } catch (err: unknown) {
        if (!mounted.current || pollingTimers.current[provider] !== timer) return;
        if (cancellable(provider) && activeSessions.current[provider] !== state) return;
        const message = getErrorMessage(err) || t(getAuthKey(provider, 'oauth_polling_error'));
        failProviderAuth(provider, message, { cancelPending: true });
        showNotification(`${t(getAuthKey(provider, 'oauth_polling_error'))} ${message}`, 'error');
      } finally {
        reading = false;
      }
    }, 3000);
    pollingTimers.current[provider] = timer;
  };

  return {
    states,
    updateProviderState,
    mounted,
    attempts,
    activeSessions,
    clearProviderTimers,
    resetProviderAttempt,
    startCountdown,
    startPolling,
  };
}
