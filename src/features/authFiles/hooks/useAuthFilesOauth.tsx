import { useCredentialActionScope } from './useAuthFilesList';
import { getStatusCode } from '@/services/api/authFiles/parse';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { authFilesApi } from '@/services/api';
import { useNotificationStore } from '@/stores';
import type { AuthFileItem, OAuthModelAliasEntry } from '@/types';
import type { AuthFileModelItem } from '@/features/authFiles/constants';
import { normalizeProviderKey } from '@/features/authFiles/constants';

type UnsupportedError = 'unsupported' | null;
type ViewMode = 'diagram' | 'list';

export type UseAuthFilesOauthResult = {
  excluded: Record<string, string[]>;
  excludedError: UnsupportedError;
  modelAlias: Record<string, OAuthModelAliasEntry[]>;
  modelAliasError: UnsupportedError;
  allProviderModels: Record<string, AuthFileModelItem[]>;
  providerList: string[];
  loadExcluded: () => Promise<void>;
  loadModelAlias: () => Promise<void>;
  deleteExcluded: (provider: string) => void;
  deleteModelAlias: (provider: string) => void;
  handleMappingUpdate: (provider: string, sourceModel: string, newAlias: string) => Promise<void>;
  handleDeleteLink: (provider: string, sourceModel: string, alias: string) => void;
  handleToggleFork: (
    provider: string,
    sourceModel: string,
    alias: string,
    fork: boolean
  ) => Promise<void>;
  handleRenameAlias: (oldAlias: string, newAlias: string) => Promise<void>;
  handleDeleteAlias: (aliasName: string) => void;
};

export type UseAuthFilesOauthOptions = {
  viewMode: ViewMode;
  files: AuthFileItem[];
};

