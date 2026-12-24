import { useLayoutEffect, useRef, useState } from 'react';
import { oauthApi, type OAuthProvider } from '@/services/api/oauth';
import { getAuthKey } from './oauthProviderLabels';
import { getErrorMessage, type Feedback, type OAuthSession, type ProviderState } from './oauthFlow';
import { ProviderAttempt } from './providerAttempt';

// The keyed page owns one independent attempt per provider, even when folded.
export function useProviderProgress(
  { connection, signal, requireKnown }: OAuthSession,
  { t, showNotification }: Feedback
) {
  const [states, setStates] = useState<Partial<Record<OAuthProvider, ProviderState>>>({});
  const mounted = useRef(false);
  const attempts = useRef(new Map<OAuthProvider, ProviderAttempt>());

  useLayoutEffect(() => {
    if (signal.aborted) return;
    mounted.current = true;
    const retire = () => {
      if (!mounted.current) return;
      mounted.current = false;
      for (const attempt of attempts.current.values()) {
        const { state, cancelling } = attempt;
        attempt.dispose();
        if (state && !cancelling && !signal.aborted)
          void oauthApi.cancelAuth(state, connection).catch(() => {});
      }
      attempts.current.clear();
    };
    signal.addEventListener('abort', retire, { once: true });
    return () => {
      signal.removeEventListener('abort', retire);
      retire();
    };
  }, [connection, signal]);

  const replace = (provider: OAuthProvider, next: ProviderState) => {
    setStates((prev) => ({ ...prev, [provider]: next }));
  };
  const updateProviderState = (provider: OAuthProvider, next: Partial<ProviderState>) => {
    setStates((prev) => ({ ...prev, [provider]: { ...prev[provider], ...next } }));
  };
  const owns = (attempt: ProviderAttempt) =>
    mounted.current && !signal.aborted && attempts.current.get(attempt.provider) === attempt;
  const current = (attempt: ProviderAttempt) => owns(attempt) && !attempt.settled;
  const begin = (provider: OAuthProvider, proxied: boolean) => {
    const previous = attempts.current.get(provider);
    if (!mounted.current || signal.aborted || (previous && !previous.settled)) return;
    previous?.dispose();
    const attempt = new ProviderAttempt(provider, requireKnown);
    attempts.current.set(provider, attempt);
    replace(provider, { status: 'waiting', polling: true, proxied });
    return attempt;
  };

  const reset = (attempt: ProviderAttempt) => {
    if (!owns(attempt)) return;
    attempt.dispose();
    attempts.current.delete(attempt.provider);
    replace(attempt.provider, {});
  };
  const fail = (attempt: ProviderAttempt, message: string, cancelPending = false) => {
    if (!current(attempt)) return;
    const { provider, state } = attempt;
    reset(attempt);
    replace(provider, { status: 'error', error: message });
    if (cancelPending && state) void oauthApi.cancelAuth(state, connection).catch(() => {});
  };
  const complete = (attempt: ProviderAttempt) => {
    attempt.showSuccess(() => reset(attempt));
    replace(attempt.provider, { status: 'success' });
    showNotification(t(getAuthKey(attempt.provider, 'oauth_status_success')), 'success');
  };

  const monitor = (attempt: ProviderAttempt, state: string) => {
    const { provider } = attempt;
    attempt.state = state;
    attempt.watch(
      async (readSignal) => {
        try {
          const res = await oauthApi.getAuthStatus(
            state,
            connection,
            readSignal,
            attempt.requireKnown
          );
          if (readSignal.aborted || !current(attempt)) return;
          if (res.status === 'ok') {
            complete(attempt);
          } else if (res.status === 'error' && res.code === 'oauth_result_unavailable') {
            reset(attempt);
            replace(provider, { status: 'unknown' });
            showNotification(t('oauth_workspace.check_credentials'), 'warning');
          } else if (res.status === 'error') {
            const label = t(getAuthKey(provider, 'oauth_status_error'));
            fail(attempt, res.error || label);
            showNotification(res.error ? label + ' ' + res.error : label, 'error');
          }
        } catch (err) {
          if (readSignal.aborted || !current(attempt)) return;
          const label = t(getAuthKey(provider, 'oauth_polling_error'));
          const message = getErrorMessage(err);
          fail(attempt, message || label, true);
          showNotification(message ? label + ' ' + message : label, 'error');
        }
      },
      (remainingSeconds) => {
        if (!current(attempt)) return;
        if (remainingSeconds > 0) {
          updateProviderState(provider, { remainingSeconds });
        } else {
          const message = t(getAuthKey(provider, 'oauth_timeout'));
          fail(attempt, message, true);
          showNotification(message, 'error');
        }
      }
    );
  };

  const cancelAuth = async (provider: OAuthProvider) => {
    const attempt = attempts.current.get(provider);
    if (!attempt?.state || attempt.cancelling || !current(attempt)) return;
    const { state } = attempt;
    attempt.cancelling = true;
    attempt.pause();
    updateProviderState(provider, { cancelling: true });
    try {
      const res = await oauthApi.cancelAuth(state, connection);
      if (!current(attempt)) return;
      if (res.cancelled) {
        reset(attempt);
        showNotification(t('oauth_proxy.cancelled'), 'success');
        return;
      }
      // The save may have won the race. Only status polling can confirm it.
      attempt.expiresAt = undefined;
      showNotification(t('oauth_proxy.cancel_pending'), 'info');
    } catch {
      if (!current(attempt)) return;
      showNotification(t('oauth_proxy.cancel_failed'), 'error');
    }
    attempt.cancelling = false;
    updateProviderState(provider, { cancelling: false, remainingSeconds: undefined });
    monitor(attempt, state);
  };

  const pending = (provider: OAuthProvider) => {
    const attempt = attempts.current.get(provider);
    return attempt?.state && current(attempt) && !attempt.cancelling ? attempt : undefined;
  };
  return { states, updateProviderState, begin, current, monitor, pending, fail, cancelAuth };
}
