import { KeyAdmissionEditor } from '@/features/traffic/KeyAdmissionEditor';
import { TrafficSummary } from '@/features/traffic/TrafficSummary';
import { useTrafficBatch } from '@/features/traffic/useTraffic';
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { Select } from '@/components/ui/Select';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import {
  IconChevronDown,
  IconChevronUp,
  IconCopy,
  IconEdit,
  IconPlus,
  IconRefreshCw,
  IconSlidersHorizontal,
  IconTrash2,
} from '@/components/ui/icons';
import { useNotificationStore } from '@/stores';
import styles from './VisualConfigEditor.module.scss';
import { copyToClipboard } from '@/utils/clipboard';
import type {
  CodexCustomModelValidationErrors,
  CodexCustomModelVisualEntry,
  PayloadFilterRule,
  PayloadModelEntry,
  PayloadParamEntry,
  PayloadParamValidationErrorCode,
  PayloadParamValueType,
  PayloadRule,
  VisualConfigValidationErrorCode,
} from '@/types/visualConfig';
import { makeClientId } from '@/types/visualConfig';
import { CODEX_CUSTOM_MODEL_GROUPS, type CodexCustomModelGroup } from '@/types/config';
import {
  getCodexCustomModelValidationErrors,
  getPayloadParamValidationError,
  VISUAL_CONFIG_PAYLOAD_VALUE_TYPE_OPTIONS,
  VISUAL_CONFIG_PROTOCOL_OPTIONS,
} from '@/hooks/useVisualConfig';
import { formatDateTime, maskApiKey } from '@/utils/format';
import { isValidApiKeyCharset } from '@/utils/validation';
import { apiKeysApi } from '@/services/api/apiKeys';
import { RUNTIME_PROVIDER_OPTIONS } from '@/utils/providers';
import { ApiKeyPriorityFields, type ApiKeyPriorityField } from './ApiKeyPriorityFields';
import type { ClientApiKeyGroup } from '@/types/config';
import { API_KEY_NAME_LIMIT, normalizeApiKeyName } from '@/utils/apiKeyGroups';
import { ConfigTable, ConfigTableRow, ConfigSummary } from './ConfigTable';
import { ConfigHelp } from './ConfigHelp';
import { useConfigStore } from '@/stores/useConfigStore';
import { PayloadProtocolSelect } from './PayloadReplaceEditor';

/** Minimum character count before the expand/collapse toggle appears. */
const EXPAND_THRESHOLD = 30;

type TagListSuggestionOption = {
  value: string;
  label: string;
};

/** Auto-expanding textarea that collapses back to a single-line input on demand. */
function ExpandableInput({
  value,
  placeholder,
  ariaLabel,
  disabled,
  className,
  onChange,
}: {
  value: string;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  onChange: (nextValue: string) => void;
}) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const autoResize = useCallback((el: HTMLTextAreaElement) => {
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    // Strip newlines — these fields are single-line identifiers/paths that
    // would break YAML serialization if they contained line breaks.
    const sanitized = e.target.value.replace(/[\r\n]/g, '');
    onChange(sanitized);
    // autoResize is handled by useLayoutEffect after React syncs the
    // sanitized value back to the DOM — calling it here would measure
    // stale content.
  };

  // Resize synchronously before paint to avoid visual flicker.
  useLayoutEffect(() => {
    if (!collapsed && textareaRef.current) {
      autoResize(textareaRef.current);
    }
  }, [collapsed, value, autoResize]);

  if (collapsed) {
    return (
      <div className={styles.expandableInputWrapper}>
        <input
          className={`input ${className ?? ''}`}
          placeholder={placeholder}
          aria-label={ariaLabel}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[\r\n]/g, ''))}
          disabled={disabled}
        />
        {value.length > EXPAND_THRESHOLD && (
          <button
            type="button"
            className={styles.expandableToggle}
            disabled={disabled}
            onClick={() => {
              setCollapsed(false);
              requestAnimationFrame(() => {
                textareaRef.current?.focus();
              });
            }}
            title={t('common.expand')}
            aria-label={t('common.expand')}
          >
            ▼
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={`${styles.expandableInputWrapper} ${styles.expandableInputExpanded}`}>
      <textarea
        ref={textareaRef}
        className={`input ${styles.expandableTextarea} ${className ?? ''}`}
        placeholder={placeholder}
        aria-label={ariaLabel}
        value={value}
        onChange={handleChange}
        disabled={disabled}
        rows={2}
      />
      <button
        type="button"
        className={styles.expandableToggle}
        disabled={disabled}
        onClick={() => setCollapsed(true)}
        title={t('common.collapse')}
        aria-label={t('common.collapse')}
      >
        ▲
      </button>
    </div>
  );
}

function getValidationMessage(
  t: ReturnType<typeof useTranslation>['t'],
  errorCode?: PayloadParamValidationErrorCode | VisualConfigValidationErrorCode
) {
  if (!errorCode) return undefined;
  return t(`config_management.visual.validation.${errorCode}`);
}

function buildProtocolOptions(
  t: ReturnType<typeof useTranslation>['t'],
  rules: Array<{ models: PayloadModelEntry[] }>
) {
  const options: Array<{ value: string; label: string }> = VISUAL_CONFIG_PROTOCOL_OPTIONS.map(
    (option) => ({
      value: option.value,
      label: t(option.labelKey, { defaultValue: option.defaultLabel }),
    })
  );
  const seen = new Set<string>(options.map((option) => option.value));

  for (const rule of rules) {
    for (const model of rule.models) {
      const protocol = model.protocol;
      if (!protocol || !protocol.trim() || seen.has(protocol)) continue;
      seen.add(protocol);
      options.push({ value: protocol, label: protocol });
    }
  }

  return options;
}

function apiKeyStateValue<T>(state: Record<string, T> | undefined, key: string): T | undefined {
  return state && Object.prototype.hasOwnProperty.call(state, key) ? state[key] : undefined;
}

