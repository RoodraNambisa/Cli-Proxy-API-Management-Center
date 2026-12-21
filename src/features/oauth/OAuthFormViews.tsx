import type { ChangeEvent, RefObject } from 'react';
import type { TFunction } from 'i18next';
import iconVertex from '@/assets/icons/vertex.svg';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { GoogleUltraClientEditor } from '@/features/googleUltra/GoogleUltraClientEditor';
import type { OAuthProvider } from '@/services/api/oauth';
import styles from '@/styles/views/OAuthPage.module.scss';
import { OAuthRow } from './OAuthRow';
import { formatCountdown, getAuthKey, getIcon, type ProviderLabel } from './oauthProviderLabels';

export interface ProviderState {
  loginProxy?: string;
  saveProxy?: boolean;
  proxied?: boolean;
  url?: string;
  state?: string;
  status?: 'idle' | 'waiting' | 'success' | 'error';
  error?: string;
  polling?: boolean;
  callbackUrl?: string;
  callbackSubmitting?: boolean;
  callbackStatus?: 'success' | 'error';
  callbackError?: string;
  flow?: string;
  userCode?: string;
  remainingSeconds?: number;
  cancelling?: boolean;
}

export interface VertexImportResult {
  projectId?: string;
  email?: string;
  location?: string;
  authFile?: string;
}

export interface VertexImportFields {
  fileName: string;
  location: string;
  loading: boolean;
  error?: string;
  result?: VertexImportResult;
}

type ProviderOptions = {
  loginProxySupported: boolean;
  ultraReady: boolean;
  ultraSettings?: unknown;
  xaiFlow: 'device' | 'pkce';
  setXaiFlow: (flow: 'device' | 'pkce') => void;
};

type ProviderActions = {
  updateProviderState: (id: OAuthProvider, patch: Partial<ProviderState>) => void;
  startAuth: (id: OAuthProvider) => Promise<void>;
  cancelAuth: (id: OAuthProvider) => Promise<void>;
  submitCallback: (id: OAuthProvider) => Promise<void>;
  copyLink: (url?: string) => Promise<void>;
  copyUserCode: (code?: string) => Promise<void>;
  viewFiles: () => void;
};

type ProviderProps = {
  provider: ProviderLabel;
  state: ProviderState;
  t: TFunction;
  resolvedTheme: 'light' | 'dark';
  options: ProviderOptions;
  actions: ProviderActions;
  device: boolean;
  canCancel: boolean;
  canSubmitCallback: boolean;
};

function ProviderOptionsFields({
  t,
  provider,
  state,
  options,
  updateProviderState,
}: Pick<ProviderProps, 't' | 'provider' | 'state' | 'options'> &
  Pick<ProviderActions, 'updateProviderState'>) {
  const { ultraReady, ultraSettings, loginProxySupported, xaiFlow, setXaiFlow } = options;
  return (
    <>
      <p className={styles.cardHint}>{t(provider.hintKey)}</p>
      {provider.id === 'google-ultra' && (
        <GoogleUltraClientEditor
          configured={ultraReady}
          disabled={state.polling}
          settings={ultraSettings}
        />
      )}
      {provider.id === 'xai' && (
        <div className={styles.flow}>
          <span>{t('config_management.grok.login_flow')}</span>
          <Select
            ariaLabel={t('config_management.grok.login_flow')}
            value={xaiFlow}
            disabled={state.polling}
            onChange={(value) => setXaiFlow(value as 'device' | 'pkce')}
            options={[
              { value: 'device', label: t('config_management.grok.device') },
              { value: 'pkce', label: t('config_management.grok.pkce') },
            ]}
          />
        </div>
      )}
      {loginProxySupported && (
        <div className={styles.proxyFields}>
          <Input
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            label={t('oauth_proxy.url')}
            hint={t('oauth_proxy.hint')}
            placeholder="http://host:port"
            value={state.loginProxy ?? ''}
            disabled={state.polling}
            onChange={(e) =>
              updateProviderState(provider.id, {
                loginProxy: e.target.value,
                saveProxy: e.target.value.trim() ? state.saveProxy : false,
              })
            }
          />
          <ToggleSwitch
            label={t('oauth_proxy.save')}
            checked={Boolean(state.saveProxy)}
            disabled={state.polling || !state.loginProxy?.trim()}
            onChange={(saveProxy) => updateProviderState(provider.id, { saveProxy })}
          />
        </div>
      )}
    </>
  );
}

type ProgressProps = Pick<
  ProviderProps,
  'provider' | 'state' | 't' | 'actions' | 'device' | 'canCancel' | 'canSubmitCallback'
> & { statusLabel: string };

