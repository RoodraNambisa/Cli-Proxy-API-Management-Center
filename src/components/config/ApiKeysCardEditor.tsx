import { memo, useId, useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { KeyAdmissionEditor } from '@/features/traffic/KeyAdmissionEditor';
import { TrafficSummary } from '@/features/traffic/TrafficSummary';
import { useNotificationStore } from '@/stores';
import { makeClientId } from '@/types/visualConfig';
import { normalizeApiKeyName } from '@/utils/apiKeyGroups';
import { copyToClipboard } from '@/utils/clipboard';
import { isValidApiKeyCharset } from '@/utils/validation';
import { ApiKeyAccessFields } from './ApiKeyAccessFields';
import { ApiKeyDialog, ApiKeyList, ApiKeyRow } from './ApiKeyEditorViews';
import { apiKeyStateValue } from './keyGroupState';
import { useGroupEdits } from './useGroupEdits';
import { useKeyGroupSnapshot } from './useKeyGroupSnapshot';
import { useApiKeyRows } from './useApiKeyRows';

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

  const snapshot = useKeyGroupSnapshot(savedValue, active && (!disabled || !!savedValue.trim()));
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
    providerGroupsUnsupported,
    providerGroupsError,
    loadProviderGroups,
  } = snapshot;
  const rows = useApiKeyRows(apiKeys, names, active, snapshot, t);
  const { list, describeRow, providerOptions, traffic, updates, conflict } = rows;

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
                    value={traffic.items[apiKeyStateValue(keyIds, key) ?? '']}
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
              ) : providerGroupsError !== undefined ? (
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
