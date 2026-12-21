import { managementConnectionKey } from '@/utils/managementConnectionKey';
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useChannelProviders } from '@/hooks/useChannelProviders';
import {
  OAuthProviderCard,
  VertexImportRow,
  type ProviderState,
  type VertexImportResult,
  type VertexImportFields,
} from '@/features/oauth/OAuthFormViews';
import { PROVIDERS, getAuthKey } from '@/features/oauth/oauthProviderLabels';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import { useAuthStore, useConfigStore, useNotificationStore, useThemeStore } from '@/stores';
import { oauthApi, type OAuthProvider } from '@/services/api/oauth';
import { authFilesApi } from '@/services/api/authFiles';
import { vertexApi, type VertexImportResponse } from '@/services/api/vertex';
import { copyToClipboard } from '@/utils/clipboard';
import styles from '@/styles/views/OAuthPage.module.scss';

type Feedback = {
  t: TFunction;
  showNotification: ReturnType<typeof useNotificationStore.getState>['showNotification'];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  return typeof error === 'string' ? error : '';
}

function getErrorStatus(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  return typeof error.status === 'number' ? error.status : undefined;
}

const CALLBACK_SUPPORTED: OAuthProvider[] = [
  'codex',
  'anthropic',
  'antigravity',
  'devin',
  'google-ultra',
];
const cancellable = (id: OAuthProvider) =>
  id === 'google-ultra' || id === 'xai' || id === 'copilot' || id === 'devin' || id === 'meta';
const deviceFlow = (id: OAuthProvider) => id === 'xai' || id === 'copilot' || id === 'meta';
const SUCCESS_RESET_DELAY_MS = 5000;

