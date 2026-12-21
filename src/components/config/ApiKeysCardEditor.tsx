import { memo, useCallback, useEffect, useId, useMemo, useState, type ContextType } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { KeyGroupSession, KeyUpdateInterrupted } from '@/components/config/KeyGroupSession';
import { KeyAdmissionEditor } from '@/features/traffic/KeyAdmissionEditor';
import { TrafficSummary } from '@/features/traffic/TrafficSummary';
import { apiKeysApi } from '@/services/api/apiKeys';
import { useNotificationStore } from '@/stores';
import type { ClientApiKeyGroup } from '@/types/config';
import { makeClientId } from '@/types/visualConfig';
import { normalizeApiKeyName } from '@/utils/apiKeyGroups';
import { copyToClipboard } from '@/utils/clipboard';
import { isValidApiKeyCharset } from '@/utils/validation';
import { ApiKeyAccessFields } from './ApiKeyAccessFields';
import { ApiKeyDialog, ApiKeyList, ApiKeyRow } from './ApiKeyEditorViews';
import type { ApiKeyPriorityField } from './ApiKeyPriorityFields';
import { apiKeyStateValue, useApiKeyRows } from './useApiKeyRows';

type ApiKeysCardEditorProps = {
  value: string;
  names?: Record<string, string>;
  savedValue?: string;
  disabled?: boolean;
  active?: boolean;
  onChange: (nextValue: string, nextNames?: Record<string, string>) => void;
};

type Feedback = {
  t: TFunction;
  showNotification: ReturnType<typeof useNotificationStore.getState>['showNotification'];
};

function useKeyGroupSnapshot(savedValue: string) {
  const [namesSupported, setNamesSupported] = useState(false);
  const [serverKeys, setServerKeys] = useState<Set<string>>(new Set());
  const [lastUsed, setLastUsed] = useState<Record<string, string>>();
  const [priorityGroups, setPriorityGroups] = useState<Record<string, ClientApiKeyGroup>>({});
  const [targetingSupported, setTargetingSupported] = useState(false);
  const [targetOptionsSupported, setTargetOptionsSupported] = useState(false);
  const [guardOptionsSupported, setGuardOptionsSupported] = useState(false);
  const [admissionSupported, setAdmissionSupported] = useState(false);
  const [keyIds, setKeyIds] = useState<Record<string, string>>({});
  const [availablePriorities, setAvailablePriorities] = useState<number[]>();
  const [providerGroups, setProviderGroups] = useState<Record<string, string[]>>({});
  const [providerGroupsLoading, setProviderGroupsLoading] = useState(false);
  const [providerGroupsLoaded, setProviderGroupsLoaded] = useState(false);
  const [providerGroupsLoadedFor, setProviderGroupsLoadedFor] = useState<string | null>(null);
  const [providerGroupsUnsupported, setProviderGroupsUnsupported] = useState(false);
  const [providerGroupsError, setProviderGroupsError] = useState('');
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

  return {
    serverKeys,
    keyIds,
    lastUsed,
    namesSupported,
    admissionSupported,
    targetingSupported,
    targetOptionsSupported,
    guardOptionsSupported,
    availablePriorities,
    priorityGroups,
    setPriorityGroups,
    providerGroups,
    setProviderGroups,
    providerGroupsLoading,
    providerGroupsLoaded,
    providerGroupsLoadedFor,
    providerGroupsUnsupported,
    providerGroupsError,
    loadProviderGroups,
  };
}

type GroupSnapshot = ReturnType<typeof useKeyGroupSnapshot>;

