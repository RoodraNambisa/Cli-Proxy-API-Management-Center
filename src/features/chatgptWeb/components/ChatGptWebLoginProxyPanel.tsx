import type { ConfigWriteVersion } from '@/services/api/configVersion';
import { forwardRef, useCallback, useImperativeHandle, useMemo } from 'react';
import { usePanelDraft, type PanelAdapter } from './usePanelDraft';
import { usePanelFeedback, useChatGptWebPanelDisclosure } from './useChatGptWebPanelDisclosure';
import { useTranslation } from 'react-i18next';
import { ConfigDisclosure } from '@/components/config/ConfigDisclosure';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { IconRefreshCw } from '@/components/ui/icons';
import { chatGptWebApi } from '@/services/api';
import { useNotificationStore } from '@/stores';
import type { ChatGptWebLoginProxyConfig } from '@/types';
import { copyToClipboard } from '@/utils/clipboard';
import styles from './ChatGptWebLoginProxyPanel.module.scss';

type LoginProxyDraft = {
  enabled: boolean;
  urlTemplate: string;
  placeholderCharset: string;
  rotateOnRetry: boolean;
  requestAttempts: string;
  flowAttempts: string;
  retryDelayMilliseconds: string;
  acquisitionTimeoutSeconds: string;
};

export type ChatGptWebLoginProxyPanelHandle = {
  save: (version?: ConfigWriteVersion) => Promise<boolean>;
  reload: () => Promise<void>;
  reset: () => void;
  validate: () => boolean;
};

type ChatGptWebLoginProxyPanelProps = {
  active?: boolean;
  disabled?: boolean;
  connectionGenerationKey?: string;
  externalSaving?: boolean;
  focusTarget?: string;
  onDirtyChange?: (dirty: boolean) => void;
  onErrorCountChange?: (count: number) => void;
};

const ALLOWED_SCHEMES = new Set(['http', 'https', 'socks5', 'socks5h']);

const DEFAULT_DRAFT: LoginProxyDraft = {
  enabled: false,
  urlTemplate: '',
  placeholderCharset: '',
  rotateOnRetry: true,
  requestAttempts: '3',
  flowAttempts: '2',
  retryDelayMilliseconds: '800',
  acquisitionTimeoutSeconds: '90',
};

const NUMERIC_FIELDS = [
  {
    field: 'requestAttempts',
    configKey: 'request-attempts',
    labelKey: 'request_attempts',
    min: 1,
    max: 10,
  },
  {
    field: 'flowAttempts',
    configKey: 'flow-attempts',
    labelKey: 'flow_attempts',
    min: 1,
    max: 5,
  },
  {
    field: 'retryDelayMilliseconds',
    configKey: 'retry-delay-milliseconds',
    labelKey: 'retry_delay',
    min: 0,
    max: 10_000,
  },
  {
    field: 'acquisitionTimeoutSeconds',
    configKey: 'acquisition-timeout-seconds',
    labelKey: 'acquisition_timeout',
    min: 30,
    max: 600,
  },
] as const;

const toDraft = (config: ChatGptWebLoginProxyConfig): LoginProxyDraft => ({
  enabled: config.enabled,
  urlTemplate: config['url-template'],
  placeholderCharset: config['placeholder-charset'],
  rotateOnRetry: config['rotate-on-retry'],
  requestAttempts: String(config['request-attempts']),
  flowAttempts: String(config['flow-attempts']),
  retryDelayMilliseconds: String(config['retry-delay-milliseconds']),
  acquisitionTimeoutSeconds: String(config['acquisition-timeout-seconds']),
});

const parseInteger = (value: string, min: number, max: number): number | null => {
  const normalized = value.trim();
  if (normalized === '') return null;
  const parsed = Number(normalized);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
};