function ProviderProgress({
  provider,
  state,
  t,
  actions,
  device,
  canCancel,
  canSubmitCallback,
  statusLabel,
}: ProgressProps) {
  const { copyLink, copyUserCode, cancelAuth, submitCallback, updateProviderState, viewFiles } =
    actions;
  return (
    <>
      {state.status === 'error' && state.error && state.error !== statusLabel && (
        <p className={styles.error} role="alert">
          {state.error}
        </p>
      )}
      {provider.id === 'xai' && state.flow === 'pkce' && state.status === 'waiting' && (
        <p className={styles.cardHint}>
          {t('config_management.grok.pkce_hint')}{' '}
          {typeof state.remainingSeconds === 'number' && formatCountdown(state.remainingSeconds)}
        </p>
      )}
      {state.url && (
        <div className={styles.authUrlBox}>
          <div className={styles.authUrlLabel}>{t(provider.urlLabelKey)}</div>
          <div className={styles.authUrlValue} tabIndex={0}>
            {state.url}
          </div>
          <div className={styles.authUrlActions}>
            <Button variant="secondary" size="sm" onClick={() => copyLink(state.url!)}>
              {t(getAuthKey(provider.id, 'copy_link'))}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => window.open(state.url, '_blank', 'noopener,noreferrer')}
            >
              {t(getAuthKey(provider.id, 'open_link'))}
            </Button>
            {canCancel && state.status === 'waiting' && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void cancelAuth(provider.id)}
                loading={state.cancelling}
              >
                {t(
                  provider.id === 'xai' || provider.id === 'google-ultra'
                    ? getAuthKey(provider.id, 'oauth_cancel')
                    : 'common.cancel'
                )}
              </Button>
            )}
          </div>
        </div>
      )}
      {device && state.userCode && state.status === 'waiting' && (
        <div className={styles.deviceCodeBox}>
          <div className={styles.deviceCodeContent}>
            <span className={styles.deviceCodeLabel}>{t('auth_login.xai_user_code_label')}</span>
            <code className={styles.deviceCodeValue}>{state.userCode}</code>
          </div>
          <div className={styles.deviceCodeActions}>
            <Button variant="secondary" size="sm" onClick={() => void copyUserCode(state.userCode)}>
              {t('auth_login.xai_copy_user_code')}
            </Button>
            {typeof state.remainingSeconds === 'number' && (
              <span className={styles.deviceCodeCountdown}>
                {t('auth_login.xai_expires_in', {
                  time: formatCountdown(state.remainingSeconds),
                })}
              </span>
            )}
          </div>
        </div>
      )}
      {canSubmitCallback && (
        <div className={styles.callbackSection}>
          <Input
            label={t('auth_login.oauth_callback_label')}
            hint={t(
              provider.id === 'devin'
                ? 'auth_login.devin_callback_hint'
                : 'auth_login.oauth_callback_hint'
            )}
            disabled={state.callbackSubmitting || state.cancelling}
            value={state.callbackUrl || ''}
            onChange={(e) =>
              updateProviderState(provider.id, {
                callbackUrl: e.target.value,
                callbackStatus: undefined,
                callbackError: undefined,
              })
            }
            placeholder={
              provider.id === 'devin'
                ? 'http://127.0.0.1:8317/callback?code=…&state=…'
                : t('auth_login.oauth_callback_placeholder')
            }
          />
          <div className={styles.callbackActions}>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => submitCallback(provider.id)}
              loading={state.callbackSubmitting}
            >
              {t('auth_login.oauth_callback_button')}
            </Button>
          </div>
          {state.callbackStatus === 'success' && state.status === 'waiting' && (
            <div role="status" className={styles.success}>
              {t('auth_login.oauth_callback_status_success')}
            </div>
          )}
          {state.callbackStatus === 'error' && (
            <div role="alert" className={styles.error}>
              {t('auth_login.oauth_callback_status_error')} {state.callbackError || ''}
            </div>
          )}
        </div>
      )}
      {state.status === 'success' && (
        <div className={styles.successActions}>
          <Button variant="secondary" size="sm" onClick={viewFiles}>
            {t('oauth_workspace.view_files')}
          </Button>
        </div>
      )}
    </>
  );
}