function useGroupEdits(
  {
    providerGroupsLoading,
    providerGroups,
    setProviderGroups,
    serverKeys,
    targetingSupported,
    targetOptionsSupported,
    availablePriorities,
    setPriorityGroups,
  }: GroupSnapshot,
  updates: ContextType<typeof KeyGroupSession>['updates'],
  { t, showNotification }: Feedback
) {
  const [providerGroupUpdating, setProviderGroupUpdating] = useState<string | null>(null);
  const applyGroup = (apiKey: string, change: Partial<ClientApiKeyGroup>) => {
    setPriorityGroups((previous) => ({
      ...previous,
      [apiKey]: { ...(apiKeyStateValue(previous, apiKey) ?? { apiKey, providers: [] }), ...change },
    }));
  };

  const handleProviderToggle = async (apiKey: string, provider: string, checked: boolean) => {
    if (providerGroupsLoading || providerGroupUpdating || !serverKeys.has(apiKey)) return;
    const current = apiKeyStateValue(providerGroups, apiKey) ?? [];
    const next = checked
      ? Array.from(new Set([...current, provider]))
      : current.filter((entry) => entry !== provider);

    setProviderGroupUpdating(apiKey);
    try {
      await updates.updateGroup(apiKey, next);
      setProviderGroups((previous) => ({ ...previous, [apiKey]: next }));
      showNotification(t('config_management.visual.api_keys.provider_saved'), 'success');
    } catch (error: unknown) {
      if (error instanceof KeyUpdateInterrupted) return;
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
    if (
      providerGroupsLoading ||
      providerGroupUpdating ||
      !serverKeys.has(apiKey) ||
      !targetingSupported
    )
      return;
    setProviderGroupUpdating(apiKey);
    try {
      await updates.updateCredentialTargeting(apiKey, enabled);
      applyGroup(apiKey, { allowCredentialTargeting: enabled });
    } catch (error) {
      if (error instanceof KeyUpdateInterrupted) return;
      showNotification(
        error instanceof Error ? error.message : t('credential_target.failed'),
        'error'
      );
    } finally {
      setProviderGroupUpdating(null);
    }
  };

  const handleTargetOptionChange = async (
    apiKey: string,
    field:
      | 'credentialTargetRespectStatePolicy'
      | 'credentialTargetRespectRequestLimit'
      | 'credentialTargetResponseModelRewrite'
      | 'credentialTargetResponseGuard',
    enabled: boolean
  ) => {
    if (
      providerGroupsLoading ||
      providerGroupUpdating ||
      !serverKeys.has(apiKey) ||
      !targetOptionsSupported
    )
      return;
    setProviderGroupUpdating(apiKey);
    try {
      await updates.updateCredentialTargetOption(apiKey, field, enabled);
      applyGroup(apiKey, { [field]: enabled });
    } catch (error) {
      if (error instanceof KeyUpdateInterrupted) return;
      showNotification(
        error instanceof Error ? error.message : t('credential_target.failed'),
        'error'
      );
    } finally {
      setProviderGroupUpdating(null);
    }
  };

  const handlePriorityChange = async (
    apiKey: string,
    field: ApiKeyPriorityField,
    values: number[]
  ) => {
    if (
      providerGroupsLoading ||
      providerGroupUpdating ||
      availablePriorities === undefined ||
      !serverKeys.has(apiKey)
    )
      return false;
    setProviderGroupUpdating(apiKey);
    try {
      await updates.updatePriorities(apiKey, field, values);
      applyGroup(apiKey, { [field]: values });
      showNotification(t('config_management.visual.api_keys.priority_saved'), 'success');
      return true;
    } catch (error: unknown) {
      if (error instanceof KeyUpdateInterrupted) return false;
      showNotification(
        t('config_management.visual.api_keys.priority_save_failed', {
          message: error instanceof Error ? error.message : '',
        }),
        'error'
      );
      return false;
    } finally {
      setProviderGroupUpdating(null);
    }
  };

  return {
    providerGroupUpdating,
    applyGroup,
    handleProviderToggle,
    handleTargetingChange,
    handleTargetOptionChange,
    handlePriorityChange,
  };
}

function useKeyForm(
  apiKeys: string[],
  {
    currentNames,
    nameForKey,
    list,
  }: Pick<ReturnType<typeof useApiKeyRows>, 'currentNames' | 'nameForKey' | 'list'>,
  onChange: ApiKeysCardEditorProps['onChange'],
  { t, showNotification }: Feedback
) {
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
  const [modalOpen, setModalOpen] = useState(false);
  const [editingApiKeyId, setEditingApiKeyId] = useState<string | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [inputName, setInputName] = useState('');
  const [nameError, setNameError] = useState('');
  const [formError, setFormError] = useState('');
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

  const updateApiKeys = (nextKeys: string[], nextNames = currentNames) => {
    const kept = new Set(nextKeys);
    const retained = Object.fromEntries(
      Object.entries(nextNames).filter(([key, name]) => kept.has(key) && name)
    );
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
    if (editingApiKeyId !== null && editingIndex === -1) {
      setFormError(t('key_workspace.conflict'));
      return;
    }
    if (apiKeys[editingIndex] !== trimmed && apiKeys.includes(trimmed)) {
      setFormError(t('key_workspace.duplicate'));
      return;
    }
    const nextKeys =
      editingApiKeyId === null
        ? [...apiKeys, trimmed]
        : apiKeys.map((key, idx) => (idx === editingIndex ? trimmed : key));
    if (editingApiKeyId === null) {
      setApiKeyIds([...renderApiKeyIds, makeClientId()]);
    }
    if (editingApiKeyId === null || list.query || list.filterDrafts)
      list.reveal(editingIndex < 0 ? nextKeys.length - 1 : editingIndex);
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

  return {
    renderApiKeyIds,
    openAddModal,
    openEditModal,
    handleDelete,
    handleCopy,
    form: {
      apiKeyInputId,
      modalOpen,
      editing: editingApiKeyId !== null,
      inputName,
      inputValue,
      nameError,
      formError,
      onNameChange: (value: string) => {
        setInputName(value);
        setNameError('');
      },
      setInputValue,
      closeModal,
      handleSave,
      handleGenerate,
    },
  };
}

export const ApiKeysCardEditor = memo(function ApiKeysCardEditor({
  value,
  names,
  savedValue = value,
  disabled,
  active = true,
  onChange,
}: ApiKeysCardEditorProps) {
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

  const snapshot = useKeyGroupSnapshot(savedValue);
  const {
    keyIds,
    serverKeys,
    namesSupported,
    admissionSupported,
    targetingSupported,
    targetOptionsSupported,
    guardOptionsSupported,
    availablePriorities,
    providerGroupsLoading,
    providerGroupsLoaded,
    providerGroupsLoadedFor,
    providerGroupsUnsupported,
    providerGroupsError,
    loadProviderGroups,
  } = snapshot;
  const rows = useApiKeyRows(apiKeys, names, active, snapshot, t);
  const { list, describeRow, providerOptions, traffic, updates, conflict } = rows;

  useEffect(() => {
    if (
      !active ||
      (disabled && !savedValue.trim()) ||
      providerGroupsLoadedFor === savedValue ||
      providerGroupsLoading
    )
      return;
    void loadProviderGroups();
  }, [
    active,
    disabled,
    loadProviderGroups,
    providerGroupsLoadedFor,
    providerGroupsLoading,
    savedValue,
  ]);

  const feedback = { t, showNotification };
  const { renderApiKeyIds, openAddModal, openEditModal, handleDelete, handleCopy, form } =
    useKeyForm(apiKeys, rows, onChange, feedback);
  const {
    providerGroupUpdating,
    applyGroup,
    handleProviderToggle,
    handleTargetingChange,
    handleTargetOptionChange,
    handlePriorityChange,
  } = useGroupEdits(snapshot, updates, feedback);
  const { top, query, setQuery, showDrafts, filterDrafts, total, page, pages, changePage } = list;

  return (
    <div className="form-group" style={{ marginBottom: 0 }}>
      <ApiKeyList
        count={apiKeys.length}
        pendingCount={list.drafts.size}
        toolbarRef={top}
        list={{ query, setQuery, showDrafts, filterDrafts, total, page, pages, changePage }}
        disabled={disabled}
        providerGroupsLoading={providerGroupsLoading}
        updating={providerGroupUpdating !== null}
        loadProviderGroups={loadProviderGroups}
        openAddModal={openAddModal}
      >
        {list.mountedIndexes.map((index) => {
          const key = apiKeys[index];
          const { keyProviders, keyPriorities, summary } = describeRow(index);
          return (
            <ApiKeyRow
              key={renderApiKeyIds[index] ?? `${key}-${index}`}
              t={t}
              disabled={disabled}
              summary={summary}
              traffic={
                traffic.visible && (
                  <TrafficSummary
                    value={traffic.items[keyIds[key]]}
                    stale={traffic.stale}
                    unsupported={traffic.unsupported}
                  />
                )
              }
              actions={{
                copy: () => handleCopy(key),
                edit: () => openEditModal(renderApiKeyIds[index] ?? ''),
                remove: () => handleDelete(renderApiKeyIds[index] ?? ''),
              }}
            >
              {providerGroupsLoading && !providerGroupsLoaded ? (
                <div className="hint">
                  {t('config_management.visual.api_keys.provider_loading')}
                </div>
              ) : providerGroupsUnsupported ? (
                <div className="hint">
                  {t('config_management.visual.api_keys.provider_unsupported')}
                </div>
              ) : providerGroupsError ? (
                <div className="error-box">
                  {t('config_management.visual.api_keys.provider_load_failed', {
                    message: providerGroupsError,
                  })}
                </div>
              ) : !serverKeys.has(key) ? (
                <div className="hint">
                  {t('config_management.visual.api_keys.provider_save_key_first')}
                </div>
              ) : (
                <>
                  {admissionSupported && (
                    <KeyAdmissionEditor
                      key={JSON.stringify([
                        key,
                        keyPriorities?.rpmLimit,
                        keyPriorities?.concurrencyLimit,
                        keyPriorities?.queue,
                      ])}
                      onDraftChange={list.markDraft}
                      apiKey={key}
                      value={keyPriorities}
                      disabled={disabled || providerGroupsLoading}
                      onSaved={(limits) => applyGroup(key, limits)}
                    />
                  )}
                  <ApiKeyAccessFields
                    providers={keyProviders}
                    options={providerOptions}
                    group={keyPriorities}
                    priorities={availablePriorities}
                    targeting={targetingSupported}
                    targetOptions={targetOptionsSupported}
                    guard={guardOptionsSupported}
                    disabled={
                      !!disabled ||
                      !!conflict ||
                      providerGroupsLoading ||
                      providerGroupUpdating !== null
                    }
                    onProvider={(provider, checked) =>
                      void handleProviderToggle(key, provider, checked)
                    }
                    onPriority={(field, values) => handlePriorityChange(key, field, values)}
                    onTargeting={(enabled) => void handleTargetingChange(key, enabled)}
                    onOption={(field, enabled) =>
                      void handleTargetOptionChange(key, field, enabled)
                    }
                  />
                </>
              )}
            </ApiKeyRow>
          );
        })}
      </ApiKeyList>
      <ApiKeyDialog
        form={form}
        namesSupported={namesSupported}
        disabled={disabled}
        providerGroupsLoading={providerGroupsLoading}
      />
    </div>
  );
});
