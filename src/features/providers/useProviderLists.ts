import { providerWriteNotice } from '@/features/providerCredentials/submission';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { TFunction } from 'i18next';
import { apiClient } from '@/services/api/client';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import {
  prepareDeletion,
  prepareToggle,
  providerGroups,
  refreshProviderLists,
  saveToggle,
  type ListRequest,
  type ProviderToggle,
} from './providerLists';
import type { KeyFamily, ListFamily } from './providerSources';

export const providerSessionKey = (state: ReturnType<typeof useAuthStore.getState>) =>
  JSON.stringify([
    state.apiBase,
    state.managementAccessPath,
    state.connectionGeneration,
    state.connectionStatus,
  ]);

const getErrorMessage = (err: unknown) =>
  err instanceof Error ? err.message : typeof err === 'string' ? err : '';

// Reads supersede each other. Writes take the active layer's signal and defer refresh
// until the write finishes. A confirmation must reacquire the lock on its original layer.
function useListRequests(
  identity: string,
  enabled: boolean,
  read: (request: ListRequest) => Promise<void>
) {
  const [connection] = useState(() => apiClient.captureConnection());
  const [loading, setLoading] = useState(true);
  const [isSwitching, setSwitching] = useState(false);
  const lifetime = useRef<AbortController | null>(null);
  const pending = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const refreshQueued = useRef(false);

  const current = useCallback(
    (signal: AbortSignal) =>
      !signal.aborted &&
      lifetime.current?.signal === signal &&
      providerSessionKey(useAuthStore.getState()) === identity,
    [identity]
  );

  useLayoutEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    lifetime.current = controller;
    return () => {
      controller.abort();
      lifetime.current = null;
      pending.current?.abort();
      pending.current = null;
      writing.current = false;
      refreshQueued.current = false;
    };
  }, [enabled]);

  const refresh = useCallback(async () => {
    const session = lifetime.current?.signal;
    if (!session || !current(session)) return;
    if (writing.current) {
      refreshQueued.current = true;
      return;
    }
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const valid = () => current(session) && pending.current === controller && !signal.aborted;
    setLoading(true);
    setSwitching(false);
    try {
      await read({ connection, signal, current: valid });
    } finally {
      if (valid()) {
        pending.current = null;
        setLoading(false);
      }
    }
  }, [connection, current, read]);

  const initialize = useEffectEvent(() => void refresh());
  useEffect(() => {
    if (enabled) initialize();
  }, [enabled]);

  const activeSignal = () => {
    const signal = lifetime.current?.signal;
    return signal && current(signal) ? signal : undefined;
  };
  const prepareWrite = () => {
    const signal = activeSignal();
    if (!signal || writing.current || pending.current) return;
    return {
      connection,
      signal,
      current: () => current(signal),
      refreshing: () => Boolean(pending.current),
      begin() {
        if (!current(signal) || pending.current || writing.current) return false;
        writing.current = true;
        setSwitching(true);
        return true;
      },
      finish() {
        if (!current(signal)) return;
        writing.current = false;
        setSwitching(false);
        if (refreshQueued.current) {
          refreshQueued.current = false;
          void refresh();
        }
      },
    };
  };

  return { loading, isSwitching, refresh, activeSignal, prepareWrite };
}

export function useProviderLists(
  identity: string,
  enabled: boolean,
  t: TFunction,
  refreshLists = refreshProviderLists
) {
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const config = useConfigStore((state) => state.config);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [toggle, setToggle] = useState<ProviderToggle | null>(null);
  const [staleLists, setStaleLists] = useState<ReadonlySet<ListFamily>>(() => new Set());

  // Do not display the previous session's cache while the new lists are loading.
  const groups = useMemo(
    () => providerGroups(loaded ? config : null, toggle),
    [config, loaded, toggle]
  );
  const read = useCallback(
    async (request: ListRequest) => {
      setToggle(null);
      setError('');
      try {
        await refreshLists(request);
        if (request.current()) {
          setStaleLists(new Set());
          setLoaded(true);
        }
      } catch (err) {
        if (request.current()) setError(getErrorMessage(err) || t('notification.refresh_failed'));
      }
    },
    [t, refreshLists]
  );

  const { loading, isSwitching, refresh, activeSignal, prepareWrite } = useListRequests(
    identity,
    enabled,
    read
  );

  const changed = () => showNotification(t('provider_workspace.changed'), 'warning');
  const failure = (err: unknown, key: string) => {
    const notice = providerWriteNotice(err);
    if (notice) return showNotification(t(notice), 'error');
    const status = (err as { status?: number } | null)?.status;
    if (status === 409 || status === 404 || status === 412) return changed();
    showNotification([t(key), getErrorMessage(err)].filter(Boolean).join(' · '), 'error');
  };

  const confirmDelete = async (family: ListFamily, index: number) => {
    const entry = groups[family][index];
    const request = prepareWrite();
    if (!request || !entry) return;
    const deletion = prepareDeletion(family, entry);
    if (!deletion.matches()) return changed();
    if (deletion.resolveRevision) {
      if (!request.begin()) return;
      try {
        const resolved = await deletion.resolveRevision(request);
        if (!request.current()) return;
        if (!resolved) return changed();
      } catch (err) {
        if (request.current()) failure(err, 'notification.refresh_failed');
        return;
      } finally {
        request.finish();
      }
    }
    if (!request.current() || request.refreshing() || !deletion.matches()) return;
    let confirmed = false;
    showConfirmation({
      title: family === 'xai' ? t('common.delete') : t(`ai_providers.${family}_delete_title`),
      message: t(`ai_providers.${family}_delete_confirm`),
      variant: 'danger',
      confirmText: t('common.confirm'),
      onConfirm: async () => {
        if (confirmed || !request.current()) return;
        confirmed = true;
        if (!request.begin()) return changed();
        try {
          const result = await deletion.remove(request);
          if (!request.current()) return;
          if (result === 'changed') return changed();
          if (result === 'ambiguous') {
            showNotification(t('provider_workspace.ambiguous_delete'), 'warning');
            return;
          }
          showNotification(t(deletion.successKey), 'success');
        } catch (err) {
          if (request.current()) failure(err, 'notification.delete_failed');
        } finally {
          request.finish();
        }
      },
    });
  };

  const setConfigEnabled = async (family: KeyFamily, index: number, value: boolean) => {
    const source = groups[family];
    const request = prepareWrite();
    if (!source[index] || !request?.begin()) return;
    try {
      const change = prepareToggle(family, source, index, value);
      if (!change) return changed();
      setToggle(change);
      const result = await saveToggle(change, request);
      if (!request.current()) return;
      if (result === 'changed') return changed();
      if (result === 'stale') {
        setStaleLists((previous) => new Set(previous).add(family));
        showNotification(t('provider_workspace.updated_refresh_failed'), 'warning');
        return;
      }
      showNotification(
        t(value ? 'notification.config_enabled' : 'notification.config_disabled'),
        'success'
      );
    } catch (err) {
      if (request.current()) failure(err, 'notification.update_failed');
    } finally {
      if (request.current()) setToggle(null);
      request.finish();
    }
  };

  return {
    groups,
    loading,
    error,
    staleLists,
    isSwitching,
    activeSignal,
    refresh,
    confirmDelete,
    setConfigEnabled,
  };
}