export function useAuthFilesOauth(options: UseAuthFilesOauthOptions): UseAuthFilesOauthResult {
  const { viewMode, files } = options;
  const { t } = useTranslation();
  const { showNotification, showConfirmation } = useNotificationStore();

  const [excluded, setExcluded] = useState<Record<string, string[]>>({});
  const [excludedError, setExcludedError] = useState<UnsupportedError>(null);
  const [modelAlias, setModelAlias] = useState<Record<string, OAuthModelAliasEntry[]>>({});
  const [modelAliasError, setModelAliasError] = useState<UnsupportedError>(null);
  const [allProviderModels, setAllProviderModels] = useState<Record<string, AuthFileModelItem[]>>(
    {}
  );

  const isCurrent = useCredentialActionScope();
  const exclusionsRead = useRef(0);
  const aliasesRead = useRef(0);

  const excludedUnsupportedRef = useRef(false);
  const mappingsUnsupportedRef = useRef(false);

  const providerList = useMemo(() => {
    const providers = new Set<string>();

    Object.keys(modelAlias).forEach((provider) => {
      const key = provider.trim().toLowerCase();
      if (key) providers.add(key);
    });

    files.forEach((file) => {
      if (typeof file.type === 'string') {
        const key = file.type.trim().toLowerCase();
        if (key) providers.add(key);
      }
      if (typeof file.provider === 'string') {
        const key = file.provider.trim().toLowerCase();
        if (key) providers.add(key);
      }
    });
    return Array.from(providers);
  }, [files, modelAlias]);

  const hasAliases = Object.keys(modelAlias).length > 0;
  useEffect(() => {
    if (!isCurrent()) return;
    if (viewMode !== 'diagram' || !hasAliases) return;

    let cancelled = false;

    const loadAllModels = async () => {
      if (providerList.length === 0) {
        if (!cancelled) setAllProviderModels({});
        return;
      }

      const results = await Promise.all(
        providerList.map(async (provider) => {
          try {
            const models = await authFilesApi.getModelDefinitions(provider);
            return { provider, models };
          } catch {
            return { provider, models: [] as AuthFileModelItem[] };
          }
        })
      );

      if (cancelled || !isCurrent()) return;

      const nextModels: Record<string, AuthFileModelItem[]> = {};
      results.forEach(({ provider, models }) => {
        if (models.length > 0) {
          nextModels[provider] = models;
        }
      });

      setAllProviderModels(nextModels);
    };

    void loadAllModels();

    return () => {
      cancelled = true;
    };
  }, [hasAliases, providerList, viewMode, isCurrent]);

  const loadExcluded = useCallback(async () => {
    if (!isCurrent()) return;
    const ticket = ++exclusionsRead.current;
    const latest = () => isCurrent() && ticket === exclusionsRead.current;
    try {
      const res = await authFilesApi.getOauthExcludedModels();
      if (!latest()) return;
      excludedUnsupportedRef.current = false;
      setExcluded(res || {});
      setExcludedError(null);
    } catch (err: unknown) {
      if (!latest()) return;
      const status = getStatusCode(err);
      if (status === 404) {
        setExcluded({});
        setExcludedError('unsupported');
        if (!excludedUnsupportedRef.current) {
          excludedUnsupportedRef.current = true;
          showNotification(t('oauth_excluded.upgrade_required'), 'warning');
        }
        return;
      }
      // Keep the last known settings on a transient read failure.
    }
  }, [showNotification, t, isCurrent]);

  const loadModelAlias = useCallback(async () => {
    if (!isCurrent()) return;
    const ticket = ++aliasesRead.current;
    const latest = () => isCurrent() && ticket === aliasesRead.current;
    try {
      const res = await authFilesApi.getOauthModelAlias();
      if (!latest()) return;
      mappingsUnsupportedRef.current = false;
      setModelAlias(res || {});
      setModelAliasError(null);
    } catch (err: unknown) {
      if (!latest()) return;
      const status = getStatusCode(err);
      if (status === 404) {
        setModelAlias({});
        setModelAliasError('unsupported');
        if (!mappingsUnsupportedRef.current) {
          mappingsUnsupportedRef.current = true;
          showNotification(t('oauth_model_alias.upgrade_required'), 'warning');
        }
        return;
      }
      // Keep the last known settings on a transient read failure.
    }
  }, [showNotification, t, isCurrent]);

  const deleteExcluded = useCallback(
    (provider: string) => {
      const providerLabel = provider.trim() || provider;
      showConfirmation({
        title: t('oauth_excluded.delete_title', { defaultValue: 'Delete Exclusion' }),
        message: t('oauth_excluded.delete_confirm', { provider: providerLabel }),
        variant: 'danger',
        confirmText: t('common.confirm'),
        onConfirm: async () => {
          const providerKey = normalizeProviderKey(provider);
          if (!providerKey) {
            showNotification(t('oauth_excluded.provider_required'), 'error');
            return;
          }

          if (!isCurrent()) return;
          try {
            try {
              await authFilesApi.deleteOauthExcludedEntry(providerKey);
            } catch (error) {
              // Old servers may have only the full-map endpoint. Never turn
              // transient, authorization or conflict errors into a full write.
              if (!isCurrent()) return;
              if (![404, 405, 501].includes(getStatusCode(error) ?? 0)) throw error;
              const current = await authFilesApi.getOauthExcludedModels();
              if (!isCurrent()) return;
              const entries = Object.entries(current);
              const keep = entries.filter(([key]) => normalizeProviderKey(key) !== providerKey);
              if (keep.length !== entries.length)
                await authFilesApi.replaceOauthExcludedModels(Object.fromEntries(keep));
            }
            await loadExcluded();
            if (isCurrent()) showNotification(t('oauth_excluded.delete_success'), 'success');
          } catch (error) {
            if (isCurrent())
              showNotification(
                t('oauth_excluded.delete_failed') + ': ' + errorMessage(error),
                'error'
              );
          }
        },
      });
    },
    [loadExcluded, showConfirmation, showNotification, t, isCurrent]
  );

  const deleteModelAlias = useCallback(
    (provider: string) => {
      showConfirmation({
        title: t('oauth_model_alias.delete_title', { defaultValue: 'Delete Mappings' }),
        message: t('oauth_model_alias.delete_confirm', { provider }),
        variant: 'danger',
        confirmText: t('common.confirm'),
        onConfirm: async () => {
          try {
            if (!isCurrent()) return;
            await authFilesApi.deleteOauthModelAlias(provider);
            await loadModelAlias();
            if (isCurrent()) showNotification(t('oauth_model_alias.delete_success'), 'success');
          } catch (err: unknown) {
            if (!isCurrent()) return;
            const errorMessage = err instanceof Error ? err.message : '';
            showNotification(`${t('oauth_model_alias.delete_failed')}: ${errorMessage}`, 'error');
          }
        },
      });
    },
    [loadModelAlias, showConfirmation, showNotification, t, isCurrent]
  );

  const aliasActions = useAliasActions(
    modelAlias,
    loadModelAlias,
    t,
    showNotification,
    showConfirmation,
    isCurrent
  );

  return {
    excluded,
    excludedError,
    modelAlias,
    modelAliasError,
    allProviderModels,
    providerList,
    loadExcluded,
    loadModelAlias,
    deleteExcluded,
    deleteModelAlias,
    ...aliasActions,
  };
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error ?? '');
const matchKey = (value: string) => value.trim().toLowerCase();
type MappingChange = { provider: string; mappings: OAuthModelAliasEntry[] };

