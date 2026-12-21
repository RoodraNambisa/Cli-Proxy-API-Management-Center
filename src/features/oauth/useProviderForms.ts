import { useState } from 'react';
import { oauthApi, type OAuthProvider } from '@/services/api/oauth';
import { getAuthKey } from './oauthProviderLabels';
import {
  cancellable,
  deviceFlow,
  getErrorMessage,
  getErrorStatus,
  type Feedback,
  type OAuthSession,
} from './oauthFlow';
import { useProviderProgress } from './useProviderProgress';
export function useProviderForms(
  session: OAuthSession,
  loginProxySupported: boolean,
  feedback: Feedback
) {
  const { connection, signal } = session;
  const { t, showNotification } = feedback;
  const [xaiFlow, setXaiFlow] = useState<'device' | 'pkce'>('device');

  const {
    states,
    updateProviderState,
    mounted,
    attempts,
    activeSessions,
    clearProviderTimers,
    resetProviderAttempt,
    startCountdown,
    startPolling,
  } = useProviderProgress(session, feedback);

  const startAuth = async (provider: OAuthProvider) => {
    if (!mounted.current) return;
    clearProviderTimers(provider);
    const attempt = Symbol(provider);
    attempts.current[provider] = attempt;
    const proxyUrl = loginProxySupported ? states[provider]?.loginProxy?.trim() : undefined;
    const proxy = proxyUrl
      ? { proxy_url: proxyUrl, save_proxy: states[provider]?.saveProxy === true }
      : undefined;
    const previousState = activeSessions.current[provider];
    delete activeSessions.current[provider];
    if (previousState) {
      void oauthApi.cancelAuth(previousState, connection).catch(() => {});
    }
    updateProviderState(provider, {
      url: undefined,
      state: undefined,
      status: 'waiting',
      loginProxy: '',
      saveProxy: false,
      proxied: Boolean(proxy),
      polling: true,
      error: undefined,
      callbackSubmitting: false,
      callbackStatus: undefined,
      callbackError: undefined,
      callbackUrl: '',
      flow: undefined,
      userCode: undefined,
      remainingSeconds: undefined,
      cancelling: false,
    });
    try {
      const res = await oauthApi.startAuth(
        provider,
        provider === 'xai' ? xaiFlow : undefined,
        proxy,
        connection
      );
      if (!mounted.current || attempts.current[provider] !== attempt) {
        if (!signal.aborted && res.state && (proxy || cancellable(provider)))
          void oauthApi.cancelAuth(res.state, connection).catch(() => {});
        return;
      }
      if (!res.state) {
        const message = t('auth_login.missing_state');
        updateProviderState(provider, {
          url: res.url,
          state: undefined,
          status: 'error',
          error: message,
          polling: false,
        });
        showNotification(message, 'error');
        return;
      }
      if (cancellable(provider) || proxy) {
        activeSessions.current[provider] = res.state;
      }
      updateProviderState(provider, {
        url: res.url,
        state: res.state,
        status: 'waiting',
        polling: true,
        flow: res.flow,
        userCode: typeof res.user_code === 'string' ? res.user_code.trim() : undefined,
      });
      if (deviceFlow(provider) || provider === 'google-ultra') {
        if (deviceFlow(provider)) window.open(res.url, '_blank', 'noopener,noreferrer');
        startCountdown(provider, res.state, res.expires_in);
      }
      startPolling(provider, res.state);
    } catch (err: unknown) {
      if (!mounted.current || attempts.current[provider] !== attempt) return;
      const message = proxy ? t('oauth_proxy.failure') : getErrorMessage(err);
      updateProviderState(provider, { status: 'error', error: message, polling: false });
      showNotification(
        `${t(getAuthKey(provider, 'oauth_start_error'))}${message ? ` ${message}` : ''}`,
        'error'
      );
    }
  };

  const cancelAuth = async (provider: OAuthProvider) => {
    const state = states[provider]?.state ?? activeSessions.current[provider];
    if (!mounted.current || !state || states[provider]?.cancelling) return;

    updateProviderState(provider, { cancelling: true });
    clearProviderTimers(provider);
    const cancellation = Symbol(provider);
    attempts.current[provider] = cancellation;
    const current = () => mounted.current && attempts.current[provider] === cancellation;
    delete activeSessions.current[provider];
    try {
      const response = await oauthApi.cancelAuth(state, connection);
      if (!current()) return;
      if (!response.cancelled) throw new Error(t('oauth_proxy.cancel_failed'));
      delete attempts.current[provider];
      resetProviderAttempt(provider);
      showNotification(t('oauth_proxy.cancelled'), 'success');
    } catch (err: unknown) {
      if (!current()) return;
      delete attempts.current[provider];
      const message = getErrorMessage(err) || t('oauth_proxy.cancel_failed');
      updateProviderState(provider, {
        status: 'error',
        error: message,
        polling: false,
        cancelling: false,
        callbackSubmitting: false,
        remainingSeconds: undefined,
      });
      showNotification(`${t('oauth_proxy.cancel_failed')} ${message}`, 'error');
    }
  };

  const submitCallback = async (provider: OAuthProvider) => {
    if (!mounted.current || states[provider]?.cancelling || states[provider]?.callbackSubmitting)
      return;
    const attempt = attempts.current[provider];
    const redirectUrl = (states[provider]?.callbackUrl || '').trim();
    if (!redirectUrl) {
      showNotification(t('auth_login.oauth_callback_required'), 'warning');
      return;
    }
    updateProviderState(provider, {
      callbackSubmitting: true,
      callbackStatus: undefined,
      callbackError: undefined,
    });
    try {
      await oauthApi.submitCallback(provider, redirectUrl, connection);
      if (!mounted.current || attempts.current[provider] !== attempt) return;
      updateProviderState(provider, { callbackSubmitting: false, callbackStatus: 'success' });
      showNotification(t('auth_login.oauth_callback_success'), 'success');
    } catch (err: unknown) {
      if (!mounted.current || attempts.current[provider] !== attempt) return;
      const status = getErrorStatus(err);
      const message = getErrorMessage(err);
      const errorMessage =
        status === 404
          ? t('auth_login.oauth_callback_upgrade_hint', {
              defaultValue: 'Please update CLI Proxy API or check the connection.',
            })
          : message || undefined;
      updateProviderState(provider, {
        callbackSubmitting: false,
        callbackStatus: 'error',
        callbackError: errorMessage,
      });
      const notificationMessage = errorMessage
        ? `${t('auth_login.oauth_callback_error')} ${errorMessage}`
        : t('auth_login.oauth_callback_error');
      showNotification(notificationMessage, 'error');
    }
  };

  return {
    states,
    xaiFlow,
    setXaiFlow,
    startAuth,
    cancelAuth,
    submitCallback,
    updateProviderState,
  };
}