export const ApiKeysCardEditor = memo(function ApiKeysCardEditor({
  value,
  names,
  savedValue = value,
  disabled,
  active = true,
  onChange,
}: {
  value: string;
  names?: Record<string, string>;
  savedValue?: string;
  disabled?: boolean;
  active?: boolean;
  onChange: (nextValue: string, nextNames?: Record<string, string>) => void;
}) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const apiKeys = useMemo(
    () =>
      value
        .split('\n')
        .map((key) => key.trim())
        .filter(Boolean),
    [value]
  );
  const [apiKeyIds, setApiKeyIds] = useState(() => apiKeys.map(() => makeClientId()));
  const renderApiKeyIds = useMemo(() => {
    if (apiKeyIds.length === apiKeys.length) return apiKeyIds;
    if (apiKeyIds.length > apiKeys.length) return apiKeyIds.slice(0, apiKeys.length);
    return [
      ...apiKeyIds,
      ...Array.from({ length: apiKeys.length - apiKeyIds.length }, () => makeClientId()),
    ];
  }, [apiKeyIds, apiKeys.length]);

  const apiKeyInputId = useId();
  const apiKeyHintId = `${apiKeyInputId}-hint`;
  const apiKeyErrorId = `${apiKeyInputId}-error`;
  const [modalOpen, setModalOpen] = useState(false);
  const [editingApiKeyId, setEditingApiKeyId] = useState<string | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [inputName, setInputName] = useState('');
  const [nameError, setNameError] = useState('');
  const [namesSupported, setNamesSupported] = useState(false);
  const [formError, setFormError] = useState('');
  const [serverKeys, setServerKeys] = useState<Set<string>>(new Set());
  const [lastUsed, setLastUsed] = useState<Record<string, string>>();
  const [priorityGroups, setPriorityGroups] = useState<Record<string, ClientApiKeyGroup>>({});
  const [targetingSupported, setTargetingSupported] = useState(false);
  const [targetOptionsSupported, setTargetOptionsSupported] = useState(false);
  const [guardOptionsSupported, setGuardOptionsSupported] = useState(false);
  const [admissionSupported, setAdmissionSupported] = useState(false);
  const [keyIds, setKeyIds] = useState<Record<string, string>>({});
  const traffic = useTrafficBatch('api-keys', apiKeys.map(key => keyIds[key]).filter(Boolean), active && admissionSupported);
  const [availablePriorities, setAvailablePriorities] = useState<number[]>();
  const [providerGroups, setProviderGroups] = useState<Record<string, string[]>>({});
  const [providerGroupsLoading, setProviderGroupsLoading] = useState(false);
  const [providerGroupsLoaded, setProviderGroupsLoaded] = useState(false);
  const [providerGroupsLoadedFor, setProviderGroupsLoadedFor] = useState<string | null>(null);
  const [providerGroupsUnsupported, setProviderGroupsUnsupported] = useState(false);
  const [providerGroupsError, setProviderGroupsError] = useState('');
  const [providerGroupUpdating, setProviderGroupUpdating] = useState<string | null>(null);

  const baseProviderOptions = useMemo(() => [...RUNTIME_PROVIDER_OPTIONS], []);

  const providerOptions = useMemo(() => {
    const options = [...baseProviderOptions];
    const known = new Set(options.map((option) => option.value));
    Object.values(providerGroups).forEach((providers) => {
      providers.forEach((provider) => {
        if (known.has(provider)) return;
        known.add(provider);
        options.push({ value: provider, label: provider });
      });
    });
    return options;
  }, [baseProviderOptions, providerGroups]);

  const loadProviderGroups = useCallback(async () => {
    setProviderGroupsLoading(true);
    setProviderGroupsError('');
    try {
      const snapshot = await apiKeysApi.getAccessSnapshot();
      setServerKeys(new Set(snapshot.keys));
      setAdmissionSupported(snapshot.admissionSupported === true);
      setKeyIds(snapshot.keyIds ?? {});
      setLastUsed(snapshot.lastUsed);
      setNamesSupported(snapshot.namesSupported === true);
      setTargetingSupported(snapshot.credentialTargetingSupported === true);
      setTargetOptionsSupported(snapshot.credentialTargetOptionsSupported === true);
      setGuardOptionsSupported(snapshot.credentialResponseGuardSupported === true);
      setPriorityGroups(Object.fromEntries(snapshot.groups.map((group) => [group.apiKey, group])));
      setAvailablePriorities(snapshot.availablePriorities);
      setProviderGroups(
        Object.fromEntries(snapshot.groups.map((group) => [group.apiKey, group.providers]))
      );
      setProviderGroupsUnsupported(false);
      setProviderGroupsLoaded(true);
    } catch (error: unknown) {
      const status =
        error && typeof error === 'object' && 'status' in error
          ? Number((error as { status?: unknown }).status)
          : 0;
      setProviderGroupsUnsupported(status === 404);
      setLastUsed(undefined);
      setNamesSupported(false);
      setTargetingSupported(false);
      setTargetOptionsSupported(false);
      setGuardOptionsSupported(false);
      setAvailablePriorities(undefined);
      setProviderGroupsError(error instanceof Error ? error.message : '');
      setProviderGroupsLoaded(true);
    } finally {
      setProviderGroupsLoadedFor(savedValue);
      setProviderGroupsLoading(false);
    }
  }, [savedValue]);

  useEffect(() => {
    if (!active || providerGroupsLoadedFor === savedValue || providerGroupsLoading) return;
    void loadProviderGroups();
  }, [active, loadProviderGroups, providerGroupsLoadedFor, providerGroupsLoading, savedValue]);

  function generateSecureApiKey(): string {
    const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const array = new Uint8Array(17);
    crypto.getRandomValues(array);
    return 'sk-' + Array.from(array, (b) => charset[b % charset.length]).join('');
  }

  const openAddModal = () => {
    setEditingApiKeyId(null);
    setInputValue('');
    setInputName('');
    setNameError('');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (apiKeyId: string) => {
    const editingIndex = renderApiKeyIds.findIndex((id) => id === apiKeyId);
    setEditingApiKeyId(apiKeyId);
    setInputValue(apiKeys[editingIndex] ?? '');
    setInputName(nameForKey(apiKeys[editingIndex] ?? ''));
    setNameError('');
    setFormError('');
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setInputValue('');
    setInputName('');
    setNameError('');
    setEditingApiKeyId(null);
    setFormError('');
  };

  const currentNames = names ?? Object.fromEntries(Object.values(priorityGroups).filter((group) => group.name).map((group) => [group.apiKey, group.name!]));
  const nameForKey = (key: string) => apiKeyStateValue(currentNames, key) ?? '';

  const updateApiKeys = (nextKeys: string[], nextNames = currentNames) => {
    const retained = Object.fromEntries(Object.entries(nextNames).filter(([key, name]) => nextKeys.includes(key) && name));
    onChange(nextKeys.join('\n'), retained);
  };

  const handleDelete = (apiKeyId: string) => {
    const index = renderApiKeyIds.findIndex((id) => id === apiKeyId);
    if (index < 0) return;
    setApiKeyIds(renderApiKeyIds.filter((id) => id !== apiKeyId));
    updateApiKeys(apiKeys.filter((_, i) => i !== index));
  };

  const handleSave = () => {
    let name: string;
    try {
      name = normalizeApiKeyName(inputName);
    } catch {
      setNameError(t('config_management.visual.api_keys.name_error'));
      return;
    }
    const trimmed = inputValue.trim();
    if (!trimmed) {
      setFormError(t('config_management.visual.api_keys.error_empty'));
      return;
    }
    if (!isValidApiKeyCharset(trimmed)) {
      setFormError(t('config_management.visual.api_keys.error_invalid'));
      return;
    }

    const editingIndex = editingApiKeyId
      ? renderApiKeyIds.findIndex((id) => id === editingApiKeyId)
      : -1;
    const nextKeys =
      editingApiKeyId === null
        ? [...apiKeys, trimmed]
        : apiKeys.map((key, idx) => (idx === editingIndex ? trimmed : key));
    if (editingApiKeyId === null) {
      setApiKeyIds([...renderApiKeyIds, makeClientId()]);
    }
    const nextNames = { ...currentNames, [trimmed]: name };
    updateApiKeys(nextKeys, nextNames);
    closeModal();
  };

  const handleCopy = async (apiKey: string) => {
    const copied = await copyToClipboard(apiKey);
    showNotification(
      t(copied ? 'notification.link_copied' : 'notification.copy_failed'),
      copied ? 'success' : 'error'
    );
  };

  const handleGenerate = () => {
    setInputValue(generateSecureApiKey());
    setFormError('');
  };

  const handleProviderToggle = async (apiKey: string, provider: string, checked: boolean) => {
    if (providerGroupsLoading || providerGroupUpdating || !serverKeys.has(apiKey)) return;
    const current = apiKeyStateValue(providerGroups, apiKey) ?? [];
    const next = checked
      ? Array.from(new Set([...current, provider]))
      : current.filter((entry) => entry !== provider);

    setProviderGroupUpdating(apiKey);
    try {
      await apiKeysApi.updateGroup(apiKey, next);
      setProviderGroups((previous) => ({ ...previous, [apiKey]: next }));
      showNotification(t('config_management.visual.api_keys.provider_saved'), 'success');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : '';
      showNotification(
        t('config_management.visual.api_keys.provider_save_failed', { message }),
        'error'
      );
    } finally {
      setProviderGroupUpdating(null);
    }
  };

  const handleTargetingChange = async (apiKey: string, enabled: boolean) => {
    if (providerGroupsLoading || providerGroupUpdating || !serverKeys.has(apiKey) || !targetingSupported) return;
    setProviderGroupUpdating(apiKey);
    try {
      await apiKeysApi.updateCredentialTargeting(apiKey, enabled);
      setPriorityGroups((previous) => ({ ...previous, [apiKey]: {
        ...(apiKeyStateValue(previous, apiKey) ?? { apiKey, providers: [] }),
        allowCredentialTargeting: enabled,
      } }));
    } catch (error) {
      showNotification(error instanceof Error ? error.message : t('credential_target.failed'), 'error');
    } finally {
      setProviderGroupUpdating(null);
    }
  };

  const handleTargetOptionChange = async (
    apiKey: string,
    field: 'credentialTargetRespectStatePolicy' | 'credentialTargetRespectRequestLimit' | 'credentialTargetResponseModelRewrite' | 'credentialTargetResponseGuard',
    enabled: boolean
  ) => {
    if (providerGroupsLoading || providerGroupUpdating || !serverKeys.has(apiKey) || !targetOptionsSupported) return;
    setProviderGroupUpdating(apiKey);
    try {
      await apiKeysApi.updateCredentialTargetOption(apiKey, field, enabled);
      setPriorityGroups((previous) => ({ ...previous, [apiKey]: {
        ...(apiKeyStateValue(previous, apiKey) ?? { apiKey, providers: [] }),
        [field]: enabled,
      } }));
    } catch (error) {
      showNotification(error instanceof Error ? error.message : t('credential_target.failed'), 'error');
    } finally {
      setProviderGroupUpdating(null);
    }
  };

  const handlePriorityChange = async (apiKey: string, field: ApiKeyPriorityField, values: number[]) => {
    if (providerGroupsLoading || providerGroupUpdating || availablePriorities === undefined || !serverKeys.has(apiKey)) return false;
    setProviderGroupUpdating(apiKey);
    try {
      await apiKeysApi.updatePriorities(apiKey, field, values);
      setPriorityGroups((previous) => ({
        ...previous,
        [apiKey]: { ...(apiKeyStateValue(previous, apiKey) ?? { apiKey, providers: [] }), [field]: values },
      }));
      showNotification(t('config_management.visual.api_keys.priority_saved'), 'success');
      return true;
    } catch (error: unknown) {
      showNotification(t('config_management.visual.api_keys.priority_save_failed', { message: error instanceof Error ? error.message : '' }), 'error');
      return false;
    } finally {
      setProviderGroupUpdating(null);
    }
  };

  return (
    <div className="form-group" style={{ marginBottom: 0 }}>
      <div className={styles.blockHeaderRow}>
        <label style={{ margin: 0 }}>{t('config_management.visual.api_keys.label')}</label>
        <div className={styles.apiKeyHeaderActions}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadProviderGroups()}
            loading={providerGroupsLoading}
            disabled={disabled || providerGroupsLoading || providerGroupUpdating !== null}
            title={t('config_management.visual.api_keys.provider_refresh')}
          >
            <IconRefreshCw size={14} />
            {t('config_management.visual.api_keys.provider_refresh')}
          </Button>
          <Button size="sm" onClick={openAddModal} disabled={disabled}>
            {t('config_management.visual.api_keys.add')}
          </Button>
        </div>
      </div>

      {apiKeys.length === 0 ? (
        <div className={styles.emptyState}>{t('config_management.visual.api_keys.empty')}</div>
      ) : (
        <ConfigTable label={t('config_management.visual.api_keys.label')} columns={[
          t('config_management.visual.api_keys.name_key_column'),
          t('config_management.visual.api_keys.provider_column'),
          t('config_management.visual.api_keys.priorities_column'),
          t('config_management.visual.api_keys.last_used'),
          t('config_management.visual.common.actions'),
        ]}>
          {apiKeys.map((key, index) => {
            const keyLastUsed = apiKeyStateValue(lastUsed, key);
            const keyProviders = apiKeyStateValue(providerGroups, key) ?? [];
            const keyPriorities = apiKeyStateValue(priorityGroups, key);
            const title = nameForKey(key) || `${t('config_management.visual.api_keys.input_label')} #${index + 1}`;
            const restrictionsKnown = providerGroupsLoaded && !providerGroupsError && !providerGroupsUnsupported && serverKeys.has(key);
            const providers = keyProviders.length === 0
              ? t('config_management.visual.api_keys.provider_unrestricted')
              : keyProviders.map((provider) => providerOptions.find((option) => option.value === provider)?.label ?? provider).join(', ');
            return (
              <ConfigTableRow
                key={renderApiKeyIds[index] ?? `${key}-${index}`}
                title={title}
                labels={[
                  t('config_management.visual.api_keys.name_key_column'),
                  t('config_management.visual.api_keys.provider_column'),
                  t('config_management.visual.api_keys.priorities_column'),
                  t('config_management.visual.api_keys.last_used'),
                ]}
                toggleLabel={t('config_management.visual.api_keys.restrictions')}
                cells={[
                  <div><strong>{title}</strong><div><code>{maskApiKey(String(key || ''))}</code></div>{traffic.visible && <TrafficSummary value={traffic.items[keyIds[key]]} stale={traffic.stale} unsupported={traffic.unsupported} />}</div>,
                  <span title={restrictionsKnown ? providers : undefined}>{restrictionsKnown ? providers : '—'}</span>,
                  restrictionsKnown && availablePriorities !== undefined ? <div>
                    <div>{t('config_management.visual.api_keys.priority_allowed')}: {(keyPriorities?.allowedPriorities ?? []).join(', ') || t('config_management.visual.api_keys.provider_unrestricted')}</div>
                    <div>{t('config_management.visual.api_keys.priority_excluded')}: {(keyPriorities?.excludedPriorities ?? []).join(', ') || t('config_management.visual.api_keys.priority_none')}</div>
                    {admissionSupported && <>
                      {(keyPriorities?.concurrencyLimit ?? 0) > 0 && <div>{t('traffic.concurrency_limit')}: {keyPriorities?.concurrencyLimit}</div>}
                      {(keyPriorities?.rpmLimit ?? 0) > 0 && <div>{t('traffic.key_rpm')}: {keyPriorities?.rpmLimit}</div>}
                    </>}
                  </div> : '—',
                  <span title={t('config_management.visual.api_keys.last_used_hint')}>
                    {keyLastUsed ? <time dateTime={keyLastUsed}>{formatDateTime(keyLastUsed)}</time>
                      : t(`config_management.visual.api_keys.${lastUsed ? 'last_used_never' : 'last_used_unavailable'}`)}
                  </span>,
                ]}
                actions={<>
                  <Button variant="ghost" size="sm" onClick={() => handleCopy(key)} disabled={disabled} title={t('common.copy')} aria-label={t('common.copy')}><IconCopy size={15} /></Button>
                  <Button variant="ghost" size="sm" onClick={() => openEditModal(renderApiKeyIds[index] ?? '')} disabled={disabled} title={t('config_management.visual.common.edit')} aria-label={t('config_management.visual.common.edit')}><IconEdit size={15} /></Button>
                  <Button variant="ghost" size="sm" onClick={() => handleDelete(renderApiKeyIds[index] ?? '')} disabled={disabled} title={t('config_management.visual.common.delete')} aria-label={t('config_management.visual.common.delete')} className={styles.destructiveAction}><IconTrash2 size={15} /></Button>
                </>}
              >
                {providerGroupsLoading && !providerGroupsLoaded ? (
                  <div className="hint">{t('config_management.visual.api_keys.provider_loading')}</div>
                ) : providerGroupsUnsupported ? (
                  <div className="hint">{t('config_management.visual.api_keys.provider_unsupported')}</div>
                ) : providerGroupsError ? (
                  <div className="error-box">{t('config_management.visual.api_keys.provider_load_failed', { message: providerGroupsError })}</div>
                ) : !serverKeys.has(key) ? (
                  <div className="hint">{t('config_management.visual.api_keys.provider_save_key_first')}</div>
                ) : (
                  <>
                    <div>
                      <strong>{t('config_management.visual.api_keys.provider_column')}</strong>
                      <div className={styles.apiKeyProviderOptions}>
                        {providerOptions.map((option) => (
                          <SelectionCheckbox
                            key={option.value}
                            checked={keyProviders.includes(option.value)}
                            disabled={disabled || providerGroupsLoading || providerGroupUpdating !== null}
                            ariaLabel={`${option.label} (${option.value})`}
                            label={<span className={styles.apiKeyProviderOptionLabel}><span>{option.label}</span><code>{option.value}</code></span>}
                            onChange={(checked) => void handleProviderToggle(key, option.value, checked)}
                          />
                        ))}
                      </div>
                      <ConfigHelp title={t('config_management.visual.api_keys.provider_column')} text={t('config_management.visual.api_keys.provider_hint')} />
                    </div>
                    {admissionSupported && <KeyAdmissionEditor key={key + JSON.stringify(keyPriorities)} apiKey={key} value={keyPriorities} disabled={disabled || providerGroupsLoading} onSaved={() => void loadProviderGroups()} />}
                    {targetingSupported && <div>
                      <ToggleSwitch label={t('credential_target.allow')} checked={keyPriorities?.allowCredentialTargeting === true}
                        disabled={disabled || providerGroupsLoading || providerGroupUpdating !== null} onChange={(enabled) => void handleTargetingChange(key, enabled)} />
                      <div className="hint">{t('credential_target.allow_hint')}</div>
                      {keyPriorities?.allowCredentialTargeting && (targetOptionsSupported ? (
                        <div className={styles.apiKeyTargetOptions}>
                          <strong>{t('credential_target.test_options')}</strong>
                          <ToggleSwitch label={t('credential_target.respect_limit')}
                            checked={keyPriorities.credentialTargetRespectRequestLimit === true}
                            disabled={disabled || providerGroupsLoading || providerGroupUpdating !== null}
                            onChange={(enabled) => void handleTargetOptionChange(key, 'credentialTargetRespectRequestLimit', enabled)} />
                          <div className="hint">{t('credential_target.respect_limit_hint')}</div>
                          <ToggleSwitch label={t('credential_target.respect_state')}
                            checked={keyPriorities.credentialTargetRespectStatePolicy === true}
                            disabled={disabled || providerGroupsLoading || providerGroupUpdating !== null}
                            onChange={(enabled) => void handleTargetOptionChange(key, 'credentialTargetRespectStatePolicy', enabled)} />
                          <div className="hint">{t('credential_target.respect_state_hint')}</div>
                          <ToggleSwitch label={t('response_guard.apply_test')} checked={keyPriorities.credentialTargetResponseGuard === true}
                            disabled={disabled || !guardOptionsSupported || providerGroupsLoading || providerGroupUpdating !== null}
                            onChange={(enabled) => void handleTargetOptionChange(key, 'credentialTargetResponseGuard', enabled)} />
                          <div className="hint">{t(guardOptionsSupported ? 'response_guard.test_hint' : 'response_guard.upgrade')}</div>
                          <ToggleSwitch label={t('credential_target.rewrite_model')}
                            checked={keyPriorities.credentialTargetResponseModelRewrite === true}
                            disabled={disabled || providerGroupsLoading || providerGroupUpdating !== null}
                            onChange={(enabled) => void handleTargetOptionChange(key, 'credentialTargetResponseModelRewrite', enabled)} />
                          <div className="hint">{t('credential_target.rewrite_model_hint')}</div>
                        </div>
                      ) : <div className="hint">{t('credential_target.options_upgrade')}</div>)}
                    </div>}
                    {availablePriorities === undefined ? (
                      <div className="hint">{t('config_management.visual.api_keys.priority_unsupported')}</div>
                    ) : <div>
                      <ApiKeyPriorityFields
                        options={[...new Set([...availablePriorities, ...(keyPriorities?.allowedPriorities ?? []), ...(keyPriorities?.excludedPriorities ?? [])])].sort((a, b) => b - a)}
                        allowedPriorities={keyPriorities?.allowedPriorities}
                        excludedPriorities={keyPriorities?.excludedPriorities}
                        disabled={disabled || providerGroupsLoading || providerGroupUpdating !== null}
                        onChange={(field, values) => handlePriorityChange(key, field, values)}
                      />
                      <ConfigHelp title={t('config_management.visual.api_keys.priorities_column')} text={t('config_management.visual.api_keys.priority_hint')} />
                    </div>}
                  </>
                )}
              </ConfigTableRow>
            );
          })}
        </ConfigTable>
      )}

      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={
          editingApiKeyId !== null
            ? t('config_management.visual.api_keys.edit_title')
            : t('config_management.visual.api_keys.add_title')
        }
        footer={
          <>
            <Button variant="secondary" onClick={closeModal} disabled={disabled}>
              {t('config_management.visual.common.cancel')}
            </Button>
            <Button onClick={handleSave} disabled={disabled}>
              {editingApiKeyId !== null
                ? t('config_management.visual.common.update')
                : t('config_management.visual.common.add')}
            </Button>
          </>
        }
      >
        <div className="form-group">
          <label htmlFor={`${apiKeyInputId}-name`}>{t('config_management.visual.api_keys.name_label')}</label>
          <input
            id={`${apiKeyInputId}-name`}
            className="input"
            value={inputName}
            placeholder={t('config_management.visual.api_keys.name_placeholder')}
            maxLength={API_KEY_NAME_LIMIT * 2}
            disabled={disabled || !namesSupported || providerGroupsLoading}
            onChange={(event) => { setInputName(event.target.value); setNameError(''); }}
            aria-invalid={Boolean(nameError)}
            aria-describedby={`${apiKeyInputId}-name-hint`}
          />
          <div id={`${apiKeyInputId}-name-hint`} className="hint">
            {t(`config_management.visual.api_keys.${namesSupported ? 'name_hint' : 'name_unsupported'}`)}
          </div>
          {nameError && <div className="error-box" role="alert">{nameError}</div>}
        </div>
        <div className="form-group">
          <label htmlFor={apiKeyInputId}>
            {t('config_management.visual.api_keys.input_label')}
          </label>
          <div className={styles.apiKeyModalInputRow}>
            <input
              id={apiKeyInputId}
              className="input"
              placeholder={t('config_management.visual.api_keys.input_placeholder')}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              disabled={disabled}
              aria-describedby={formError ? `${apiKeyErrorId} ${apiKeyHintId}` : apiKeyHintId}
              aria-invalid={Boolean(formError)}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleGenerate}
              disabled={disabled}
            >
              {t('config_management.visual.api_keys.generate')}
            </Button>
          </div>
          <div id={apiKeyHintId} className="hint">
            {t('config_management.visual.api_keys.input_hint')}
          </div>
          {formError && (
            <div id={apiKeyErrorId} className="error-box">
              {formError}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
});

export const StringListEditor = memo(function StringListEditor({
  value,
  disabled,
  compact = false,
  placeholder,
  inputAriaLabel,
  onChange,
}: {
  value: string[];
  disabled?: boolean;
  compact?: boolean;
  placeholder?: string;
  inputAriaLabel?: string;
  onChange: (next: string[]) => void;
}) {
  const { t } = useTranslation();
  const items = value.length ? value : [];
  const pendingFocusId = useRef<string | null>(null);
  const compactItemsRef = useRef<HTMLDivElement>(null);
  const [itemIds, setItemIds] = useState(() => items.map(() => makeClientId()));
  const renderItemIds = useMemo(() => {
    if (itemIds.length === items.length) return itemIds;
    if (itemIds.length > items.length) return itemIds.slice(0, items.length);
    return [
      ...itemIds,
      ...Array.from({ length: items.length - itemIds.length }, () => makeClientId()),
    ];
  }, [itemIds, items.length]);

  useLayoutEffect(() => {
    const active = document.activeElement;
    if (compact && active instanceof HTMLInputElement && compactItemsRef.current?.contains(active)) {
      // Typing can move an auto-sized chip onto a new row in the scroll area.
      active.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }, [compact, value]);

  const updateItem = (index: number, nextValue: string) =>
    onChange(items.map((item, i) => (i === index ? nextValue : item)));
  const addItem = () => {
    const id = makeClientId();
    if (compact) pendingFocusId.current = id;
    setItemIds([...renderItemIds, id]);
    onChange([...items, '']);
  };
  const removeItem = (index: number) => {
    setItemIds(renderItemIds.filter((_, i) => i !== index));
    onChange(items.filter((_, i) => i !== index));
  };

  if (compact) {
    return (
      <div className={styles.compactStringList}>
        {items.length > 0 && <div ref={compactItemsRef} className={styles.compactStringItems}>
          {items.map((item, index) => (
            <div key={renderItemIds[index] ?? `item-${index}`} className={styles.compactStringItem}>
              <input
                ref={(node) => {
                  if (node && pendingFocusId.current === renderItemIds[index]) {
                    pendingFocusId.current = null;
                    node.focus();
                  }
                }}
                className={styles.compactStringInput}
                size={Math.max(10, Math.min((item || placeholder || '').length, 32))}
                placeholder={placeholder}
                aria-label={inputAriaLabel ?? placeholder}
                title={item || placeholder}
                spellCheck={false}
                value={item}
                disabled={disabled}
                onChange={(event) => updateItem(index, event.target.value.replace(/[\r\n]/g, ''))}
              />
              <button
                type="button"
                className={styles.compactStringRemove}
                onClick={() => removeItem(index)}
                disabled={disabled}
                title={t('common.delete')}
                aria-label={`${t('common.delete')}: ${item || index + 1}`}
              >
                <IconTrash2 size={14} />
              </button>
            </div>
          ))}
        </div>}
        <Button type="button" variant="secondary" size="sm" className={styles.compactStringAdd} onClick={addItem} disabled={disabled}>
          <IconPlus size={14} />
          {t('config_management.visual.common.add')}
        </Button>
      </div>
    );
  }

  return (
    <div className={styles.stringList}>
      {items.map((item, index) => (
        <div key={renderItemIds[index] ?? `item-${index}`} className={styles.stringListRow}>
          <ExpandableInput
            placeholder={placeholder}
            ariaLabel={inputAriaLabel ?? placeholder}
            value={item}
            onChange={(nextValue) => updateItem(index, nextValue)}
            disabled={disabled}
          />
          <Button variant="ghost" size="sm" onClick={() => removeItem(index)} disabled={disabled}>
            {t('config_management.visual.common.delete')}
          </Button>
        </div>
      ))}
      <div className={styles.actionRow}>
        <Button variant="secondary" size="sm" onClick={addItem} disabled={disabled}>
          {t('config_management.visual.common.add')}
        </Button>
      </div>
    </div>
  );
});

export const TagListEditor = memo(function TagListEditor({
  value,
  disabled,
  placeholder,
  inputAriaLabel,
  inputId,
  ariaDescribedBy,
  ariaInvalid,
  emptyLabel,
  suggestionOptions = [],
  suggestionButtonLabel,
  suggestionTitle,
  suggestionDescription,
  onChange,
}: {
  value: string[];
  disabled?: boolean;
  placeholder?: string;
  inputAriaLabel?: string;
  inputId?: string;
  ariaDescribedBy?: string;
  ariaInvalid?: boolean;
  emptyLabel?: string;
  suggestionOptions?: readonly TagListSuggestionOption[];
  suggestionButtonLabel?: string;
  suggestionTitle?: string;
  suggestionDescription?: string;
  onChange: (next: string[]) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState('');
  const [suggestionModalOpen, setSuggestionModalOpen] = useState(false);
  const [selectedSuggestionKeys, setSelectedSuggestionKeys] = useState<Set<string>>(new Set());
  const items = useMemo(() => value.map((item) => item.trim()).filter(Boolean), [value]);
  const availableSuggestionOptions = useMemo(() => {
    const seen = new Set<string>();
    return suggestionOptions.filter((option) => {
      const key = option.value.trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [suggestionOptions]);

  const emitChange = (next: string[]) => {
    const seen = new Set<string>();
    onChange(
      next.reduce<string[]>((result, item) => {
        const trimmed = item.trim();
        if (!trimmed) return result;
        const key = trimmed.toLowerCase();
        if (seen.has(key)) return result;
        seen.add(key);
        result.push(trimmed);
        return result;
      }, [])
    );
  };
  const addDraft = () => {
    const nextItems = draft
      .split(/[,，\n\r]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (nextItems.length === 0) return;
    emitChange([...items, ...nextItems]);
    setDraft('');
  };
  const removeItem = (index: number) => {
    emitChange(items.filter((_, itemIndex) => itemIndex !== index));
  };
  const moveItem = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= items.length) return;
    const next = [...items];
    const [item] = next.splice(index, 1);
    next.splice(nextIndex, 0, item);
    emitChange(next);
  };
  const openSuggestionModal = () => {
    const itemKeys = new Set(items.map((item) => item.toLowerCase()));
    setSelectedSuggestionKeys(
      new Set(
        availableSuggestionOptions
          .filter((option) => itemKeys.has(option.value.trim().toLowerCase()))
          .map((option) => option.value.trim().toLowerCase())
      )
    );
    setSuggestionModalOpen(true);
  };
  const toggleSuggestion = (value: string, checked: boolean) => {
    const key = value.trim().toLowerCase();
    setSelectedSuggestionKeys((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
  };
  const applySuggestions = () => {
    const suggestionKeys = new Set(
      availableSuggestionOptions.map((option) => option.value.trim().toLowerCase())
    );
    const customItems = items.filter((item) => !suggestionKeys.has(item.toLowerCase()));
    const selectedItems = availableSuggestionOptions
      .filter((option) => selectedSuggestionKeys.has(option.value.trim().toLowerCase()))
      .map((option) => option.value);
    emitChange([...customItems, ...selectedItems]);
    setSuggestionModalOpen(false);
  };

  return (
    <div className={styles.tagListEditor}>
      <div className={styles.tagListChips}>
        {items.length === 0 ? (
          <div className={styles.tagListEmpty}>{emptyLabel ?? '-'}</div>
        ) : (
          items.map((item, index) => (
            <span key={`${item}-${index}`} className={styles.tagChip}>
              <span className={styles.tagChipText}>{item}</span>
              <span className={styles.tagChipActions}>
                <button
                  type="button"
                  className={styles.tagChipAction}
                  disabled={disabled || index === 0}
                  onClick={() => moveItem(index, -1)}
                  title={t('common.move_up')}
                  aria-label={t('common.move_up')}
                >
                  <IconChevronUp size={13} />
                </button>
                <button
                  type="button"
                  className={styles.tagChipAction}
                  disabled={disabled || index === items.length - 1}
                  onClick={() => moveItem(index, 1)}
                  title={t('common.move_down')}
                  aria-label={t('common.move_down')}
                >
                  <IconChevronDown size={13} />
                </button>
                <button
                  type="button"
                  className={`${styles.tagChipAction} ${styles.tagChipDelete}`}
                  disabled={disabled}
                  onClick={() => removeItem(index)}
                  title={t('common.delete')}
                  aria-label={t('common.delete')}
                >
                  <IconTrash2 size={13} />
                </button>
              </span>
            </span>
          ))
        )}
      </div>
      <div className={styles.tagListInputRow}>
        <input
          id={inputId}
          className="input"
          value={draft}
          placeholder={placeholder}
          aria-label={inputAriaLabel ?? placeholder}
          aria-describedby={ariaDescribedBy}
          aria-invalid={ariaInvalid || undefined}
          disabled={disabled}
          onChange={(event) => setDraft(event.target.value.replace(/[\r\n]/g, ','))}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ',') {
              event.preventDefault();
              addDraft();
            }
          }}
          onBlur={addDraft}
        />
        <div className={styles.tagListInputActions}>
          {availableSuggestionOptions.length > 0 ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={openSuggestionModal}
              disabled={disabled}
            >
              <IconSlidersHorizontal size={14} />
              {suggestionButtonLabel}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={addDraft}
            disabled={disabled}
          >
            <IconPlus size={14} />
            {t('common.add')}
          </Button>
        </div>
      </div>
      <Modal
        open={suggestionModalOpen}
        onClose={() => setSuggestionModalOpen(false)}
        title={suggestionTitle ?? suggestionButtonLabel}
        width={640}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setSuggestionModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" onClick={applySuggestions}>
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        <div className={styles.tagSuggestionModal}>
          {suggestionDescription ? (
            <p className={styles.tagSuggestionDescription}>{suggestionDescription}</p>
          ) : null}
          <div className={styles.tagSuggestionOptions}>
            {availableSuggestionOptions.map((option) => {
              const optionKey = option.value.trim().toLowerCase();
              return (
                <SelectionCheckbox
                  key={optionKey}
                  checked={selectedSuggestionKeys.has(optionKey)}
                  disabled={disabled}
                  ariaLabel={`${option.label} (${option.value})`}
                  label={
                    <span className={styles.tagSuggestionOptionLabel}>
                      <span>{option.label}</span>
                      <code>{option.value}</code>
                    </span>
                  }
                  onChange={(checked) => toggleSuggestion(option.value, checked)}
                  className={styles.tagSuggestionOption}
                />
              );
            })}
          </div>
        </div>
      </Modal>
    </div>
  );
});

export const CodexCustomModelsEditor = memo(function CodexCustomModelsEditor({
  value,
  validationErrors,
  disabled,
  onChange,
}: {
  value: CodexCustomModelVisualEntry[];
  validationErrors?: CodexCustomModelValidationErrors;
  disabled?: boolean;
  onChange: (next: CodexCustomModelVisualEntry[]) => void;
}) {
  const { t } = useTranslation();
  const models = value;
  const effectiveValidationErrors = useMemo(
    () => validationErrors ?? getCodexCustomModelValidationErrors(models),
    [models, validationErrors]
  );
  const groupOptions = useMemo(
    () =>
      CODEX_CUSTOM_MODEL_GROUPS.map((group) => ({
        value: group,
        label: t(`config_management.visual.codex_custom_models.groups_options.${group}`),
      })),
    [t]
  );

  const addModel = () =>
    onChange([
      ...models,
      {
        clientId: makeClientId(),
        id: '',
        displayName: '',
        groups: [],
      },
    ]);

  const removeModel = (clientId: string) =>
    onChange(models.filter((model) => model.clientId !== clientId));

  const updateModel = (clientId: string, patch: Partial<CodexCustomModelVisualEntry>) =>
    onChange(models.map((model) => (model.clientId === clientId ? { ...model, ...patch } : model)));

  const toggleGroup = (clientId: string, group: CodexCustomModelGroup, checked: boolean) => {
    const current = models.find((model) => model.clientId === clientId);
    if (!current) return;

    const nextGroups = checked
      ? CODEX_CUSTOM_MODEL_GROUPS.filter((item) => [...current.groups, group].includes(item))
      : current.groups.filter((item) => item !== group);

    updateModel(clientId, { groups: nextGroups });
  };

  return (
    <div className={styles.blockStack}>
      {models.length > 0 && <ConfigTable label={t('config_management.visual.payload_rules.models')} columns={[
        t('config_management.visual.codex_custom_models.id'), t('config_management.visual.codex_custom_models.display_name'),
        t('config_management.visual.codex_custom_models.groups'), t('config_management.visual.common.actions'),
      ]}>
      {models.map((model, index) => {
        const errors = effectiveValidationErrors[model.clientId];
        const idError = getValidationMessage(t, errors?.id);
        const groupsError = getValidationMessage(t, errors?.groups);

        return (
          <ConfigTableRow key={model.clientId}
            title={t('config_management.visual.codex_custom_models.item_title', { index: index + 1 })}
            initialExpanded={!model.id} invalid={Boolean(idError || groupsError)}
            labels={[t('config_management.visual.codex_custom_models.id'), t('config_management.visual.codex_custom_models.display_name'), t('config_management.visual.codex_custom_models.groups')]}
            cells={[<strong>{model.id || `#${index + 1}`}</strong>, model.displayName || '—',
              model.groups.map((group) => groupOptions.find((option) => option.value === group)?.label || group).join(', ') || '—']}
            actions={<Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => removeModel(model.clientId)}>
              {t('config_management.visual.common.delete')}
            </Button>}
          >

            <div className={styles.codexCustomModelFieldGrid}>
              <div className="form-group">
                <label>{t('config_management.visual.codex_custom_models.id')}</label>
                <ExpandableInput
                  placeholder={t('config_management.visual.codex_custom_models.id_placeholder')}
                  ariaLabel={t('config_management.visual.codex_custom_models.id')}
                  value={model.id}
                  onChange={(nextValue) => updateModel(model.clientId, { id: nextValue })}
                  disabled={disabled}
                />
                {idError ? <div className="error-box">{idError}</div> : null}
              </div>

              <div className="form-group">
                <label>{t('config_management.visual.codex_custom_models.display_name')}</label>
                <ExpandableInput
                  placeholder={t(
                    'config_management.visual.codex_custom_models.display_name_placeholder'
                  )}
                  ariaLabel={t('config_management.visual.codex_custom_models.display_name')}
                  value={model.displayName}
                  onChange={(nextValue) => updateModel(model.clientId, { displayName: nextValue })}
                  disabled={disabled}
                />
                <div className="hint">
                  {t('config_management.visual.codex_custom_models.display_name_hint')}
                </div>
              </div>
            </div>

            <div className={styles.blockStack}>
              <div className={styles.blockLabel}>
                {t('config_management.visual.codex_custom_models.groups')}
              </div>
              <div className={styles.codexCustomModelGroups}>
                {groupOptions.map((option) => (
                  <SelectionCheckbox
                    key={option.value}
                    checked={model.groups.includes(option.value)}
                    onChange={(checked) => toggleGroup(model.clientId, option.value, checked)}
                    label={option.label}
                    ariaLabel={option.label}
                    disabled={disabled}
                    className={styles.codexCustomModelGroupOption}
                    labelClassName={styles.codexCustomModelGroupLabel}
                  />
                ))}
              </div>
              <div className="hint">
                {t('config_management.visual.codex_custom_models.groups_hint')}
              </div>
              {groupsError ? <div className="error-box">{groupsError}</div> : null}
            </div>
          </ConfigTableRow>
        );
      })}
      </ConfigTable>}

      {models.length === 0 ? (
        <div className={styles.emptyState}>
          {t('config_management.visual.codex_custom_models.empty')}
        </div>
      ) : null}

      <div className={styles.actionRow}>
        <Button variant="secondary" size="sm" onClick={addModel} disabled={disabled}>
          {t('config_management.visual.codex_custom_models.add')}
        </Button>
      </div>
    </div>
  );
});

export const PayloadRulesEditor = memo(function PayloadRulesEditor({
  value,
  disabled,
  protocolFirst = false,
  rawJsonValues = false,
  onChange,
}: {
  value: PayloadRule[];
  disabled?: boolean;
  protocolFirst?: boolean;
  rawJsonValues?: boolean;
  onChange: (next: PayloadRule[]) => void;
}) {
  const { t } = useTranslation();
  const rules = value;
  const showSource = useConfigStore((state) => state.config?.raw?.['payload-replace-supported'] === true);
  const protocolOptions = useMemo(() => buildProtocolOptions(t, rules), [rules, t]);
  const payloadValueTypeOptions = useMemo(
    () =>
      VISUAL_CONFIG_PAYLOAD_VALUE_TYPE_OPTIONS.map((option) => ({
        value: option.value,
        label: t(option.labelKey, { defaultValue: option.defaultLabel }),
      })),
    [t]
  );
  const booleanValueOptions = useMemo(
    () => [
      { value: 'true', label: t('config_management.visual.payload_rules.boolean_true') },
      { value: 'false', label: t('config_management.visual.payload_rules.boolean_false') },
    ],
    [t]
  );

  const addRule = () => onChange([...rules, { id: makeClientId(), models: [], params: [] }]);
  const removeRule = (ruleIndex: number) => onChange(rules.filter((_, i) => i !== ruleIndex));

  const updateRule = (ruleIndex: number, patch: Partial<PayloadRule>) =>
    onChange(rules.map((rule, i) => (i === ruleIndex ? { ...rule, ...patch } : rule)));

  const addModel = (ruleIndex: number) => {
    const rule = rules[ruleIndex];
    const nextModel: PayloadModelEntry = { id: makeClientId(), name: '', protocol: undefined };
    updateRule(ruleIndex, { models: [...rule.models, nextModel] });
  };

  const removeModel = (ruleIndex: number, modelIndex: number) => {
    const rule = rules[ruleIndex];
    updateRule(ruleIndex, { models: rule.models.filter((_, i) => i !== modelIndex) });
  };

  const updateModel = (
    ruleIndex: number,
    modelIndex: number,
    patch: Partial<PayloadModelEntry>
  ) => {
    const rule = rules[ruleIndex];
    updateRule(ruleIndex, {
      models: rule.models.map((m, i) => (i === modelIndex ? { ...m, ...patch } : m)),
    });
  };

  const addParam = (ruleIndex: number) => {
    const rule = rules[ruleIndex];
    const nextParam: PayloadParamEntry = {
      id: makeClientId(),
      path: '',
      valueType: rawJsonValues ? 'json' : 'string',
      value: '',
    };
    updateRule(ruleIndex, { params: [...rule.params, nextParam] });
  };

  const removeParam = (ruleIndex: number, paramIndex: number) => {
    const rule = rules[ruleIndex];
    updateRule(ruleIndex, { params: rule.params.filter((_, i) => i !== paramIndex) });
  };

  const updateParam = (
    ruleIndex: number,
    paramIndex: number,
    patch: Partial<PayloadParamEntry>
  ) => {
    const rule = rules[ruleIndex];
    updateRule(ruleIndex, {
      params: rule.params.map((p, i) => (i === paramIndex ? { ...p, ...patch } : p)),
    });
  };

  const getValuePlaceholder = (valueType: PayloadParamValueType) => {
    switch (valueType) {
      case 'string':
        return t('config_management.visual.payload_rules.value_string');
      case 'number':
        return t('config_management.visual.payload_rules.value_number');
      case 'boolean':
        return t('config_management.visual.payload_rules.value_boolean');
      case 'json':
        return t('config_management.visual.payload_rules.value_json');
      default:
        return t('config_management.visual.payload_rules.value_default');
    }
  };

  const getParamErrorMessage = (param: PayloadParamEntry) => {
    const errorCode = getPayloadParamValidationError(
      rawJsonValues ? { ...param, valueType: 'json' } : param
    );
    return getValidationMessage(t, errorCode);
  };

  const renderParamValueEditor = (
    ruleIndex: number,
    paramIndex: number,
    param: PayloadParamEntry
  ) => {
    if (rawJsonValues) {
      return (
        <textarea
          className={`input ${styles.payloadJsonInput}`}
          placeholder={t('config_management.visual.payload_rules.value_raw_json')}
          aria-label={t('config_management.visual.payload_rules.param_value')}
          value={param.value}
          onChange={(e) =>
            updateParam(ruleIndex, paramIndex, { value: e.target.value, valueType: 'json' })
          }
          disabled={disabled}
        />
      );
    }

    if (param.valueType === 'boolean') {
      return (
        <Select
          value={
            param.value.toLowerCase() === 'true' || param.value.toLowerCase() === 'false'
              ? param.value.toLowerCase()
              : ''
          }
          options={booleanValueOptions}
          placeholder={t('config_management.visual.payload_rules.value_boolean')}
          disabled={disabled}
          ariaLabel={t('config_management.visual.payload_rules.param_value')}
          onChange={(nextValue) => updateParam(ruleIndex, paramIndex, { value: nextValue })}
        />
      );
    }

    if (param.valueType === 'json') {
      return (
        <textarea
          className={`input ${styles.payloadJsonInput}`}
          placeholder={getValuePlaceholder(param.valueType)}
          aria-label={t('config_management.visual.payload_rules.param_value')}
          value={param.value}
          onChange={(e) => updateParam(ruleIndex, paramIndex, { value: e.target.value })}
          disabled={disabled}
        />
      );
    }

    return (
      <ExpandableInput
        placeholder={getValuePlaceholder(param.valueType)}
        ariaLabel={t('config_management.visual.payload_rules.param_value')}
        value={param.value}
        onChange={(nextValue) => updateParam(ruleIndex, paramIndex, { value: nextValue })}
        disabled={disabled}
      />
    );
  };

  return (
    <div className={styles.blockStack}>
      {rules.length > 0 && <ConfigTable numbered label={t('config_management.visual.payload_rules.rule')} columns={[
        t('config_management.visual.common.rule_column'), t('config_management.visual.payload_rules.models'),
        t('config_management.visual.payload_rules.params'), t('config_management.visual.common.actions'),
      ]}>
      {rules.map((rule, ruleIndex) => (
        <ConfigTableRow key={rule.id} title={`${t('config_management.visual.payload_rules.rule')} ${ruleIndex + 1}`}
          initialExpanded={!rule.models.length || !rule.params.length} invalid={rule.params.some((param) => Boolean(getParamErrorMessage(param)))}
          labels={[t('config_management.visual.common.rule_column'), t('config_management.visual.payload_rules.models'), t('config_management.visual.payload_rules.params')]}
          cells={[
            <strong>#{ruleIndex + 1}</strong>,
            <ConfigSummary entries={rule.models.map((model) => [model.protocol || '*', model.name])} />,
            <ConfigSummary entries={rule.params.map((param) => [param.path, param.value])} />,
          ]}
          actions={<Button type="button" variant="ghost" size="sm" onClick={() => removeRule(ruleIndex)} disabled={disabled}>
            {t('config_management.visual.common.delete')}
          </Button>}
        >

          <div className={styles.blockStack}>
            <div className={styles.blockLabel}>
              {t('config_management.visual.payload_rules.models')}
            </div>
            {(rule.models.length ? rule.models : []).map((model, modelIndex) => (
              <div
                key={model.id}
                className={[
                  showSource ? styles.payloadReplacementModel : styles.payloadRuleModelRow,
                  protocolFirst && !showSource ? styles.payloadRuleModelRowProtocolFirst : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {protocolFirst ? (
                  <>
                    <Select
                      value={model.protocol ?? ''}
                      options={protocolOptions}
                      disabled={disabled}
                      ariaLabel={t('config_management.visual.payload_rules.provider_type')}
                      onChange={(nextValue) =>
                        updateModel(ruleIndex, modelIndex, {
                          protocol: (nextValue || undefined) as PayloadModelEntry['protocol'],
                        })
                      }
                    />
                    <ExpandableInput
                      placeholder={t('config_management.visual.payload_rules.model_name')}
                      ariaLabel={t('config_management.visual.payload_rules.model_name')}
                      value={model.name}
                      onChange={(nextValue) =>
                        updateModel(ruleIndex, modelIndex, { name: nextValue })
                      }
                      disabled={disabled}
                    />
                  </>
                ) : (
                  <>
                    <ExpandableInput
                      placeholder={t('config_management.visual.payload_rules.model_name')}
                      ariaLabel={t('config_management.visual.payload_rules.model_name')}
                      value={model.name}
                      onChange={(nextValue) =>
                        updateModel(ruleIndex, modelIndex, { name: nextValue })
                      }
                      disabled={disabled}
                    />
                    <Select
                      value={model.protocol ?? ''}
                      options={protocolOptions}
                      disabled={disabled}
                      ariaLabel={t('config_management.visual.payload_rules.provider_type')}
                      onChange={(nextValue) =>
                        updateModel(ruleIndex, modelIndex, {
                          protocol: (nextValue || undefined) as PayloadModelEntry['protocol'],
                        })
                      }
                    />
                  </>
                )}
                {showSource && (
                  <PayloadProtocolSelect source value={model.fromProtocol} disabled={disabled}
                    onChange={(fromProtocol) => updateModel(ruleIndex, modelIndex, { fromProtocol })} />
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className={styles.payloadRowActionButton}
                  onClick={() => removeModel(ruleIndex, modelIndex)}
                  disabled={disabled}
                >
                  {t('config_management.visual.common.delete')}
                </Button>
              </div>
            ))}
            <div className={styles.actionRow}>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => addModel(ruleIndex)}
                disabled={disabled}
              >
                {t('config_management.visual.payload_rules.add_model')}
              </Button>
            </div>
          </div>

          <div className={styles.blockStack}>
            <div className={styles.blockLabel}>
              {t('config_management.visual.payload_rules.params')}
            </div>
            {(rule.params.length ? rule.params : []).map((param, paramIndex) => {
              const paramError = getParamErrorMessage(param);

              return (
                <div key={param.id} className={styles.payloadRuleParamGroup}>
                  <div className={styles.payloadRuleParamRow}>
                    <ExpandableInput
                      placeholder={t('config_management.visual.payload_rules.json_path')}
                      ariaLabel={t('config_management.visual.payload_rules.json_path')}
                      value={param.path}
                      onChange={(nextValue) =>
                        updateParam(ruleIndex, paramIndex, { path: nextValue })
                      }
                      disabled={disabled}
                    />
                    {rawJsonValues ? null : (
                      <Select
                        value={param.valueType}
                        options={payloadValueTypeOptions}
                        disabled={disabled}
                        ariaLabel={t('config_management.visual.payload_rules.param_type')}
                        onChange={(nextValue) =>
                          updateParam(ruleIndex, paramIndex, {
                            valueType: nextValue as PayloadParamValueType,
                            value:
                              nextValue === 'boolean'
                                ? 'true'
                                : nextValue === 'json' && param.value.trim() === ''
                                  ? '{}'
                                  : param.value,
                          })
                        }
                      />
                    )}
                    {renderParamValueEditor(ruleIndex, paramIndex, param)}
                    <Button
                      variant="ghost"
                      size="sm"
                      className={styles.payloadRowActionButton}
                      onClick={() => removeParam(ruleIndex, paramIndex)}
                      disabled={disabled}
                    >
                      {t('config_management.visual.common.delete')}
                    </Button>
                  </div>
                  {paramError && (
                    <div className={`error-box ${styles.payloadParamError}`}>{paramError}</div>
                  )}
                </div>
              );
            })}
            <div className={styles.actionRow}>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => addParam(ruleIndex)}
                disabled={disabled}
              >
                {t('config_management.visual.payload_rules.add_param')}
              </Button>
            </div>
          </div>
        </ConfigTableRow>
      ))}
      </ConfigTable>}

      {rules.length === 0 && (
        <div className={styles.emptyState}>
          {t('config_management.visual.payload_rules.no_rules')}
        </div>
      )}

      <div className={styles.actionRow}>
        <Button variant="secondary" size="sm" onClick={addRule} disabled={disabled}>
          {t('config_management.visual.payload_rules.add_rule')}
        </Button>
      </div>
    </div>
  );
});

export const PayloadFilterRulesEditor = memo(function PayloadFilterRulesEditor({
  value,
  disabled,
  onChange,
}: {
  value: PayloadFilterRule[];
  disabled?: boolean;
  onChange: (next: PayloadFilterRule[]) => void;
}) {
  const { t } = useTranslation();
  const rules = value;
  const showSource = useConfigStore((state) => state.config?.raw?.['payload-replace-supported'] === true);
  const protocolOptions = useMemo(() => buildProtocolOptions(t, rules), [rules, t]);

  const addRule = () => onChange([...rules, { id: makeClientId(), models: [], params: [] }]);
  const removeRule = (ruleIndex: number) => onChange(rules.filter((_, i) => i !== ruleIndex));

  const updateRule = (ruleIndex: number, patch: Partial<PayloadFilterRule>) =>
    onChange(rules.map((rule, i) => (i === ruleIndex ? { ...rule, ...patch } : rule)));

  const addModel = (ruleIndex: number) => {
    const rule = rules[ruleIndex];
    const nextModel: PayloadModelEntry = { id: makeClientId(), name: '', protocol: undefined };
    updateRule(ruleIndex, { models: [...rule.models, nextModel] });
  };

  const removeModel = (ruleIndex: number, modelIndex: number) => {
    const rule = rules[ruleIndex];
    updateRule(ruleIndex, { models: rule.models.filter((_, i) => i !== modelIndex) });
  };

  const updateModel = (
    ruleIndex: number,
    modelIndex: number,
    patch: Partial<PayloadModelEntry>
  ) => {
    const rule = rules[ruleIndex];
    updateRule(ruleIndex, {
      models: rule.models.map((m, i) => (i === modelIndex ? { ...m, ...patch } : m)),
    });
  };

  return (
    <div className={styles.blockStack}>
      {rules.length > 0 && <ConfigTable numbered label={t('config_management.visual.payload_rules.rule')} columns={[
        t('config_management.visual.common.rule_column'), t('config_management.visual.payload_rules.models'),
        t('config_management.visual.payload_rules.remove_params'), t('config_management.visual.common.actions'),
      ]}>
      {rules.map((rule, ruleIndex) => (
        <ConfigTableRow key={rule.id} title={`${t('config_management.visual.payload_rules.rule')} ${ruleIndex + 1}`}
          initialExpanded={!rule.models.length || !rule.params.length}
          labels={[t('config_management.visual.common.rule_column'), t('config_management.visual.payload_rules.models'), t('config_management.visual.payload_rules.remove_params')]}
          cells={[
            <strong>#{ruleIndex + 1}</strong>,
            <ConfigSummary entries={rule.models.map((model) => [model.protocol || '*', model.name])} />,
            <ConfigSummary entries={[[t('config_management.visual.payload_rules.remove_params'), rule.params.join(', ')]]} />,
          ]}
          actions={<Button type="button" variant="ghost" size="sm" onClick={() => removeRule(ruleIndex)} disabled={disabled}>
            {t('config_management.visual.common.delete')}
          </Button>}
        >

          <div className={styles.blockStack}>
            <div className={styles.blockLabel}>
              {t('config_management.visual.payload_rules.models')}
            </div>
            {rule.models.map((model, modelIndex) => (
              <div key={model.id} className={showSource ? styles.payloadReplacementModel : styles.payloadFilterModelRow}>
                <ExpandableInput
                  placeholder={t('config_management.visual.payload_rules.model_name')}
                  ariaLabel={t('config_management.visual.payload_rules.model_name')}
                  value={model.name}
                  onChange={(nextValue) => updateModel(ruleIndex, modelIndex, { name: nextValue })}
                  disabled={disabled}
                />
                <Select
                  value={model.protocol ?? ''}
                  options={protocolOptions}
                  disabled={disabled}
                  ariaLabel={t('config_management.visual.payload_rules.provider_type')}
                  onChange={(nextValue) =>
                    updateModel(ruleIndex, modelIndex, {
                      protocol: (nextValue || undefined) as PayloadModelEntry['protocol'],
                    })
                  }
                />
                {showSource && (
                  <PayloadProtocolSelect source value={model.fromProtocol} disabled={disabled}
                    onChange={(fromProtocol) => updateModel(ruleIndex, modelIndex, { fromProtocol })} />
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className={styles.payloadRowActionButton}
                  onClick={() => removeModel(ruleIndex, modelIndex)}
                  disabled={disabled}
                >
                  {t('config_management.visual.common.delete')}
                </Button>
              </div>
            ))}
            <div className={styles.actionRow}>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => addModel(ruleIndex)}
                disabled={disabled}
              >
                {t('config_management.visual.payload_rules.add_model')}
              </Button>
            </div>
          </div>

          <div className={styles.blockStack}>
            <div className={styles.blockLabel}>
              {t('config_management.visual.payload_rules.remove_params')}
            </div>
            <StringListEditor
              value={rule.params}
              disabled={disabled}
              placeholder={t('config_management.visual.payload_rules.json_path_filter')}
              inputAriaLabel={t('config_management.visual.payload_rules.json_path_filter')}
              onChange={(params) => updateRule(ruleIndex, { params })}
            />
          </div>
        </ConfigTableRow>
      ))}
      </ConfigTable>}

      {rules.length === 0 && (
        <div className={styles.emptyState}>
          {t('config_management.visual.payload_rules.no_rules')}
        </div>
      )}

      <div className={styles.actionRow}>
        <Button variant="secondary" size="sm" onClick={addRule} disabled={disabled}>
          {t('config_management.visual.payload_rules.add_rule')}
        </Button>
      </div>
    </div>
  );
});
