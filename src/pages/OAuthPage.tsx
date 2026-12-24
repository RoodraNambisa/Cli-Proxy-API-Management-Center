import { managementConnectionKey } from '@/utils/managementConnectionKey';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useChannelProviders } from '@/hooks/useChannelProviders';
import { OAuthProviderCard, VertexImportRow } from '@/features/oauth/OAuthFormViews';
import { PROVIDERS } from '@/features/oauth/oauthProviderLabels';
import { useProviderForms } from '@/features/oauth/useProviderForms';
import { useVertexImportForm } from '@/features/oauth/useVertexImportForm';
import { usesBrowserCallback } from '@/types/oauth';
import { deviceFlow } from '@/features/oauth/oauthFlow';
import { useOperationSlot } from '@/hooks/useOperationSlot';
import { apiClient } from '@/services/api/client';
import { useAuthStore, useConfigStore, useNotificationStore, useThemeStore } from '@/stores';
import { copyToClipboard } from '@/utils/clipboard';
import styles from '@/styles/views/OAuthPage.module.scss';
export function OAuthPage() {
  const key = useAuthStore(managementConnectionKey);
  return <OAuthLoginPage key={key} />;
}

function OAuthLoginPage() {
  const [session] = useState(() => ({
    connection: apiClient.captureConnection(),
    signal: apiClient.sessionSignal,
  }));
  const clipboard = useOperationSlot(session.signal);
  const { t } = useTranslation();
  const rawConfig = useConfigStore((state) => state.config?.raw);
  const loginProxySupported = rawConfig?.['oauth-login-proxy-supported'] === true;
  const requireKnown = rawConfig?.['oauth-result-tracking-supported'] === true;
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
    { ...session, requireKnown },
    loginProxySupported,
    feedback
  );
  const vertexForm = useVertexImportForm(feedback, session.signal);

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

  const copy = async (value: string | undefined, successKey: string) => {
    if (!value) return;
    const request = clipboard.begin();
    if (!request) return;
    const copied = await copyToClipboard(value).catch(() => false);
    if (!request.finish()) return;
    showNotification(
      t(copied ? successKey : 'notification.copy_failed'),
      copied ? 'success' : 'error'
    );
  };

  const actions = {
    ...providerActions,
    copyLink: (url?: string) => copy(url, 'notification.link_copied'),
    copyUserCode: (code?: string) => copy(code, 'auth_login.xai_user_code_copied'),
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
            (usesBrowserCallback(provider.id) ||
              (provider.id === 'xai' && state.flow === 'pkce')) &&
            state.status === 'waiting' &&
            Boolean(state.url && state.state);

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
              canSubmitCallback={canSubmitCallback}
            />
          );
        })}
        <VertexImportRow t={t} {...vertexForm} />
      </div>
    </div>
  );
}