// Owned by the keyed page, independent of which provider rows are expanded.
function useProviderProgress(
  connection: ApiClientConnectionSnapshot,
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

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimers();
      const pendingStates = Object.values(activeSessions.current).filter((state): state is string =>
        Boolean(state)
      );
      activeSessions.current = {};
      attempts.current = {};
      pendingStates.forEach((state) => {
        void oauthApi.cancelAuth(state, connection).catch(() => {});
      });
    };
  }, [clearTimers, connection]);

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
    const timer = window.setInterval(async () => {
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

function useProviderForms(
  connection: ApiClientConnectionSnapshot,
  loginProxySupported: boolean,
  feedback: Feedback
) {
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
  } = useProviderProgress(connection, feedback);

  const startAuth = async (provider: OAuthProvider) => {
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
        if (res.state && (proxy || cancellable(provider)))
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
    if (!state || states[provider]?.cancelling) return;

    updateProviderState(provider, { cancelling: true });
    clearProviderTimers(provider);
    delete attempts.current[provider];
    delete activeSessions.current[provider];
    try {
      const response = await oauthApi.cancelAuth(state, connection);
      if (!response.cancelled) throw new Error(t('oauth_proxy.cancel_failed'));
      resetProviderAttempt(provider);
      showNotification(t('oauth_proxy.cancelled'), 'success');
    } catch (err: unknown) {
      const message = getErrorMessage(err) || t('oauth_proxy.cancel_failed');
      updateProviderState(provider, {
        status: 'error',
        error: message,
        polling: false,
        cancelling: false,
        remainingSeconds: undefined,
      });
      showNotification(`${t('oauth_proxy.cancel_failed')} ${message}`, 'error');
    }
  };

  const submitCallback = async (provider: OAuthProvider) => {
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
      updateProviderState(provider, { callbackSubmitting: false, callbackStatus: 'success' });
      showNotification(t('auth_login.oauth_callback_success'), 'success');
    } catch (err: unknown) {
      if (attempts.current[provider] !== attempt) return;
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

function useVertexImportForm({ t, showNotification }: Feedback) {
  const [vertexState, setVertexState] = useState<VertexImportFields & { file?: File }>({
    fileName: '',
    location: '',
    loading: false,
  });
  const vertexFileInputRef = useRef<HTMLInputElement | null>(null);
  const handleVertexFilePick = () => {
    vertexFileInputRef.current?.click();
  };

  const handleVertexFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.name.endsWith('.json')) {
      showNotification(t('vertex_import.file_required'), 'warning');
      event.target.value = '';
      return;
    }
    setVertexState((prev) => ({
      ...prev,
      file,
      fileName: file.name,
      error: undefined,
      result: undefined,
    }));
    event.target.value = '';
  };

  const handleVertexImport = async () => {
    if (!vertexState.file) {
      const message = t('vertex_import.file_required');
      setVertexState((prev) => ({ ...prev, error: message }));
      showNotification(message, 'warning');
      return;
    }
    const location = vertexState.location.trim();
    setVertexState((prev) => ({ ...prev, loading: true, error: undefined, result: undefined }));
    try {
      const res: VertexImportResponse = await vertexApi.importCredential(
        vertexState.file,
        location || undefined
      );
      const result: VertexImportResult = {
        projectId: res.project_id,
        email: res.email,
        location: res.location,
        authFile: res['auth-file'] ?? res.auth_file,
      };
      setVertexState((prev) => ({ ...prev, loading: false, result }));
      showNotification(t('vertex_import.success'), 'success');
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      setVertexState((prev) => ({
        ...prev,
        loading: false,
        error: message || t('notification.upload_failed'),
      }));
      const notification = message
        ? `${t('notification.upload_failed')}: ${message}`
        : t('notification.upload_failed');
      showNotification(notification, 'error');
    }
  };

  const handleLocationChange = (e: ChangeEvent<HTMLInputElement>) => {
    setVertexState((prev) => ({
      ...prev,
      location: e.target.value,
    }));
  };

  const { fileName, location, loading, error, result } = vertexState;
  return {
    vertexState: { fileName, location, loading, error, result },
    handleLocationChange,
    vertexFileInputRef,
    handleVertexFilePick,
    handleVertexFileChange,
    handleVertexImport,
  };
}

export function OAuthPage() {
  const key = useAuthStore(managementConnectionKey);
  return <OAuthLoginPage key={key} />;
}

function OAuthLoginPage() {
  const [connection] = useState(() => apiClient.captureConnection());
  const loginProxySupported = useConfigStore(
    (state) => state.config?.raw?.['oauth-login-proxy-supported'] === true
  );
  const { t } = useTranslation();
  const rawConfig = useConfigStore((state) => state.config?.raw);
  const ultraSupported = rawConfig?.['google-ultra-supported'] === true;
  const ultraReady = rawConfig?.['google-ultra-configured'] === true;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedProvider = searchParams.get('provider')?.trim().toLowerCase();
  const { showNotification } = useNotificationStore();
  const resolvedTheme = useThemeStore((state) => state.resolvedTheme);
  const { supports } = useChannelProviders();

  const feedback = { t, showNotification };
  const { states, xaiFlow, setXaiFlow, ...providerActions } = useProviderForms(
    connection,
    loginProxySupported,
    feedback
  );
  const vertexForm = useVertexImportForm(feedback);

  useEffect(() => {
    if (!requestedProvider) return undefined;
    const provider = requestedProvider === 'grok' ? 'xai' : requestedProvider;
    if (!PROVIDERS.some((item) => item.id === provider)) return undefined;
    if ((provider === 'google-ultra' && !ultraSupported) || !supports(provider)) return undefined;
    const timer = window.setTimeout(() => {
      const target = document.getElementById(`oauth-provider-${provider}`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [requestedProvider, ultraSupported, supports]);

  const copyLink = async (url?: string) => {
    if (!url) return;
    const copied = await copyToClipboard(url);
    showNotification(
      t(copied ? 'notification.link_copied' : 'notification.copy_failed'),
      copied ? 'success' : 'error'
    );
  };

  const copyUserCode = async (userCode?: string) => {
    if (!userCode) return;
    const copied = await copyToClipboard(userCode);
    showNotification(
      t(copied ? 'auth_login.xai_user_code_copied' : 'notification.copy_failed'),
      copied ? 'success' : 'error'
    );
  };

  const actions = {
    ...providerActions,
    copyLink,
    copyUserCode,
    viewFiles: () => navigate('/auth-files'),
  };
  const options = {
    loginProxySupported,
    ultraReady,
    xaiFlow,
    setXaiFlow,
  };
  return (
    <div className={styles.container}>
      <h1 className={styles.pageTitle}>{t('nav.oauth', { defaultValue: 'OAuth' })}</h1>

      <div className={styles.content}>
        {PROVIDERS.map((provider) => {
          if (provider.id === 'google-ultra' && !ultraSupported) return null;
          if (!supports(provider.id)) return null;
          const state = states[provider.id] || {};
          const canSubmitCallback =
            (CALLBACK_SUPPORTED.includes(provider.id) ||
              (provider.id === 'xai' && state.flow === 'pkce')) &&
            Boolean(state.url);

          return (
            <OAuthProviderCard
              key={provider.id}
              provider={provider}
              state={state}
              t={t}
              resolvedTheme={resolvedTheme}
              options={
                provider.id === 'google-ultra'
                  ? { ...options, ultraSettings: rawConfig?.['google-ultra'] }
                  : options
              }
              actions={actions}
              device={deviceFlow(provider.id)}
              canCancel={Boolean(cancellable(provider.id) || state.proxied)}
              canSubmitCallback={canSubmitCallback}
            />
          );
        })}
        <VertexImportRow t={t} {...vertexForm} />
      </div>
    </div>
  );
}
