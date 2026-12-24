import type { ConfigPanelHandle, PanelReloadIntent } from '@/components/config/panelHandle';
import type { ConfigWriteVersion } from '@/services/api/configVersion';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePanelFeedback } from '@/components/config/useConfigPanelDisclosure';
import { useBrowserRegionPreview } from './useBrowserRegionPreview';
import { useTranslation } from 'react-i18next';
import { ConfigDisclosure } from '@/components/config/ConfigDisclosure';
import { Button } from '@/components/ui/Button';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { browserRegionApi } from '@/services/api/browserRegion';
import { ProxyRegionCredentialSelect } from '@/features/proxyIp/ProxyRegionCredentialSelect';
import { ProxyRegionApplicationDetails } from '@/features/proxyIp/ProxyRegionApplication';
import { apiClient } from '@/services/api/client';
import { useNotificationStore } from '@/stores';
import {
  browserRegionDefaults,
  parseBrowserRegionDraft,
  regionToDraft,
  type BrowserRegionConfig,
  type BrowserRegionDraft,
} from '@/domain/chatgptWeb/browserRegion';
import styles from './ChatGptWebBrowserRegionPanel.module.scss';

export type ChatGptWebBrowserRegionPanelHandle = ConfigPanelHandle;
type Props = {
  active?: boolean;
  disabled?: boolean;
  externalSaving?: boolean;
  connectionGenerationKey?: string;
  focusTarget?: string;
  onDirtyChange?: (dirty: boolean) => void;
  onErrorCountChange?: (count: number) => void;
};
const panelID = 'config-chatgpt-web-browser-region';
const textFields = ['timezone', 'timezone-offset-minutes', 'language'] as const;