function useAliasActions(
  modelAlias: UseAuthFilesOauthResult['modelAlias'],
  loadModelAlias: UseAuthFilesOauthResult['loadModelAlias'],
  t: ReturnType<typeof useTranslation>['t'],
  showNotification: ReturnType<typeof useNotificationStore.getState>['showNotification'],
  showConfirmation: ReturnType<typeof useNotificationStore.getState>['showConfirmation'],
  isCurrent: () => boolean
) {
  const commit = useCallback(
    async (changes: MappingChange[], action: 'delete' | 'save' = 'save') => {
      if (!changes.length || !isCurrent()) return;
      const results = await Promise.allSettled(
        changes.map(async ({ provider, mappings }) => {
          if (mappings.length) await authFilesApi.saveOauthModelAlias(provider, mappings);
          else await authFilesApi.deleteOauthModelAlias(provider);
        })
      );
      if (!isCurrent()) return;
      // Reconcile all providers even on a mixed outcome.
      await loadModelAlias();
      if (!isCurrent()) return;
      const failed = results.find((r) => r.status === 'rejected');
      const prefix = 'oauth_model_alias.' + action;
      if (failed) {
        const message = errorMessage(failed.reason);
        showNotification(t(prefix + '_failed') + (message ? ': ' + message : ''), 'error');
      } else showNotification(t(prefix + '_success'), 'success');
    },
    [isCurrent, loadModelAlias, showNotification, t]
  );

  const editLink = useCallback(
    async (
      provider: string,
      sourceModel: string,
      alias: string,
      operation: 'add' | 'unlink' | boolean
    ) => {
      const normalized = normalizeProviderKey(provider);
      const name = sourceModel.trim();
      const label = alias.trim();
      if (!normalized || !name || !label) return;
      const key = Object.keys(modelAlias).find((k) => normalizeProviderKey(k) === normalized);
      const current = key ? modelAlias[key] : [];
      const matches = (m: OAuthModelAliasEntry) =>
        matchKey(m.name) === matchKey(name) && matchKey(m.alias) === matchKey(label);
      const exists = current.some(matches);
      if ((operation === 'add') === exists) return;
      let mappings: OAuthModelAliasEntry[];
      if (operation === 'add') mappings = [...current, { name, alias: label, fork: true }];
      else if (operation === 'unlink') mappings = current.filter((m) => !matches(m));
      else mappings = current.map((m) => (matches(m) ? { ...m, fork: operation } : m));
      await commit([{ provider: normalized, mappings }]);
    },
    [commit, modelAlias]
  );

  const handleMappingUpdate = useCallback(
    (provider: string, source: string, alias: string) => editLink(provider, source, alias, 'add'),
    [editLink]
  );
  const handleToggleFork = useCallback(
    (provider: string, source: string, alias: string, fork: boolean) =>
      editLink(provider, source, alias, fork),
    [editLink]
  );
  const handleDeleteLink = useCallback(
    (provider: string, source: string, alias: string) => {
      if (!provider || !source.trim() || !alias.trim()) return;
      showConfirmation({
        title: t('oauth_model_alias.delete_link_title', { defaultValue: 'Unlink mapping' }),
        message: (
          <Trans
            i18nKey="oauth_model_alias.delete_link_confirm"
            values={{ provider, sourceModel: source.trim(), alias: alias.trim() }}
            components={{ code: <code /> }}
          />
        ),
        variant: 'danger',
        confirmText: t('common.confirm'),
        onConfirm: () => editLink(provider, source, alias, 'unlink'),
      });
    },
    [editLink, showConfirmation, t]
  );

  const groupChanges = useCallback(
    (alias: string, next?: string) => {
      const changes: MappingChange[] = [];
      if (!alias.trim()) return changes;
      const label = matchKey(alias);
      const matches = (m: OAuthModelAliasEntry) => matchKey(m.alias) === label;
      for (const [provider, rows] of Object.entries(modelAlias)) {
        if (!rows.some(matches)) continue;
        const mappings = next
          ? rows.map((row) => (matches(row) ? { ...row, alias: next } : row))
          : rows.filter((row) => !matches(row));
        changes.push({ provider, mappings });
      }
      return changes;
    },
    [modelAlias]
  );
  const handleRenameAlias = useCallback(
    async (oldAlias: string, nextAlias: string) => {
      const next = nextAlias.trim();
      if (next && next !== oldAlias.trim()) await commit(groupChanges(oldAlias, next));
    },
    [commit, groupChanges]
  );
  const handleDeleteAlias = useCallback(
    (aliasName: string) => {
      const alias = aliasName.trim();
      const changes = groupChanges(alias);
      if (!changes.length) return;
      showConfirmation({
        title: t('oauth_model_alias.delete_alias_title', { defaultValue: 'Delete Alias' }),
        message: (
          <Trans
            i18nKey="oauth_model_alias.delete_alias_confirm"
            values={{ alias }}
            components={{ code: <code /> }}
          />
        ),
        variant: 'danger',
        confirmText: t('common.confirm'),
        onConfirm: () => commit(changes, 'delete'),
      });
    },
    [commit, groupChanges, showConfirmation, t]
  );

  return {
    handleMappingUpdate,
    handleDeleteLink,
    handleToggleFork,
    handleRenameAlias,
    handleDeleteAlias,
  };
}