const validateTemplate = (value: string, required: boolean): string | null => {
  const template = value.trim();
  if (!template) {
    return required ? 'chatgpt_web.login_proxy.validation_template_required' : null;
  }
  const schemeMatch = template.match(/^([a-z][a-z0-9+.-]*):\/\//i);
  if (!schemeMatch || !ALLOWED_SCHEMES.has(schemeMatch[1].toLowerCase())) {
    return 'chatgpt_web.login_proxy.validation_template_scheme';
  }
  const authorityStart = schemeMatch[0].length;
  const suffixOffset = template.slice(authorityStart).search(/[/?#]/);
  const authorityEnd = suffixOffset < 0 ? template.length : authorityStart + suffixOffset;
  if (authorityEnd !== template.length) {
    return 'chatgpt_web.login_proxy.validation_template_url';
  }
  const authority = template.slice(authorityStart, authorityEnd);
  const userInfoEnd = authority.lastIndexOf('@');
  const placeholderPattern = /\{([^{}]*)\}/g;
  const matchedRanges: Array<[number, number]> = [];
  let placeholderMatch: RegExpExecArray | null;
  while ((placeholderMatch = placeholderPattern.exec(template)) !== null) {
    const length = Number(placeholderMatch[1]);
    if (
      !Number.isSafeInteger(length) ||
      length < 1 ||
      length > 128 ||
      userInfoEnd < 0 ||
      placeholderMatch.index < authorityStart ||
      placeholderMatch.index >= authorityStart + userInfoEnd
    ) {
      return 'chatgpt_web.login_proxy.validation_template_url';
    }
    matchedRanges.push([placeholderMatch.index, placeholderPattern.lastIndex]);
  }
  for (let index = 0; index < template.length; index += 1) {
    if (
      (template[index] === '{' || template[index] === '}') &&
      !matchedRanges.some(([start, end]) => index >= start && index < end)
    ) {
      return 'chatgpt_web.login_proxy.validation_template_url';
    }
  }
  try {
    const expanded = template.replace(/\{\d+\}/g, 'x');
    const parsed = new URL(expanded);
    const expandedAuthority = expanded.slice(authorityStart);
    const hostPort = expandedAuthority.slice(expandedAuthority.lastIndexOf('@') + 1);
    const portMatch = hostPort.match(/:(\d+)$/);
    const port = portMatch ? Number(portMatch[1]) : 0;
    if (!parsed.hostname || !Number.isSafeInteger(port) || port < 1 || port > 65_535) {
      return 'chatgpt_web.login_proxy.validation_template_url';
    }
  } catch {
    return 'chatgpt_web.login_proxy.validation_template_url';
  }
  return null;
};

const validatePlaceholderCharset = (value: string): string | null => {
  const charset = value.trim();
  if (!charset) return null;
  return /^[A-Za-z0-9._~-]+$/.test(charset)
    ? null
    : 'chatgpt_web.login_proxy.validation_placeholder_charset';
};

const readConfig = (
  draft: LoginProxyDraft
): { config: ChatGptWebLoginProxyConfig | null; errors: string[] } => {
  const errors: string[] = [];
  const templateError = validateTemplate(draft.urlTemplate, draft.enabled);
  if (templateError) errors.push(templateError);
  const charsetError = validatePlaceholderCharset(draft.placeholderCharset);
  if (charsetError) errors.push(charsetError);
  const parsedNumbers = new Map<string, number>();
  for (const definition of NUMERIC_FIELDS) {
    const parsed = parseInteger(draft[definition.field], definition.min, definition.max);
    if (parsed === null) {
      errors.push(`chatgpt_web.login_proxy.validation_${definition.labelKey}`);
    } else {
      parsedNumbers.set(definition.configKey, parsed);
    }
  }
  if (errors.length > 0) return { config: null, errors };
  return {
    config: {
      enabled: draft.enabled,
      'url-template': draft.urlTemplate.trim(),
      'placeholder-charset': draft.placeholderCharset.trim(),
      'rotate-on-retry': draft.rotateOnRetry,
      'request-attempts': parsedNumbers.get('request-attempts') ?? 3,
      'flow-attempts': parsedNumbers.get('flow-attempts') ?? 2,
      'retry-delay-milliseconds': parsedNumbers.get('retry-delay-milliseconds') ?? 800,
      'acquisition-timeout-seconds': parsedNumbers.get('acquisition-timeout-seconds') ?? 90,
    },
    errors,
  };
};

const getErrorStatus = (error: unknown): number | undefined => {
  if (error === null || typeof error !== 'object') return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' ? status : undefined;
};

export const ChatGptWebLoginProxyPanel = forwardRef<
  ChatGptWebLoginProxyPanelHandle,
  ChatGptWebLoginProxyPanelProps
>(function ChatGptWebLoginProxyPanel(props, ref) {
  const {
    t,
    unsupported,
    draft,
    dirty,
    expanded,
    errorCount,
    handleExpandedChange,
    externalSaving,
    loading,
    saving,
    snapshot,
    handleReset,
    loadSnapshot,
    disabled,
    setDraft,
    controlsDisabled,
    handleCopy,
    parsedDraft,
    connectionConflict,
    serverConfigConflict,
    loadError,
  } = useLoginProxySettings(props, ref);
  return (
    <ConfigDisclosure
      id="config-chatgpt-web-login-proxy"
      title={t('chatgpt_web.login_proxy.title')}
      description={t('chatgpt_web.login_proxy.description')}
      summary={
        unsupported
          ? t('chatgpt_web.login_proxy.summary_unsupported')
          : draft.enabled
            ? t('chatgpt_web.login_proxy.summary_enabled')
            : t('chatgpt_web.login_proxy.summary_disabled')
      }
      expanded={dirty || expanded || errorCount > 0 || unsupported}
      onExpandedChange={handleExpandedChange}
      dirty={dirty}
      errorCount={errorCount}
      actions={
        dirty ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={externalSaving || loading || saving || !snapshot}
            onClick={handleReset}
          >
            {t('chatgpt_web.login_proxy.reset')}
          </Button>
        ) : undefined
      }
    >
      <div className={styles.content}>
        {unsupported ? (
          <div className={styles.unsupported} role="status">
            <span>{t('chatgpt_web.login_proxy.unsupported')}</span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void loadSnapshot()}
              loading={loading}
              disabled={disabled || externalSaving}
            >
              <IconRefreshCw size={14} />
              {t('common.refresh')}
            </Button>
          </div>
        ) : (
          <>
            <div className={styles.toggleRow}>
              <div>
                <strong>{t('chatgpt_web.login_proxy.enabled')}</strong>
                <span>{t('chatgpt_web.login_proxy.enabled_description')}</span>
              </div>
              <ToggleSwitch
                checked={draft.enabled}
                onChange={(enabled) => setDraft((current) => ({ ...current, enabled }))}
                disabled={controlsDisabled}
                ariaLabel={t('chatgpt_web.login_proxy.enabled')}
              />
            </div>

            <label className={styles.templateField} htmlFor="chatgpt-web-login-proxy-template">
              <span>{t('chatgpt_web.login_proxy.url_template')}</span>
              <div className={styles.templateInputRow}>
                <input
                  id="chatgpt-web-login-proxy-template"
                  type="text"
                  value={draft.urlTemplate}
                  placeholder={t('chatgpt_web.login_proxy.url_template_placeholder')}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, urlTemplate: event.target.value }))
                  }
                  disabled={controlsDisabled}
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleCopy()}
                  disabled={controlsDisabled || !draft.urlTemplate}
                >
                  {t('chatgpt_web.login_proxy.copy')}
                </Button>
              </div>
              <small>{t('chatgpt_web.login_proxy.url_template_hint')}</small>
            </label>

            <div className={styles.toggleRow}>
              <div>
                <strong>{t('chatgpt_web.login_proxy.rotate_on_retry')}</strong>
                <span>{t('chatgpt_web.login_proxy.rotate_on_retry_description')}</span>
              </div>
              <ToggleSwitch
                checked={draft.rotateOnRetry}
                onChange={(rotateOnRetry) => setDraft((current) => ({ ...current, rotateOnRetry }))}
                disabled={controlsDisabled}
                ariaLabel={t('chatgpt_web.login_proxy.rotate_on_retry')}
              />
            </div>

            <div className={styles.settingsGrid}>
              <label htmlFor="chatgpt-web-login-proxy-charset">
                <span>{t('chatgpt_web.login_proxy.placeholder_charset')}</span>
                <input
                  id="chatgpt-web-login-proxy-charset"
                  type="text"
                  value={draft.placeholderCharset}
                  placeholder={t('chatgpt_web.login_proxy.placeholder_charset_placeholder')}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      placeholderCharset: event.target.value,
                    }))
                  }
                  disabled={controlsDisabled}
                  autoComplete="off"
                  spellCheck={false}
                />
                <small>{t('chatgpt_web.login_proxy.placeholder_charset_hint')}</small>
              </label>
              {NUMERIC_FIELDS.map((definition) => (
                <label
                  key={definition.field}
                  htmlFor={`chatgpt-web-login-proxy-${definition.field}`}
                >
                  <span>{t(`chatgpt_web.login_proxy.${definition.labelKey}`)}</span>
                  <input
                    id={`chatgpt-web-login-proxy-${definition.field}`}
                    type="number"
                    min={definition.min}
                    max={definition.max}
                    step={1}
                    value={draft[definition.field]}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        [definition.field]: event.target.value,
                      }))
                    }
                    disabled={controlsDisabled}
                  />
                  <small>
                    {t(`chatgpt_web.login_proxy.${definition.labelKey}_hint`, {
                      min: definition.min,
                      max: definition.max,
                    })}
                  </small>
                </label>
              ))}
            </div>

            <p className={styles.securityNotice}>{t('chatgpt_web.login_proxy.security_notice')}</p>
          </>
        )}

        {parsedDraft.errors.map((errorKey) => (
          <p key={errorKey} className={styles.validationError} role="alert">
            {t(errorKey)}
          </p>
        ))}
        {connectionConflict ? (
          <p className={styles.validationError} role="alert">
            {t('chatgpt_web.login_proxy.connection_changed_draft_retained')}
          </p>
        ) : null}
        {serverConfigConflict ? (
          <p className={styles.validationError} role="alert">
            {t('chatgpt_web.login_proxy.server_configuration_changed_draft_retained')}
          </p>
        ) : null}
        {loadError ? (
          <p className={styles.validationError} role="alert">
            {t('chatgpt_web.login_proxy.load_failed')}: {loadError}
          </p>
        ) : null}
        {!snapshot && loading && !unsupported ? (
          <div className={styles.loading}>
            <LoadingSpinner size={18} />
            <span>{t('chatgpt_web.login_proxy.loading')}</span>
          </div>
        ) : null}
      </div>
    </ConfigDisclosure>
  );
});

