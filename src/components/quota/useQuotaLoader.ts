import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AuthFileItem, CodexRateLimitResetCredit } from '@/types';
import { useNotificationStore, useQuotaStore } from '@/stores';
import { quotaIdentity } from '@/stores/useQuotaStore';
import { mapWithConcurrency } from '@/utils/concurrency';
import { getStatusFromError } from '@/utils/quota';
import type { QuotaConfig } from './quotaConfigs';
import type { QuotaStatusState } from '@/types/quota';

const CONCURRENCY = 4;
type Action =
  | 'single'
  | 'batch'
  | 'credits'
  | { fileName: string; creditId: string; credit: CodexRateLimitResetCredit };
type QuotaSetter<T> = (updater: (prev: Record<string, T>) => Record<string, T>) => void;
type Request = { identity: string; cancel: () => void };

export function useQuotaLoader<TState extends QuotaStatusState, TData, TResetData = unknown>(
  config: QuotaConfig<TState, TData, TResetData>,
  enabled: boolean,
  refreshFiles: () => Promise<AuthFileItem[] | undefined>
) {
  const { t } = useTranslation();
  const notify = useNotificationStore((state) => state.showNotification);
  const quota = useQuotaStore(config.storeSelector);
  const setQuota = useQuotaStore((state) => state[config.storeSetter]) as QuotaSetter<TState>;
  const [busy, setBusy] = useState<Action | null>(null);
  const active = useRef<{ requests: Map<string, Request>; exclusive: boolean } | null>(null);

  useLayoutEffect(() => {
    if (!enabled) return;
    const requests = new Map<string, Request>();
    active.current = { requests, exclusive: false };
    const unsubscribe = useQuotaStore.subscribe(({ identities }, prev) => {
      if (identities === prev.identities) return;
      for (const [name, request] of requests) {
        if (request.identity !== identities.get(name)) request.cancel();
      }
    });
    return () => {
      if (active.current?.exclusive) setBusy(null);
      active.current = null;
      unsubscribe();
      for (const request of requests.values()) request.cancel();
    };
  }, [enabled, setQuota]);

  const loadQuota = async (selected: AuthFileItem[], action: Action) => {
    const session = active.current;
    if (!session || session.exclusive || !selected.length) return;
    const { requests } = session;
    const single = action === 'single';
    if (requests.size >= (single ? CONCURRENCY : 1)) return;
    if (!single) {
      session.exclusive = true;
      setBusy(action);
    }

    const run = async (file: AuthFileItem) => {
      const { name } = file;
      const identity = quotaIdentity(file);
      const store = useQuotaStore.getState();
      if (
        active.current !== session ||
        requests.has(name) ||
        store.identities.get(name) !== identity
      )
        return;
      if (
        typeof action === 'object' &&
        (action.fileName !== name || !store.codexQuota[name]?.resetCredits?.includes(action.credit))
      ) {
        notify(t('console_overview.quota_changed'), 'warning');
        return;
      }
      const previous = config.storeSelector(store)[name];
      if (previous?.status === 'loading') return;

      const controller = new AbortController();
      const { signal } = controller;
      const loading = single || action === 'batch' ? config.buildLoadingState() : undefined;
      const update = (value?: TState) => {
        setQuota((cache) => {
          if (cache[name] !== (loading ?? previous)) return cache;
          const next = { ...cache };
          if (value) next[name] = value;
          else delete next[name];
          return next;
        });
      };
      requests.set(name, {
        identity,
        cancel: () => {
          controller.abort();
          requests.delete(name);
          if (loading) update(previous);
          // Cancellation cannot roll back a reset that the server might have processed.
          if (typeof action === 'object') update();
        },
      });
      if (loading) setQuota((cache) => ({ ...cache, [name]: loading }));

      try {
        if (action === 'credits') {
          if (!config.fetchResetCredits || !config.buildResetCreditsSuccessState) return;
          const data = await config.fetchResetCredits(file, t, signal);
          if (signal.aborted) return;
          update(config.buildResetCreditsSuccessState(data, previous));
          return !config.getResetCreditsRefreshError?.(data);
        }
        const reset = typeof action === 'object';
        const request = reset
          ? config.resetQuota?.(file, t, action.creditId, signal)
          : config.fetchQuota(file, t, signal);
        if (!request) return;
        const data = await request;
        if (signal.aborted) return;
        update(config.buildSuccessState(data, previous));
        if (reset || single) {
          notify(
            t(reset ? 'codex_quota.reset_success' : 'auth_files.quota_refresh_success', { name }),
            'success'
          );
        }
        return true;
      } catch (error) {
        if (signal.aborted) return;
        const message = error instanceof Error ? error.message : t('common.unknown_error');
        if (loading)
          update({ ...previous, ...config.buildErrorState(message, getStatusFromError(error)) });
        if (typeof action === 'object' || single) {
          notify(
            t(single ? 'auth_files.quota_refresh_failed' : 'codex_quota.reset_failed', {
              name,
              message,
            }),
            'error'
          );
        }
        return false;
      } finally {
        if (!signal.aborted) requests.delete(name);
      }
    };

    try {
      if (single) return await run(selected[0]);

      // Revalidate the selection as it was at click time, including the credential identity.
      const latest = await refreshFiles();
      if (!latest || active.current !== session) return;
      const chosen = new Set(selected.map(quotaIdentity));
      const targets = latest.filter(
        (file) => config.filterFn(file) && chosen.has(quotaIdentity(file))
      );
      if (targets.length !== chosen.size) notify(t('console_overview.quota_changed'), 'warning');
      if (!targets.length) return;
      const results = await mapWithConcurrency(targets, CONCURRENCY, run);
      if (active.current !== session || action !== 'credits') return;
      const success = results.filter((r) => r.status === 'fulfilled' && r.value === true).length;
      const failed = results.filter((r) => r.status === 'rejected' || r.value === false).length;
      if (failed) {
        notify(t('quota_management.reset_credits_refresh_partial', { success, failed }), 'warning');
      } else if (success) {
        notify(t('quota_management.reset_credits_refresh_success', { count: success }), 'success');
      }
    } finally {
      if (!single && active.current === session) {
        session.exclusive = false;
        setBusy(null);
      }
    }
  };

  const pending = Object.values(quota).filter((entry) => entry.status === 'loading').length;
  return { quota, loadQuota, busy, hasPending: pending > 0, atCapacity: pending >= CONCURRENCY };
}
