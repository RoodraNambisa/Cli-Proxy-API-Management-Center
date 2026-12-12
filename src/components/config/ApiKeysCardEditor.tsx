import { KeyAdmissionEditor } from '@/features/traffic/KeyAdmissionEditor';
import { TrafficSummary } from '@/features/traffic/TrafficSummary';
import { KeyGroupSession, KeyUpdateInterrupted } from '@/features/config/keyGroupSession';
import { useTrafficBatch } from '@/features/traffic/useTraffic';
import { memo, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { IconCopy, IconEdit, IconRefreshCw, IconTrash2 } from '@/components/ui/icons';
import { useNotificationStore } from '@/stores';
import styles from './VisualConfigEditor.module.scss';
import { copyToClipboard } from '@/utils/clipboard';
import { makeClientId } from '@/types/visualConfig';
import { formatDateTime, maskApiKey } from '@/utils/format';
import { isValidApiKeyCharset } from '@/utils/validation';
import { apiKeysApi } from '@/services/api/apiKeys';
import { useChannelProviders } from '@/hooks/useChannelProviders';
import { type ApiKeyPriorityField } from './ApiKeyPriorityFields';
import type { ClientApiKeyGroup } from '@/types/config';
import { API_KEY_NAME_LIMIT, normalizeApiKeyName } from '@/utils/apiKeyGroups';
import { useApiKeyPage } from './useApiKeyPage';
import keyStyles from './ApiKeysCardEditor.module.scss';
import { ConfigTable, ConfigTableRow, ConfigSummary } from './ConfigTable';
import { ApiKeyAccessFields } from './ApiKeyAccessFields';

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
  const currentNames = useMemo(
    () =>
      names ??
      Object.fromEntries(
        Object.values(priorityGroups)
          .filter((group) => group.name)
          .map((group) => [group.apiKey, group.name!])
      ),
    [names, priorityGroups]
  );
  const nameForKey = (key: string) => apiKeyStateValue(currentNames, key) ?? '';
  const list = useApiKeyPage(apiKeys, currentNames);
  const { setPending, updates, conflict } = useContext(KeyGroupSession);
  useEffect(() => {
    setPending?.(list.drafts.size);
  }, [setPending, list.drafts.size]);
  const traffic = useTrafficBatch(
    'api-keys',
    list.visibleIndexes.flatMap((index) => {
      const id = apiKeyStateValue(keyIds, apiKeys[index]);
      return id ? [id] : [];
    }),
    active && admissionSupported
  );
  const [availablePriorities, setAvailablePriorities] = useState<number[]>();
  const [providerGroups, setProviderGroups] = useState<Record<string, string[]>>({});
  const [providerGroupsLoading, setProviderGroupsLoading] = useState(false);
  const [providerGroupsLoaded, setProviderGroupsLoaded] = useState(false);
  const [providerGroupsLoadedFor, setProviderGroupsLoadedFor] = useState<string | null>(null);
  const [providerGroupsUnsupported, setProviderGroupsUnsupported] = useState(false);
  const [providerGroupsError, setProviderGroupsError] = useState('');
  const [providerGroupUpdating, setProviderGroupUpdating] = useState<string | null>(null);

  const { runtime: baseProviderOptions } = useChannelProviders();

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

  return (
    <div className="form-group" style={{ marginBottom: 0 }}>
      <div ref={list.top} className={keyStyles.toolbar}>
        {(apiKeys.length > 1 || list.query) && (
          <input
            className="input"
            type="search"
            autoComplete="off"
            value={list.query}
            data-settings-default-focus=""
            aria-label={t('key_workspace.find')}
            placeholder={t('key_workspace.find')}
            onChange={(e) => list.setQuery(e.target.value)}
          />
        )}
        <div className={styles.apiKeyHeaderActions}>
          {list.drafts.size > 0 && (
            <Button
              variant={list.filterDrafts ? 'primary' : 'secondary'}
              size="sm"
              type="button"
              aria-pressed={list.filterDrafts}
              onClick={list.showDrafts}
            >
              {t('key_workspace.pending', { count: list.drafts.size })}
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadProviderGroups()}
            loading={providerGroupsLoading}
            disabled={
              disabled ||
              list.drafts.size > 0 ||
              providerGroupsLoading ||
              providerGroupUpdating !== null
            }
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

      {list.query && list.total === 0 && (
        <div role="status" className={styles.emptyState}>
          {t('key_workspace.none')}
        </div>
      )}
      {apiKeys.length === 0 ? (
        <div className={styles.emptyState}>{t('config_management.visual.api_keys.empty')}</div>
      ) : (
        <div className={keyStyles.table} hidden={list.total === 0}>
          <ConfigTable
            label={t('config_management.visual.api_keys.label')}
            columns={[
              t('config_management.visual.api_keys.name_key_column'),
              t('config_management.visual.api_keys.provider_column'),
              t('key_workspace.limits'),
              t('config_management.visual.api_keys.last_used'),
              t('config_management.visual.common.actions'),
            ]}
          >
            {list.mountedIndexes.map((index) => {
              const key = apiKeys[index];
              const keyLastUsed = apiKeyStateValue(lastUsed, key);
              const keyProviders = apiKeyStateValue(providerGroups, key) ?? [];
              const keyPriorities = apiKeyStateValue(priorityGroups, key);
              const title =
                nameForKey(key) ||
                `${t('config_management.visual.api_keys.input_label')} #${index + 1}`;
              const restrictionsKnown =
                providerGroupsLoaded &&
                !providerGroupsError &&
                !providerGroupsUnsupported &&
                serverKeys.has(key);
              const providers =
                keyProviders.length === 0
                  ? t('config_management.visual.api_keys.provider_unrestricted')
                  : keyProviders
                      .map(
                        (provider) =>
                          providerOptions.find((option) => option.value === provider)?.label ??
                          provider
                      )
                      .join(', ');
              return (
                <ConfigTableRow
                  key={renderApiKeyIds[index] ?? `${key}-${index}`}
                  title={title}
                  hidden={!list.visible.has(index)}
                  reveal={list.filterDrafts ? 1 : undefined}
                  labels={[
                    t('config_management.visual.api_keys.name_key_column'),
                    t('config_management.visual.api_keys.provider_column'),
                    t('key_workspace.limits'),
                    t('config_management.visual.api_keys.last_used'),
                  ]}
                  toggleLabel={t('config_management.visual.api_keys.restrictions')}
                  cells={[
                    <div>
                      <div className={keyStyles.name}>
                        <strong>{title}</strong>
                        <code>{maskApiKey(key)}</code>
                        {list.drafts.has(key) && (
                          <small className={keyStyles.pending}>
                            {t('config_management.status_dirty_short')}
                          </small>
                        )}
                      </div>
                      {traffic.visible && (
                        <TrafficSummary
                          value={traffic.items[keyIds[key]]}
                          stale={traffic.stale}
                          unsupported={traffic.unsupported}
                        />
                      )}
                    </div>,
                    <span title={restrictionsKnown ? providers : undefined}>
                      {restrictionsKnown ? providers : '—'}
                    </span>,
                    restrictionsKnown &&
                    (availablePriorities !== undefined || admissionSupported) ? (
                      <ConfigSummary
                        empty={t('config_management.visual.api_keys.provider_unrestricted')}
                        entries={[
                          [
                            t('config_management.visual.api_keys.priority_allowed'),
                            keyPriorities?.allowedPriorities?.join(', '),
                          ],
                          [
                            t('config_management.visual.api_keys.priority_excluded'),
                            keyPriorities?.excludedPriorities?.join(', '),
                          ],
                          [
                            t('traffic.concurrency_limit'),
                            admissionSupported && (keyPriorities?.concurrencyLimit ?? 0) > 0
                              ? String(keyPriorities?.concurrencyLimit)
                              : undefined,
                          ],
                          [
                            'RPM',
                            admissionSupported && (keyPriorities?.rpmLimit ?? 0) > 0
                              ? String(keyPriorities?.rpmLimit)
                              : undefined,
                          ],
                        ]}
                      />
                    ) : (
                      '—'
                    ),
                    <span title={t('config_management.visual.api_keys.last_used_hint')}>
                      {keyLastUsed ? (
                        <time dateTime={keyLastUsed}>{formatDateTime(keyLastUsed)}</time>
                      ) : (
                        t(
                          `config_management.visual.api_keys.${lastUsed ? 'last_used_never' : 'last_used_unavailable'}`
                        )
                      )}
                    </span>,
                  ]}
                  actions={
                    <>
                      <Button
                        className={keyStyles.iconAction}
                        variant="ghost"
                        size="sm"
                        onClick={() => handleCopy(key)}
                        disabled={disabled}
                        title={t('common.copy')}
                        aria-label={t('common.copy')}
                      >
                        <IconCopy size={15} />
                      </Button>
                      <Button
                        className={keyStyles.iconAction}
                        variant="ghost"
                        size="sm"
                        onClick={() => openEditModal(renderApiKeyIds[index] ?? '')}
                        disabled={disabled || list.drafts.has(key)}
                        title={t('config_management.visual.common.edit')}
                        aria-label={t('config_management.visual.common.edit')}
                      >
                        <IconEdit size={15} />
                      </Button>
                      <Button
                        className={`${keyStyles.iconAction} ${styles.destructiveAction}`}
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDelete(renderApiKeyIds[index] ?? '')}
                        disabled={disabled || list.drafts.has(key)}
                        title={t('config_management.visual.common.delete')}
                        aria-label={t('config_management.visual.common.delete')}
                      >
                        <IconTrash2 size={15} />
                      </Button>
                    </>
                  }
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
                </ConfigTableRow>
              );
            })}
          </ConfigTable>
          {list.pages > 1 && (
            <div className={keyStyles.pages}>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={list.page === 1}
                onClick={() => list.changePage(list.page - 1)}
              >
                {t('auth_files.pagination_prev')}
              </Button>
              <span role="status">
                {t('key_workspace.page', {
                  current: list.page,
                  total: list.pages,
                  count: list.total,
                })}
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={list.page >= list.pages}
                onClick={() => list.changePage(list.page + 1)}
              >
                {t('auth_files.pagination_next')}
              </Button>
            </div>
          )}
        </div>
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
          <label htmlFor={`${apiKeyInputId}-name`}>
            {t('config_management.visual.api_keys.name_label')}
          </label>
          <input
            id={`${apiKeyInputId}-name`}
            className="input"
            value={inputName}
            placeholder={t('config_management.visual.api_keys.name_placeholder')}
            maxLength={API_KEY_NAME_LIMIT * 2}
            disabled={disabled || !namesSupported || providerGroupsLoading}
            onChange={(event) => {
              setInputName(event.target.value);
              setNameError('');
            }}
            aria-invalid={Boolean(nameError)}
            aria-describedby={`${apiKeyInputId}-name-hint`}
          />
          <div id={`${apiKeyInputId}-name-hint`} className="hint">
            {t(
              `config_management.visual.api_keys.${namesSupported ? 'name_hint' : 'name_unsupported'}`
            )}
          </div>
          {nameError && (
            <div className="error-box" role="alert">
              {nameError}
            </div>
          )}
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
