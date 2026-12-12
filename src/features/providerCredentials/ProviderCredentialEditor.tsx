import {
  CredentialEditorForm,
  CredentialEditorHint,
  CredentialEditorSection,
} from '@/features/credentialEditor/CredentialEditorSection';
import layout from '@/features/credentialEditor/CredentialEditorSection.module.scss';
import { ProviderCredentialEditorCatalog } from './ProviderCredentialEditorCatalog';
import { useTierSupport } from '@/hooks/useTierSupport';
import { useTierModelRows } from '@/hooks/useTierModelRows';
import { TierEditor, TierModelSelect } from '@/components/providers/ServiceTierPolicy';
import { readTierFields, type TierFields } from '@/utils/serviceTierPolicy';
import { isValidModelThinking, serializeModelThinking } from '@/utils/modelThinking';
import { useChannelProviders } from '@/hooks/useChannelProviders';
import { useCodexImageSupport } from '@/hooks/useCodexImageSupport';
import { CodexImageGenerationSelect } from '@/components/providers/CodexImageGeneration';
import { CODEX_IMAGE_FIELD } from '@/utils/codexImageGeneration';
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { ModelInputList } from '@/components/ui/ModelInputList';
import type { ModelEntry } from '@/components/ui/modelInputListUtils';
import { normalizeModelAliases } from '@/services/api/transformers';
import { apiClient } from '@/services/api/client';
import { authFilesApi, type ModelProbeResult } from '@/services/api/authFiles';
import type { ApiError } from '@/types';
import type { ModelInfo } from '@/utils/models';
import {
  providerCredentialsApi,
  type CredentialDetail,
  type CredentialValues,
  type ProviderKind,
} from './api';
import { useConfigStore } from '@/stores/useConfigStore';
import { PoolEditor } from '@/features/network/PoolEditor';
import { useNetworkSupport } from '@/features/network/useNetworkSupport';
import { validPool } from '@/features/network/settings';
import styles from './ProviderCredentialEditor.module.scss';

const baseKinds: ProviderKind[] = [
  'codex',
  'claude',
  'gemini',
  'interactions',
  'xai',
  'vertex',
  'openai',
];

type EditorProps = {
  id?: string;
  workModesSupported?: boolean;
  onClose: () => void;
  onSaved: () => void;
};

const initialValues: CredentialValues = { 'models-mode': 'selected', models: [] };

// The model editor fills in missing aliases with an empty string.
const draftField = (key: string, value: unknown) =>
  key === 'alias' && value === '' ? undefined : value;

// Compare on exit only. Optional fields can be absent until first edited.
function hasChannelChanges(
  detail: CredentialDetail | undefined,
  kind: ProviderKind,
  values: CredentialValues
) {
  if (kind !== (detail?.kind ?? 'codex')) return true;
  const original = detail?.values ?? initialValues;
  return Object.entries(values).some(([field, value]) => {
    const previous = field === 'api-key' ? '' : original[field];
    if (value === previous) return false;
    if (previous == null) {
      if (value == null || value === '') return false;
      if (field === 'priority' && !detail?.parent && value === 0) return false;
      if ((field === 'disabled' || field === 'stream-function-call-arguments') && value === false)
        return false;
    }
    if (value === null || typeof value !== 'object') return true;
    return JSON.stringify(value, draftField) !== JSON.stringify(previous, draftField);
  });
}

export function ProviderCredentialEditor(props: EditorProps) {
  return <ChannelEditor key={props.id} {...props} />;
}

