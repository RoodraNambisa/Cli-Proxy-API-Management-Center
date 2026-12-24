import { managementErrorStatus } from '@/utils/managementError';
import { useState } from 'react';
import { oauthApi, type OAuthProvider } from '@/services/api/oauth';
import { getAuthKey } from './oauthProviderLabels';
import { deviceFlow, getErrorMessage, type Feedback, type OAuthSession } from './oauthFlow';
import { useProviderProgress } from './useProviderProgress';
export function useProviderForms(
  session: OAuthSession,
  loginProxySupported: boolean,
  feedback: Feedback
) {
  const { connection, signal } = session;
  const { t, showNotification } = feedback;
  const [xaiFlow, setXaiFlow] = useState<'device' | 'pkce'>('device');

  const { states, updateProviderState, begin, current, monitor, pending, fail, cancelAuth } =
    useProviderProgress(session, feedback);

  const startAuth = async (provider: OAuthProvider) => {
    const proxyUrl = loginProxySupported ? states[provider]?.loginProxy?.trim() : undefined;
    const proxy = proxyUrl
      ? { proxy_url: proxyUrl, save_proxy: states[provider]?.saveProxy === true }
      : undefined;
    const attempt = begin(provider, Boolean(proxy));
    if (!attempt) return;
    try {
      const res = await oauthApi.startAuth(
        provider,
        provider === 'xai' ? xaiFlow : undefined,
        proxy,
        connection
      );
      if (!current(attempt)) {
        if (!signal.aborted && res.state)
          void oauthApi.cancelAuth(res.state, connection).catch(() => {});
        return;
      }
      if (!res.state) {
        const message = t('auth_login.missing_state');
        fail(attempt, message);
        showNotification(message, 'error');
        return;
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
        const seconds = Number(res.expires_in);
        if (Number.isFinite(seconds) && seconds > 0)
          attempt.expiresAt = Date.now() + Math.max(1, Math.floor(seconds)) * 1000;
      }
      monitor(attempt, res.state);
    } catch (err: unknown) {
      if (!current(attempt)) return;
      const message = proxy ? t('oauth_proxy.failure') : getErrorMessage(err);
      fail(attempt, message);
      showNotification(
        `${t(getAuthKey(provider, 'oauth_start_error'))}${message ? ` ${message}` : ''}`,
        'error'
      );
    }
  };

  const submitCallback = async (provider: OAuthProvider) => {
    const attempt = pending(provider);
    if (!attempt || attempt.callback !== 'idle') return;
    const redirectUrl = (states[provider]?.callbackUrl || '').trim();
    if (!redirectUrl) {
      showNotification(t('auth_login.oauth_callback_required'), 'warning');
      return;
    }
    attempt.callback = 'submitting';
    updateProviderState(provider, {
      callbackSubmitting: true,
      callbackStatus: undefined,
      callbackError: undefined,
    });
    try {
      await oauthApi.submitCallback(provider, redirectUrl, connection);
      if (!current(attempt)) return;
      attempt.callback = 'accepted';
      updateProviderState(provider, {
        callbackUrl: '',
        callbackSubmitting: false,
        callbackStatus: 'success',
      });
      showNotification(t('auth_login.oauth_callback_success'), 'success');
    } catch (err: unknown) {
      if (!current(attempt)) return;
      attempt.callback = 'idle';
      const status = managementErrorStatus(err);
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