const loginProxyPanel: PanelAdapter<
  ChatGptWebLoginProxyConfig,
  LoginProxyDraft,
  ChatGptWebLoginProxyConfig
> = {
  section: 'login_proxy',
  initial: DEFAULT_DRAFT,
  project: toDraft,
  read: (connection, signal) => chatGptWebApi.getLoginProxy(connection, signal),
  write: (_, config, ...version) => chatGptWebApi.patchLoginProxy(config, ...version),
  afterWrite: (_, config) => config,
  unsupported: (error) => getErrorStatus(error) === 404,
};

function useLoginProxySettings(
  {
    active = true,
    disabled = false,
    connectionGenerationKey = '',
    externalSaving = false,
    focusTarget,
    onDirtyChange,
    onErrorCountChange,
  }: ChatGptWebLoginProxyPanelProps,
  ref: React.ForwardedRef<ChatGptWebLoginProxyPanelHandle>
) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);

  const {
    expanded,
    setExpanded,
    onExpandedChange: handleExpandedChange,
  } = useChatGptWebPanelDisclosure('login-proxy', focusTarget);
  const {
    unsupported,
    draft,
    dirty,
    loading,
    saving,
    snapshot,
    reset: handleReset,
    refresh: loadSnapshot,
    setDraft,
    connectionConflict,
    serverConfigConflict,
    loadError,
    save,
    reload,
  } = usePanelDraft(loginProxyPanel, { active, disabled, connectionGenerationKey });
  const parsedDraft = useMemo(() => readConfig(draft), [draft]);
  const errorCount =
    parsedDraft.errors.length +
    (loadError ? 1 : 0) +
    (connectionConflict ? 1 : 0) +
    (serverConfigConflict ? 1 : 0);
  const controlsDisabled =
    disabled || externalSaving || loading || saving || unsupported || !snapshot;

  usePanelFeedback(dirty, errorCount, onDirtyChange, onErrorCountChange);
  const runValidation = useCallback(() => {
    const valid =
      parsedDraft.config !== null && !connectionConflict && !serverConfigConflict && !unsupported;
    if (!valid) setExpanded(true);
    return valid;
  }, [connectionConflict, parsedDraft.config, serverConfigConflict, unsupported, setExpanded]);

  useImperativeHandle(
    ref,
    () => ({
      save: (...version: [ConfigWriteVersion?]) => save(parsedDraft.config, ...version),
      reload,
      reset: handleReset,
      validate: runValidation,
    }),
    [handleReset, parsedDraft.config, reload, runValidation, save]
  );

  const handleCopy = useCallback(async () => {
    const copied = await copyToClipboard(draft.urlTemplate);
    showNotification(
      t(copied ? 'chatgpt_web.login_proxy.copy_success' : 'notification.copy_failed'),
      copied ? 'success' : 'error'
    );
  }, [draft.urlTemplate, showNotification, t]);

  return {
    t,
    unsupported,
    draft,
    dirty,
    expanded,
    errorCount,
    handleExpandedChange,
    externalSaving,
    loading,
    saving,
    snapshot,
    handleReset,
    loadSnapshot,
    disabled,
    setDraft,
    controlsDisabled,
    handleCopy,
    parsedDraft,
    connectionConflict,
    serverConfigConflict,
    loadError,
  };
}