function ChannelEditor({ id, workModesSupported = false, onClose, onSaved }: EditorProps) {
  const { t } = useTranslation();
  const controlsId = useId();
  const titleRef = useRef<HTMLSpanElement>(null);
  const confirming = useNotificationStore((state) => state.confirmation.isOpen);
  const pending = useRef<(() => void) | null>(null);
  const vertexArguments = useConfigStore(
    (s) => s.config?.raw?.['vertex-stream-function-call-arguments-supported'] === true
  );
  const nanoBanana = useConfigStore(
    (s) => s.config?.raw?.['gemini-nano-banana-3-supported'] === true
  );
  const compactionSupported = useConfigStore(
    (state) => state.config?.raw?.['codex-compat-compaction-supported'] === true
  );
  const networkSupported = useNetworkSupport();
  const { enabled } = useChannelProviders();
  const kinds = enabled.some((channel) => channel.value === 'meta')
    ? [...baseKinds, 'meta']
    : baseKinds;
  const connection = useMemo(() => apiClient.captureConnection(), []);
  const controller = useRef<AbortController | null>(null);
  const executing = useRef(false);
  const discoveryCache = useRef<{ signature: string; at: number; models: ModelInfo[] } | undefined>(
    undefined
  );
  const [detail, setDetail] = useState<CredentialDetail>();
  const imageSupported =
    useCodexImageSupport() || detail?.capabilities?.disable_image_generation === true;
  const [kind, setKind] = useState<ProviderKind>('codex');
  const tierSupported = useTierSupport() || detail?.capabilities?.service_tier_policy === true;
  const [values, setValues] = useState<CredentialValues>(initialValues);
  const [loading, setLoading] = useState(Boolean(id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [catalog, setCatalog] = useState<ModelInfo[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [newKey, setNewKey] = useState('');
  const [newKeyName, setNewKeyName] = useState('');
  const [testModel, setTestModel] = useState('');
  const [testResult, setTestResult] = useState<ModelProbeResult>();
  const [targetId, setTargetId] = useState(id);
  const inherited = Boolean(detail?.parent);
  const modelInherited = inherited && values.models == null;
  const models = (modelInherited ? detail?.parent?.models : values.models) ?? [];
  const rows = useTierModelRows(tierSupported && (kind === 'codex' || kind === 'openai'), models);
  const tiers =
    tierSupported && (kind === 'codex' || kind === 'openai')
      ? {
          rows,
          fields: readTierFields(values),
          parent: detail?.parent,
          disabled: busy,
          priority: values.priority ?? detail?.parent?.priority,
          onChange: (fields: TierFields) => setValues((prev) => ({ ...prev, ...fields })),
        }
      : undefined;
  const set = (key: string, value: unknown) =>
    setValues((previous) => ({ ...previous, [key]: value }));

  useEffect(() => {
    if (!targetId) return;
    const abort = new AbortController();
    controller.current = abort;
    setLoading(true);
    setDetail(undefined);
    setNewKey('');
    setNewKeyName('');
    setTestModel('');
    setTestResult(undefined);
    setError('');
    setCatalog([]);
    providerCredentialsApi
      .get(targetId, connection, abort.signal)
      .then((data) => {
        if (!abort.signal.aborted) {
          setDetail(data);
          setKind(data.kind);
          setValues({ ...data.values, 'api-key': '' });
        }
      })
      .catch((err) => {
        if (!abort.signal.aborted) setError(String(err.message ?? err));
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [targetId, connection]);
  useLayoutEffect(
    () => () => {
      controller.current?.abort();
      const store = useNotificationStore.getState();
      if (pending.current && store.confirmation.options?.onConfirm === pending.current)
        store.hideConfirmation();
      pending.current = null;
    },
    []
  );

  const execute = async (operation: (signal: AbortSignal) => Promise<void>) => {
    if (executing.current) return;
    executing.current = true;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError('');
    try {
      await operation(abort.signal);
    } catch (err) {
      if (!abort.signal.aborted) {
        const { status, data, message } = (err ?? {}) as ApiError;
        const details = data as { error?: string; proxy_pool?: string } | undefined;
        if (status === 409) {
          setError(t('api_credentials.conflict'));
        } else if (status === 503 && (details?.error ?? message) === 'proxy_unavailable') {
          setError(
            details?.proxy_pool
              ? t('api_credentials.proxy_pool_unavailable', { pool: details.proxy_pool })
              : t('api_credentials.proxy_unavailable')
          );
        } else if (status === 400 && (details?.error ?? message) === 'invalid_proxy_url') {
          setError(t('api_credentials.proxy_invalid'));
        } else {
          setError(message || String(err));
        }
      }
    } finally {
      executing.current = false;
      if (!abort.signal.aborted) setBusy(false);
    }
  };
  const save = () =>
    execute(async (signal) => {
      if (
        values['models-mode'] === 'selected' &&
        !values.models?.some((m) => String(m.name ?? '').trim())
      )
        throw new Error(t('api_credentials.models_required'));
      if (networkSupported && !validPool(values['connection-pool'])) {
        throw new Error(t('network_settings.pool_invalid'));
      }
      const allowed = [
        ...(tiers ? ['service-tier-policy', 'service-tier-models'] : []),
        ...(networkSupported ? ['connection-pool'] : []),
        ...(vertexArguments && kind === 'vertex' ? ['stream-function-call-arguments'] : []),
        'channel-name',
        'api-key',
        'base-url',
        'proxy-url',
        'proxy-region',
        'priority',
        'weight',
        'disabled',
        'prefix',
        'headers',
        'models',
        'models-mode',
        'models-endpoint',
        'excluded-models',
        'websockets',
        'alpha-search',
        ...(kind === 'codex' && imageSupported ? [CODEX_IMAGE_FIELD] : []),
        'request-retry',
        'request-scoped-errors',
        'time-context',
        'cloak',
      ];
      const patch = Object.fromEntries(
        Object.entries(values).filter(([key]) => allowed.includes(key))
      ) as CredentialValues;
      if (Array.isArray(patch.models)) {
        patch.models = patch.models.filter((model) => String(model.name ?? '').trim());
        if (kind === 'codex' && workModesSupported) {
          if (patch.models.some((model) => !isValidModelThinking(model.thinking))) {
            throw new Error(t('model_thinking.invalid'));
          }
          patch.models = patch.models.map((model) =>
            model.thinking ? { ...model, thinking: serializeModelThinking(model.thinking) } : model
          );
        }
      }
      if (detail) await providerCredentialsApi.save(detail, patch, connection, signal);
      else await providerCredentialsApi.create(kind, patch, connection, signal);
      if (!signal.aborted) {
        onSaved();
        onClose();
      }
    });
  const discover = () =>
    execute(async (signal) => {
      const signature = JSON.stringify([
        targetId,
        detail?.revision,
        kind,
        values.priority,
        ...['api-key', 'base-url', 'proxy-url', 'models-endpoint', 'headers'].map(
          (key) => values[key]
        ),
      ]);
      const cached = discoveryCache.current;
      const found =
        cached?.signature === signature && Date.now() - cached.at < 60000
          ? cached.models
          : await providerCredentialsApi.discover(targetId, { kind, values }, connection, signal);
      if (!signal.aborted) {
        discoveryCache.current = { signature, at: Date.now(), models: found };
        setCatalog(found);
        setChosen(new Set(models.map((m) => String(m.name ?? '').trim())));
      }
    });
  const applySelection = () => {
    // The catalog selects upstream names. A single name may have several aliases
    // with different settings, and the order of existing entries is significant.
    const discovered = new Set(catalog.map((item) => item.name));
    const next = models.filter((model) => {
      const name = String(model.name ?? '').trim();
      return !discovered.has(name) || chosen.has(name);
    });
    const existing = new Set(next.map((model) => String(model.name ?? '').trim()));
    for (const name of discovered) {
      if (chosen.has(name) && !existing.has(name)) next.push({ name });
    }
    setValues((current) => ({ ...current, models: next, 'models-mode': 'selected' }));
  };
  const test = () =>
    execute(async (signal) => {
      if (!targetId || !testModel) return;
      const protocol = kind === 'codex' || kind === 'meta' ? 'responses' : 'chat';
      const result = await authFilesApi.probeModel(
        { name: targetId, model: testModel, protocol, stream: true, prompt: 'Reply OK.' },
        connection,
        signal
      );
      if (!signal.aborted) setTestResult(result);
    });

  const addKey = () =>
    void execute(async (signal) => {
      if (!detail?.is_parent) return;
      const result = await providerCredentialsApi.create(
        'openai',
        { 'api-key': newKey.trim(), 'channel-name': newKeyName.trim() },
        connection,
        signal,
        detail
      );
      if (!signal.aborted) {
        setTargetId(result.id);
        onSaved();
      }
    });

  const keyDraft = Boolean(newKey || newKeyName);
  const channelChanged = () => (!targetId || !!detail) && hasChannelChanges(detail, kind, values);
  const hasDraft = () => keyDraft || channelChanged();
  const guard = (action: 'close' | 'switch' | 'create' | 'save', proceed: () => void) => {
    const store = useNotificationStore.getState();
    if (busy || store.confirmation.isOpen) return;
    // Adding a key and saving the parent are separate writes. Each discards the other draft.
    const discard =
      action === 'create' ? channelChanged() : action === 'save' ? keyDraft : hasDraft();
    if (!discard) return proceed();
    const focus = document.activeElement;
    const confirm = () => {
      if (pending.current !== confirm) return;
      pending.current = null;
      proceed();
    };
    pending.current = confirm;
    store.showConfirmation({
      title: t('common.unsaved_changes_title'),
      message: t('channel_unsaved.' + action),
      cancelText: t('common.stay'),
      confirmText: t(
        action === 'create'
          ? 'channel_unsaved.create_only'
          : action === 'save'
            ? 'channel_unsaved.save_only'
            : 'channel_unsaved.discard'
      ),
      variant: 'danger',
      onConfirm: confirm,
      onCancel: () => {
        if (pending.current !== confirm) return;
        pending.current = null;
        // The editor's close button is disabled until the confirmation unmounts.
        if (focus instanceof HTMLElement)
          queueMicrotask(() => focus.focus({ preventScroll: true }));
      },
    });
  };
  const requestClose = () => guard('close', onClose);
  const switchTarget = (next?: string) => {
    if (next && next !== targetId) guard('switch', () => setTargetId(next));
  };

  // Modal starts its close animation before onClose. Ask first, after nested controls
  // have handled Escape, and leave the confirmation's own keyboard handling intact.
  const guardDismiss = useEffectEvent((event: Event) => {
    if (busy || confirming || event.defaultPrevented || !hasDraft()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    requestClose();
  });
  useLayoutEffect(() => {
    const dialog = titleRef.current?.closest('[role="dialog"]');
    if (!dialog) return;
    const close = dialog.querySelector('.modal-close-floating');
    const onCloseClick = (event: Event) => guardDismiss(event);
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (
        event.target instanceof Element &&
        event.target.closest('[role="dialog"]') &&
        !dialog.contains(event.target)
      )
        return;
      if (event.isComposing) event.stopImmediatePropagation();
      else guardDismiss(event);
    };
    close?.addEventListener('click', onCloseClick, true);
    document.addEventListener('keydown', onEscape);
    return () => {
      close?.removeEventListener('click', onCloseClick, true);
      document.removeEventListener('keydown', onEscape);
    };
  }, []);

  const modelCount = models.filter((model) => String(model.name ?? '').trim()).length;
  const modelScope = modelInherited
    ? t('api_credentials.inherited')
    : values['models-mode'] === 'selected'
      ? t('credential_editor.model_count', { count: modelCount })
      : t('api_credentials.default_models');
  const invalidModels =
    (kind === 'codex' &&
      workModesSupported &&
      models.some(
        (model) => String(model.name ?? '').trim() && !isValidModelThinking(model.thinking)
      )) ||
    (error === t('api_credentials.models_required') &&
      !modelCount &&
      values['models-mode'] === 'selected');
  const hasAdvanced =
    networkSupported ||
    (vertexArguments && kind === 'vertex') ||
    (kind === 'codex' && imageSupported);
  const loadFailed = !!targetId && !detail && !loading;
  return (
    <Modal
      className={layout.dialog}
      open
      title={
        <span ref={titleRef}>{t(targetId ? 'api_credentials.edit' : 'api_credentials.add')}</span>
      }
      onClose={requestClose}
      width={900}
      closeDisabled={busy || confirming}
      footer={
        <>
          <Button variant="secondary" onClick={requestClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={() => guard('save', () => void save())}
            disabled={loading || busy || loadFailed}
            loading={busy}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      {loading ? (
        <p role="status" className={layout.basic}>
          {t('common.loading')}
        </p>
      ) : (
        <CredentialEditorForm key={targetId} error={error}>
          {!loadFailed && (
            <>
              <section className={layout.basic}>
                <div className={layout.heading}>
                  <h3>{t('credential_editor.basic')}</h3>
                  <ToggleSwitch
                    label={t('api_credentials.enabled')}
                    checked={!values.disabled}
                    onChange={(enabled) => set('disabled', !enabled)}
                    disabled={busy}
                  />
                </div>
                {detail?.parent && (
                  <div className={styles.toolbar}>
                    <span>
                      {t('api_credentials.parent')}:{' '}
                      {String(detail.parent['channel-name'] || detail.parent.name || '')}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => switchTarget(detail.parent_id)}
                      disabled={busy}
                    >
                      {t('api_credentials.edit_parent')}
                    </Button>
                  </div>
                )}

                <div className={styles.identity}>
                  <Input
                    label={t(
                      inherited ? 'api_credentials.key_name' : 'api_credentials.channel_name'
                    )}
                    value={String(values['channel-name'] ?? '')}
                    onChange={(e) => set('channel-name', e.target.value)}
                    disabled={busy}
                  />
                  <div className={styles.field}>
                    <label htmlFor={controlsId + '-protocol'}>
                      {t('api_credentials.protocol')}
                    </label>
                    <Select
                      id={controlsId + '-protocol'}
                      ariaLabel={t('api_credentials.protocol')}
                      value={kind}
                      options={kinds.map((value) => ({
                        value,
                        label: t(`api_credentials.kinds.${value}`),
                      }))}
                      onChange={(value) => setKind(value as ProviderKind)}
                      disabled={Boolean(targetId) || busy}
                    />
                  </div>
                  <Input
                    label={t('api_credentials.priority')}
                    type="number"
                    value={values.priority ?? ''}
                    placeholder={
                      inherited
                        ? t('api_credentials.inherit_priority', {
                            priority: detail?.parent?.priority ?? 0,
                          })
                        : '0'
                    }
                    onChange={(e) =>
                      set(
                        'priority',
                        e.target.value === '' ? (inherited ? null : 0) : Number(e.target.value)
                      )
                    }
                    disabled={busy}
                  />
                </div>
                {tiers && (
                  <TierEditor
                    key={targetId ?? kind}
                    authName={detail?.is_parent ? undefined : targetId}
                    configId={detail?.is_parent ? undefined : targetId}
                    connection={connection}
                    {...tiers}
                    suggestions={[
                      ...models.map((m) => String(m.name ?? '')),
                      ...catalog.map((m) => m.name),
                    ]}
                  />
                )}

                <div className={styles.grid}>
                  {!detail?.is_parent && (
                    <Input
                      label="API Key"
                      type="password"
                      autoComplete="off"
                      value={String(values['api-key'] ?? '')}
                      placeholder={values.has_api_key ? t('api_credentials.keep_key') : ''}
                      onChange={(e) => set('api-key', e.target.value)}
                      disabled={busy}
                    />
                  )}
                  {!inherited && (
                    <Input
                      label="Base URL"
                      placeholder={kind === 'meta' ? 'https://api.meta.ai/v1' : undefined}
                      value={String(values['base-url'] ?? '')}
                      onChange={(e) => set('base-url', e.target.value)}
                      disabled={busy}
                    />
                  )}
                </div>
              </section>
              {detail?.is_parent && (
                <CredentialEditorSection
                  title={t('api_credentials.channel_keys')}
                  summary={String(detail.keys?.length ?? 0)}
                >
                  <div className={styles.toolbar}>
                    {detail.keys?.map((key) => (
                      <Button
                        key={key.id}
                        variant="secondary"
                        size="sm"
                        onClick={() => switchTarget(key.id)}
                        disabled={busy}
                      >
                        {key.name}
                      </Button>
                    ))}
                  </div>
                  <div className={styles.grid}>
                    <Input
                      label={t('api_credentials.key_name')}
                      value={newKeyName}
                      onChange={(e) => setNewKeyName(e.target.value)}
                      disabled={busy}
                    />
                    <Input
                      label="API Key"
                      type="password"
                      autoComplete="off"
                      value={newKey}
                      onChange={(e) => setNewKey(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                  <Button
                    variant="secondary"
                    disabled={busy || !newKey.trim()}
                    onClick={() => guard('create', addKey)}
                  >
                    {t('api_credentials.add_key')}
                  </Button>
                </CredentialEditorSection>
              )}
              <CredentialEditorSection
                title={t('credential_editor.routing')}
                summary={modelScope}
                defaultOpen={!targetId}
                invalid={invalidModels}
              >
                <div className={styles.grid}>
                  <Input
                    label={t('api_credentials.proxy')}
                    value={String(values['proxy-url'] ?? '')}
                    onChange={(e) => set('proxy-url', e.target.value)}
                    disabled={busy || detail?.is_parent}
                  />
                  <Input
                    label={t('api_credentials.models_endpoint')}
                    value={String(values['models-endpoint'] ?? '')}
                    onChange={(e) => set('models-endpoint', e.target.value)}
                    disabled={busy}
                  />
                </div>
                {!detail?.is_parent && (
                  <CredentialEditorHint label={t('credential_editor.proxy_help')}>
                    {t('api_credentials.proxy_hint')}
                  </CredentialEditorHint>
                )}
                <div className={styles.field}>
                  <label htmlFor={controlsId + '-mode'}>{t('api_credentials.model_mode')}</label>
                  <Select
                    id={controlsId + '-mode'}
                    ariaLabel={t('api_credentials.model_mode')}
                    value={String(
                      values['models-mode'] ??
                        (modelInherited
                          ? (detail?.parent?.['models-mode'] ?? 'default')
                          : 'default')
                    )}
                    options={[
                      { value: 'selected', label: t('api_credentials.selected_models') },
                      { value: 'default', label: t('api_credentials.default_models') },
                    ]}
                    onChange={(value) =>
                      setValues((current) => ({
                        ...current,
                        'models-mode': value,
                        models: current.models ?? models,
                      }))
                    }
                    disabled={busy}
                  />
                </div>
                <div className={styles.toolbar}>
                  <strong>{t('api_credentials.models')}</strong>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void discover()}
                    disabled={busy}
                  >
                    {t('api_credentials.fetch_models')}
                  </Button>
                  {inherited && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setValues((current) => ({
                          ...current,
                          models: null,
                          'models-mode': null,
                        }))
                      }
                      disabled={busy}
                    >
                      {t('api_credentials.inherit_models')}
                    </Button>
                  )}
                  {modelInherited && (
                    <span className={styles.hint}>{t('api_credentials.inherited')}</span>
                  )}
                </div>

                {catalog.length > 0 && (
                  <ProviderCredentialEditorCatalog
                    catalog={catalog}
                    chosen={chosen}
                    disabled={busy}
                    onChange={setChosen}
                    onApply={applySelection}
                  />
                )}
                {nanoBanana && (kind === 'gemini' || kind === 'vertex') && (
                  <div className={styles.toolbar}>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy || models.some((m) => m.name === 'gemini-nano-banana-3')}
                      onClick={() =>
                        setValues((current) => ({
                          ...current,
                          'models-mode': 'selected',
                          models: [
                            ...models.filter((m) => String(m.name ?? '').trim()),
                            { name: 'gemini-nano-banana-3' },
                          ],
                        }))
                      }
                    >
                      {t('nano_banana.add')}
                    </Button>
                    <span className={styles.hint}>{t('nano_banana.hint')}</span>
                  </div>
                )}
                <ModelInputList
                  renderModelSetting={
                    tiers
                      ? (model, index) => <TierModelSelect {...tiers} model={model} index={index} />
                      : undefined
                  }
                  showThinking={kind === 'codex' && workModesSupported}
                  showCompatibility={kind === 'codex' && workModesSupported}
                  compactionSupported={compactionSupported}
                  showCodexOptions={kind === 'codex' && workModesSupported}
                  entries={
                    models.map((model) => {
                      // A draft may temporarily have a minimum but no maximum.
                      // Keep normalizing the other aliases while the budget is invalid.
                      const draft = !isValidModelThinking(model.thinking);
                      const fields = draft ? { ...model, thinking: undefined } : model;
                      const normalized = normalizeModelAliases([fields])[0] ?? fields;
                      return {
                        ...normalized,
                        ...(draft ? { thinking: model.thinking } : {}),
                        name: String(model.name ?? ''),
                        alias: String(model.alias ?? ''),
                      };
                    }) as ModelEntry[]
                  }
                  onChange={(entries) =>
                    setValues((current) => ({
                      ...current,
                      models: entries.map((m) => {
                        const result: Record<string, unknown> = { ...m, name: m.name.trim() };
                        for (const [from, to] of [
                          ['displayName', 'display-name'],
                          ['maxContextLength', 'max-context-length'],
                          ['inputModalities', 'input-modalities'],
                          ['isCompat', 'is-compat'],
                          ['testModel', 'test-model'],
                        ]) {
                          if (from in result) {
                            result[to] = result[from];
                            delete result[from];
                          }
                        }
                        return result;
                      }),
                      'models-mode': 'selected',
                    }))
                  }
                  disabled={busy}
                  addLabel={t('api_credentials.add_model')}
                />
                {targetId && !detail?.is_parent && (
                  <section className={styles.section}>
                    <div className={styles.probe}>
                      <Select
                        ariaLabel={t('api_credentials.choose_test_model')}
                        value={testModel}
                        options={[
                          { value: '', label: t('api_credentials.choose_test_model') },
                          ...models
                            .filter((m) => String(m.name ?? '').trim())
                            .map((m) => ({
                              value: String(m.alias || m.name),
                              label: String(m.alias || m.name),
                            })),
                        ]}
                        onChange={setTestModel}
                        disabled={busy}
                      />
                      <Button
                        variant="secondary"
                        onClick={() => void test()}
                        disabled={busy || !testModel}
                      >
                        {t('api_credentials.test')}
                      </Button>
                    </div>
                    {testResult && (
                      <div className={styles.section} role="status">
                        <strong>
                          {t(
                            testResult.success
                              ? 'api_credentials.test_passed'
                              : 'api_credentials.test_failed'
                          )}{' '}
                          · HTTP {testResult.status_code ?? '—'} · {testResult.latency_ms} ms
                        </strong>
                        <div className={styles.result}>
                          {testResult.response || testResult.error || ''}
                        </div>
                        <details>
                          <summary>{t('api_credentials.diagnostics')}</summary>
                          <pre className={styles.result}>{JSON.stringify(testResult, null, 2)}</pre>
                        </details>
                      </div>
                    )}
                  </section>
                )}
              </CredentialEditorSection>
              {hasAdvanced && (
                <CredentialEditorSection
                  title={t('credential_editor.advanced')}
                  invalid={networkSupported && !validPool(values['connection-pool'])}
                >
                  {kind === 'codex' && imageSupported && (
                    <CodexImageGenerationSelect
                      value={values[CODEX_IMAGE_FIELD]}
                      onChange={(mode) => set(CODEX_IMAGE_FIELD, mode)}
                      disabled={busy}
                    />
                  )}
                  {vertexArguments && kind === 'vertex' && (
                    <div className={styles.field}>
                      <ToggleSwitch
                        label={t('vertex_arguments.label')}
                        disabled={busy}
                        checked={values['stream-function-call-arguments'] === true}
                        onChange={(on) => set('stream-function-call-arguments', on)}
                      />
                      <div className={styles.hint}>{t('vertex_arguments.hint')}</div>
                    </div>
                  )}
                  {networkSupported && (
                    <PoolEditor
                      value={values['connection-pool']}
                      inherited={inherited}
                      disabled={busy}
                      onChange={(pool) => set('connection-pool', pool)}
                    />
                  )}
                </CredentialEditorSection>
              )}
            </>
          )}
        </CredentialEditorForm>
      )}
    </Modal>
  );
}