export const ChatGptWebBrowserRegionPanel = forwardRef<ChatGptWebBrowserRegionPanelHandle, Props>(
  function ChatGptWebBrowserRegionPanel(props, ref) {
    const {
      label,
      draft,
      readOnly,
      setDraft,
      expanded,
      setExpanded,
      dirty,
      valid,
      unsupported,
      loading,
      t,
      connection,
      authIndex,
      setAuthIndex,
      refreshing,
      active,
      baseline,
      refresh,
      preview,
      pollStopped,
      error,
      saving,
      reload,
      save,
      disabled,
      externalSaving,
    } = useBrowserRegionSettings(props, ref);
    const fieldLabel = (key: (typeof textFields)[number]) =>
      key === 'language'
        ? label(draft['auto-language'] ? 'fallback_language' : 'fixed_language')
        : key === 'timezone'
          ? label(draft['auto-timezone'] ? 'fallback_timezone' : 'fixed_timezone')
          : label(key);
    const field = (key: (typeof textFields)[number]) => (
      <label key={key}>
        <span>{fieldLabel(key)}</span>
        <input
          aria-label={fieldLabel(key)}
          value={draft[key]}
          disabled={readOnly}
          inputMode={
            key.endsWith('seconds') || key.endsWith('size') || key.endsWith('minutes')
              ? 'numeric'
              : undefined
          }
          onChange={(event) => setDraft((old) => ({ ...old, [key]: event.target.value }))}
        />
      </label>
    );
    return (
      <ConfigDisclosure
        id={panelID}
        title={label('title')}
        description={label('description')}
        expanded={expanded}
        onExpandedChange={setExpanded}
        dirty={dirty}
        errorCount={dirty && !valid ? 1 : 0}
      >
        <div className={styles.content}>
          {unsupported ? (
            <p role="status">{label('unsupported')}</p>
          ) : (
            <>
              {loading && <p role="status">{label('loading')}</p>}
              {(['auto-timezone', 'auto-language'] as const).map((key) => (
                <div className={styles.toggle} key={key}>
                  <span>{label(key)}</span>
                  <ToggleSwitch
                    checked={draft[key]}
                    disabled={readOnly}
                    ariaLabel={label(key)}
                    onChange={(value) => setDraft((old) => ({ ...old, [key]: value }))}
                  />
                </div>
              ))}
              <div className={styles.grid}>{textFields.map(field)}</div>
              <p className={styles.hint}>{label('fallback_hint')}</p>
              <p className={styles.hint}>
                <a href="#/proxy-pools">{t('proxy_ip.shared_link')}</a>
              </p>
              {dirty && !valid && (
                <p role="alert" className={styles.error}>
                  {label('validation')}
                </p>
              )}
              <div className={styles.preview}>
                <h3>{label('preview')}</h3>
                <p className={styles.hint}>{label('saved_only')}</p>
                <ProxyRegionCredentialSelect
                  connection={connection.api}
                  provider="chatgpt-web"
                  value={authIndex}
                  onChange={setAuthIndex}
                  disabled={readOnly || refreshing}
                  active={active && !disabled && expanded && !!baseline && !unsupported}
                />
                <div className={styles.actions}>
                  <Button
                    size="sm"
                    disabled={readOnly || !authIndex || refreshing}
                    onClick={() => void refresh()}
                  >
                    {label('refresh')}
                  </Button>
                </div>
                {preview?.application && (
                  <ProxyRegionApplicationDetails value={preview.application} />
                )}
                {preview && (
                  <dl className={styles.results}>
                    {(
                      [
                        'country',
                        'region',
                        'timezone',
                        'timezone_offset_minutes',
                        'language',
                        'timezone_source',
                        'language_source',
                        'observation_source',
                        'cache_state',
                        'cache_age_seconds',
                        'refresh_state',
                        'reason',
                        'retry_after_seconds',
                      ] as const
                    ).map((key) => (
                      <div key={key}>
                        <dt>{label(`preview_${key}`)}</dt>
                        <dd>
                          {typeof preview[key] === 'number'
                            ? preview[key]
                            : preview[key]
                              ? t(`chatgpt_web.browser_region.values.${preview[key]}`, {
                                  defaultValue: String(preview[key]),
                                })
                              : '—'}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
                {pollStopped && (
                  <p role="status" className={styles.hint}>
                    {label('poll_limit')}
                  </p>
                )}
                <p className={styles.hint}>{label('dynamic_warning')}</p>
              </div>
            </>
          )}
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <div className={styles.actions}>
            <Button
              variant="secondary"
              disabled={disabled || externalSaving || loading || saving || dirty}
              onClick={() => void reload()}
            >
              {label('reload')}
            </Button>
            <Button disabled={readOnly || !dirty || !valid} onClick={() => void save()}>
              {label('save')}
            </Button>
          </div>
        </div>
      </ConfigDisclosure>
    );
  }
);

function useBrowserRegionSettings(
  {
    active = true,
    disabled = false,
    externalSaving = false,
    connectionGenerationKey = '',
    focusTarget,
    onDirtyChange,
    onErrorCountChange,
  }: Props,
  ref: React.ForwardedRef<ChatGptWebBrowserRegionPanelHandle>
) {
  const { t } = useTranslation();
  const notify = useNotificationStore((state) => state.showNotification);
  const connection = useMemo(
    () => ({ key: connectionGenerationKey, api: apiClient.captureConnection() }),
    [connectionGenerationKey]
  );
  const current = useRef<typeof connection | null>(null);
  const requests = useRef(new Set<AbortController>());
  const loadedConnection = useRef<typeof connection | null>(null);
  const loadVersion = useRef(0);
  const [expanded, setExpanded] = useState(false);
  const [baseline, setBaseline] = useState<BrowserRegionConfig | null>(null);
  const [draft, setDraft] = useState<BrowserRegionDraft>(() =>
    regionToDraft(browserRegionDefaults)
  );
  const draftRef = useRef(draft);
  useLayoutEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  const [unsupported, setUnsupported] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const saveInFlight = useRef<AbortController | null>(null);
  const parsed = useMemo(() => parseBrowserRegionDraft(draft), [draft]);
  const dirty =
    baseline !== null && JSON.stringify(draft) !== JSON.stringify(regionToDraft(baseline));
  const valid = parsed !== null;
  const readOnly =
    disabled ||
    externalSaving ||
    saving ||
    loading ||
    unsupported ||
    loadedConnection.current !== connection;
  const label = (key: string) => t(`chatgpt_web.browser_region.${key}`);
  const isCurrent = useCallback(() => current.current === connection, [connection]);
  const newRequest = useCallback(() => {
    const abort = new AbortController();
    requests.current.add(abort);
    return abort;
  }, []);
  const reportError = useCallback(
    (err: unknown, capabilityCheck = false) => {
      const status = (err as { status?: number })?.status;
      if (capabilityCheck && (status === 404 || status === 405 || status === 501)) {
        setUnsupported(true);
        return;
      }
      const reason = (err as { details?: { reason?: unknown } })?.details?.reason;
      const known = ['queue_full', 'refresh_cooldown', 'route_unresolved', 'closed', 'unavailable'];
      setError(
        typeof reason === 'string' && known.includes(reason)
          ? t(`chatgpt_web.browser_region.values.${reason}`)
          : t('chatgpt_web.browser_region.request_failed')
      );
    },
    [t]
  );
  const reload = useCallback(
    async (intent: PanelReloadIntent = 'preserve') => {
      if (!isCurrent() || saveInFlight.current || disabled) return;
      const replacing = loadedConnection.current === connection ? draftRef.current : null;
      if (replacing && dirty && intent === 'preserve') return;
      const version = ++loadVersion.current;
      const abort = newRequest();
      setLoading(true);
      setError('');
      try {
        const config = await browserRegionApi.get(connection.api, abort.signal);
        if (!isCurrent() || abort.signal.aborted || version !== loadVersion.current) return;
        if (replacing && draftRef.current !== replacing) return;
        if (
          !config ||
          !Object.entries(browserRegionDefaults).every(([key, defaultValue]) => {
            const value = config[key as keyof BrowserRegionConfig];
            if (key === 'timezone-offset-minutes')
              return value === null || (typeof value === 'number' && Number.isFinite(value));
            return typeof value === typeof defaultValue;
          })
        ) {
          setUnsupported(true);
          return;
        }
        setBaseline(config);
        setDraft(regionToDraft(config));
        setUnsupported(false);
        loadedConnection.current = connection;
      } catch (err) {
        if (isCurrent() && !abort.signal.aborted && version === loadVersion.current)
          reportError(err, true);
      } finally {
        requests.current.delete(abort);
        if (isCurrent() && version === loadVersion.current) setLoading(false);
      }
    },
    [connection, dirty, disabled, isCurrent, newRequest, reportError]
  );
  useLayoutEffect(() => {
    current.current = connection;
    const pending = requests.current;
    return () => {
      current.current = null;
      pending.forEach((r) => r.abort());
      pending.clear();
    };
  }, [connection]);
  useEffect(() => {
    setBaseline(null);
    setDraft(regionToDraft(browserRegionDefaults));
    setUnsupported(false);
    setError('');
    saveInFlight.current = null;
    setSaving(false);
    setLoading(false);
    loadedConnection.current = null;
  }, [connection]);
  useEffect(() => {
    if (active && loadedConnection.current !== connection) void reload();
    if (!active)
      requests.current.forEach((request) => {
        // A combined save can be running even after the user leaves this section.
        if (request !== saveInFlight.current) request.abort();
      });
  }, [active, connection, reload]);
  usePanelFeedback(dirty, dirty && !valid ? 1 : 0, onDirtyChange, onErrorCountChange);
  useEffect(() => {
    if (focusTarget?.startsWith(panelID)) setExpanded(true);
  }, [focusTarget]);

  const save = useCallback(
    async (...version: [ConfigWriteVersion?]) => {
      if (
        disabled ||
        loading ||
        !isCurrent() ||
        saveInFlight.current ||
        saving ||
        unsupported ||
        !baseline ||
        !parsed ||
        loadedConnection.current !== connection
      )
        return false;
      const patch = Object.fromEntries(
        Object.entries(parsed).filter(
          ([key, value]) => value !== baseline[key as keyof BrowserRegionConfig]
        )
      );
      if (!Object.keys(patch).length) {
        setDraft(regionToDraft(parsed));
        return true;
      }
      const savingDraft = draftRef.current;
      const abort = newRequest();
      saveInFlight.current = abort;
      setSaving(true);
      setError('');
      try {
        await browserRegionApi.save(connection.api, patch, abort.signal, ...version);
        if (!isCurrent() || abort.signal.aborted) return false;
        setBaseline(parsed);
        if (draftRef.current === savingDraft) setDraft(regionToDraft(parsed));
        notify(t('config_management.save_success'), 'success');
        return true;
      } catch (err) {
        if (isCurrent() && !abort.signal.aborted) reportError(err);
        return false;
      } finally {
        requests.current.delete(abort);
        if (saveInFlight.current === abort) {
          saveInFlight.current = null;
          if (isCurrent()) setSaving(false);
        }
      }
    },
    [
      baseline,
      connection,
      disabled,
      isCurrent,
      loading,
      newRequest,
      notify,
      parsed,
      reportError,
      saving,
      t,
      unsupported,
    ]
  );
  useImperativeHandle(
    ref,
    () => ({
      save,
      reload,
      reset: () => {
        if (baseline) setDraft(regionToDraft(baseline));
      },
      validate: () => valid,
    }),
    [baseline, reload, save, valid]
  );

  const region = useBrowserRegionPreview({
    connection: connection.api,
    enabled:
      active &&
      !disabled &&
      expanded &&
      !unsupported &&
      !!baseline &&
      loadedConnection.current === connection,
    baseline,
    readOnly,
    reportError,
    clearError: () => setError(''),
  });
  return {
    label,
    draft,
    readOnly,
    setDraft,
    expanded,
    setExpanded,
    dirty,
    valid,
    unsupported,
    loading,
    t,
    connection,
    ...region,
    active,
    baseline,
    error,
    saving,
    reload,
    disabled,
    externalSaving,
    save,
  };
}