export function OAuthProviderCard(props: ProviderProps) {
  const {
    provider,
    state,
    t,
    resolvedTheme,
    options,
    actions,
    device,
    canCancel,
    canSubmitCallback,
  } = props;
  const { ultraReady, xaiFlow, loginProxySupported } = options;
  const { startAuth, updateProviderState } = actions;
  const loginButtonLabel =
    state.status === 'success'
      ? t('oauth_workspace.another_account')
      : t(getAuthKey(provider.id, 'oauth_button'));
  const needsClient = provider.id === 'google-ultra' && !ultraReady;
  const usingDevice =
    provider.id === 'kimi' || (provider.id === 'xai' ? xaiFlow === 'device' : device);
  const method =
    provider.id === 'xai' && xaiFlow === 'pkce'
      ? t('config_management.grok.pkce')
      : t(usingDevice ? 'oauth_workspace.device' : 'oauth_workspace.browser');
  const active = state.status && state.status !== 'idle';
  const hasProxy =
    loginProxySupported &&
    (state.loginProxy?.trim() || (state.proxied && state.status === 'waiting'));
  const statusLabel = active ? t(getAuthKey(provider.id, 'oauth_status_' + state.status)) : method;
  return (
    <OAuthRow
      id={`oauth-provider-${provider.id}`}
      title={t(provider.titleKey)}
      icon={getIcon(provider.icon, resolvedTheme)}
      setupLabel={needsClient && !active ? t('oauth_workspace.configure_client') : undefined}
      summary={
        <>
          <span className={styles.status} data-status={state.status} role="status">
            {statusLabel}
          </span>
          {hasProxy && <span className={styles.proxyFlag}>{t('oauth_proxy.title')}</span>}
        </>
      }
      actions={
        <Button
          size="sm"
          variant="secondary"
          aria-label={loginButtonLabel}
          title={loginButtonLabel}
          onClick={() => startAuth(provider.id)}
          loading={state.polling}
          disabled={needsClient}
        >
          {state.status === 'success' ? loginButtonLabel : t('common.login')}
        </Button>
      }
      options={
        <ProviderOptionsFields
          t={t}
          provider={provider}
          state={state}
          options={options}
          updateProviderState={updateProviderState}
        />
      }
    >
      <ProviderProgress
        t={t}
        provider={provider}
        state={state}
        actions={actions}
        device={device}
        canCancel={canCancel}
        canSubmitCallback={canSubmitCallback}
        statusLabel={statusLabel}
      />
    </OAuthRow>
  );
}

type VertexProps = {
  t: TFunction;
  vertexState: VertexImportFields;
  handleLocationChange: (event: ChangeEvent<HTMLInputElement>) => void;
  vertexFileInputRef: RefObject<HTMLInputElement | null>;
  handleVertexFilePick: () => void;
  handleVertexFileChange: (event: ChangeEvent<HTMLInputElement>) => void;
  handleVertexImport: () => Promise<void>;
};

export function VertexImportRow({
  t,
  vertexState,
  handleLocationChange,
  vertexFileInputRef,
  handleVertexFilePick,
  handleVertexFileChange,
  handleVertexImport,
}: VertexProps) {
  return (
    <OAuthRow
      id="oauth-vertex-import"
      title={t('vertex_import.title')}
      icon={iconVertex}
      summary={
        <div className={styles.filePicker}>
          <Button
            variant="secondary"
            size="sm"
            disabled={vertexState.loading}
            onClick={handleVertexFilePick}
          >
            {t('vertex_import.choose_file')}
          </Button>
          <span className={styles.fileName} role="status" title={vertexState.fileName || undefined}>
            {vertexState.fileName || t('vertex_import.file_placeholder')}
          </span>
          <input
            ref={vertexFileInputRef}
            disabled={vertexState.loading}
            type="file"
            accept=".json,application/json"
            aria-label={t('vertex_import.file_label')}
            hidden
            onChange={handleVertexFileChange}
          />
        </div>
      }
      actions={
        <Button
          variant="secondary"
          size="sm"
          aria-label={t('vertex_import.import_button')}
          title={t('vertex_import.import_button')}
          onClick={handleVertexImport}
          loading={vertexState.loading}
        >
          {t('oauth_workspace.import')}
        </Button>
      }
      options={
        <>
          <p className={styles.cardHint}>{t('vertex_import.description')}</p>
          <p className={styles.cardHint}>
            <strong>{t('vertex_import.file_label')}</strong> {t('vertex_import.file_hint')}
          </p>
          <Input
            label={t('vertex_import.location_label')}
            hint={t('vertex_import.location_hint')}
            disabled={vertexState.loading}
            value={vertexState.location}
            onChange={handleLocationChange}
            placeholder={t('vertex_import.location_placeholder')}
          />
        </>
      }
    >
      {vertexState.error && (
        <p className={styles.error} role="alert">
          {vertexState.error}
        </p>
      )}
      {vertexState.result && (
        <div className={styles.connectionBox}>
          <strong role="status">{t('vertex_import.result_title')}</strong>
          <dl className={styles.keyValueList}>
            {(
              [
                ['vertex_import.result_project', vertexState.result.projectId],
                ['vertex_import.result_email', vertexState.result.email],
                ['vertex_import.result_location', vertexState.result.location],
                ['vertex_import.result_file', vertexState.result.authFile],
              ] as const
            ).map(
              ([label, value]) =>
                value && (
                  <div className={styles.keyValueItem} key={label}>
                    <dt>{t(label)}</dt>
                    <dd>{value}</dd>
                  </div>
                )
            )}
          </dl>
        </div>
      )}
    </OAuthRow>
  );
}
