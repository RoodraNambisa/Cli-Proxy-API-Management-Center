import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { CODEX_CONFIG, type QuotaConfig } from '@/components/quota/quotaConfigs';
import type { QuotaStatusState } from '@/components/quota/QuotaCard';
import { quotaIdentity, useQuotaStore } from '@/stores/useQuotaStore';
import type { AuthFileItem } from '@/types';
import { mapWithConcurrency } from '@/utils/concurrency';
import { getStatusFromError } from '@/utils/quota';

const CONCURRENCY = 4;
export type QuotaAction = 'usage' | 'credits' | { creditId: string };
type Result = { success: boolean; message?: string; warning?: boolean };
type QuotaSetter<T> = (updater: (prev: Record<string, T>) => Record<string, T>) => void;

// Reserve every target at click time, including those waiting for a worker.
const pending = {
  usage: new Map<string, AbortController>(),
  credits: new Map<string, AbortController>(),
  reset: new Map<string, AbortController>(),
};

useQuotaStore.subscribe((state, previous) => {
  if (state.identities === previous.identities) return;
  for (const requests of Object.values(pending)) {
    for (const [name, request] of requests) {
      if (state.identities.get(name) !== previous.identities.get(name)) request.abort();
    }
  }
});

// Different batches and single-card reads share the same four slots.
let running = 0;
const waiting: (() => void)[] = [];
async function withSlot<T>(signal: AbortSignal, run: () => Promise<T>) {
  if (signal.aborted) return;
  if (running === CONCURRENCY) await new Promise<void>((resolve) => waiting.push(resolve));
  else running++;
  try {
    if (!signal.aborted) return await run();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

function reserve(requests: Set<AbortController>, name: string, action: QuotaAction) {
  if (pending.reset.has(name)) return;
  const kind = typeof action === 'string' ? action : 'reset';
  if (kind === 'reset') {
    pending.usage.get(name)?.abort();
    pending.credits.get(name)?.abort();
  }
  const group = pending[kind];
  group.get(name)?.abort();
  const controller = new AbortController();
  group.set(name, controller);
  requests.add(controller);
  const finish = () => {
    requests.delete(controller);
    if (group.get(name) === controller) group.delete(name);
  };
  const { signal } = controller;
  const cancelled = new Promise<undefined>((resolve) => {
    signal.addEventListener(
      'abort',
      () => {
        finish();
        resolve(undefined);
      },
      { once: true }
    );
  });
  return {
    signal,
    // Release the UI on abort, but keep counting a transport until it settles.
    run: (work: () => Promise<Result | undefined>) =>
      Promise.race([withSlot(signal, work), cancelled]).finally(finish),
  };
}

export function useCredentialQuotaRequest<T extends QuotaStatusState, Data, Credits>(
  config: QuotaConfig<T, Data, Credits>,
  key: string,
  active: boolean
) {
  const { t } = useTranslation();
  const generation = useQuotaStore((state) => state.generation);
  const scope = useMemo(() => ({ key, generation, active }), [key, generation, active]);
  const owner = useRef<{ scope: typeof scope; requests: Set<AbortController> } | null>(null);

  useLayoutEffect(() => {
    if (!scope.active) return;
    const requests = new Set<AbortController>();
    owner.current = { scope, requests };
    return () => {
      owner.current = null;
      for (const request of requests) request.abort();
    };
  }, [scope]);

  const isCurrent = useCallback(
    () =>
      owner.current?.scope === scope && useQuotaStore.getState().generation === scope.generation,
    [scope]
  );

  const prepare = useCallback(
    (file: AuthFileItem, action: QuotaAction, source: 'card' | 'page') => {
      const requests = owner.current?.requests;
      if (!requests || !isCurrent()) return;
      const { name } = file;
      const store = useQuotaStore.getState();
      const bound = store.identities.get(name);
      // A standalone card can bind on first use. Batches must match the current list.
      if (bound === undefined && source === 'card') store.bindQuotaFiles([file]);
      else if (bound !== quotaIdentity(file)) return;

      const job = reserve(requests, name, action);
      if (!job) return;
      const { signal } = job;
      const signals = bound === undefined ? [] : [signal];
      const setQuota = store[config.storeSetter] as QuotaSetter<T>;
      const update = (build: (previous: T) => T) =>
        setQuota((prev) => ({ ...prev, [name]: build(prev[name]) }));

      const run = async (): Promise<Result | undefined> => {
        try {
          if (action === 'credits') {
            const { fetchResetCredits, buildResetCreditsSuccessState } = config;
            if (!fetchResetCredits || !buildResetCreditsSuccessState) return;
            const data = await fetchResetCredits(file, t, ...signals);
            if (signal.aborted) return;
            update((prev) => buildResetCreditsSuccessState(data, prev));
            const message = config.getResetCreditsRefreshError?.(data);
            return { success: !message, warning: !!message, message };
          }
          const reset = typeof action === 'object';
          if (reset) {
            const previous = config.storeSelector(store)[name];
            if (
              bound !== undefined &&
              config.storeSelector(useQuotaStore.getState())[name] !== previous
            )
              return;
            // Cancellation cannot roll back a reset the server might have processed.
            signal.addEventListener(
              'abort',
              () =>
                setQuota((prev) => {
                  if (prev[name] !== previous) return prev;
                  const next = { ...prev };
                  delete next[name];
                  return next;
                }),
              { once: true }
            );
          }
          const request = reset
            ? config.resetQuota?.(file, t, action.creditId, ...signals)
            : config.fetchQuota(file, t, ...signals);
          if (!request) return;
          const data = await request;
          if (signal.aborted) return;
          update((prev) => config.buildSuccessState(data, reset ? undefined : prev));
          return { success: true };
        } catch (error) {
          if (signal.aborted) return;
          const message = error instanceof Error ? error.message : t('common.unknown_error');
          if (action === 'usage')
            update((prev) => ({
              ...prev,
              ...config.buildErrorState(message, getStatusFromError(error)),
            }));
          return { success: false, message };
        }
      };
      return () => job.run(run);
    },
    [config, isCurrent, t]
  );

  return { prepare, isCurrent };
}

type Options = {
  files: readonly AuthFileItem[];
  serverPagination: boolean;
  active: boolean;
};

export function useCredentialQuotaRefresh(
  targets: readonly AuthFileItem[],
  { files, serverPagination, active }: Options
) {
  useLayoutEffect(() => {
    if (!active) return;
    const store = useQuotaStore.getState();
    if (serverPagination) store.bindQuotaFiles(files);
    else store.reconcileFiles(files);
  }, [active, files, serverPagination]);

  // A same-name replacement invalidates only that row via the store subscription.
  const key = useMemo(() => JSON.stringify(targets.map((file) => file.name)), [targets]);
  const { prepare, isCurrent } = useCredentialQuotaRequest(CODEX_CONFIG, key, active);
  const refresh = useCallback(
    async (action: 'usage' | 'credits') => {
      const jobs = targets.map((file) => prepare(file, action, 'page'));
      const results = await mapWithConcurrency(jobs, CONCURRENCY, async (job) => job?.());
      if (!isCurrent()) return { success: 0, failed: 0, cancelled: true };
      const success = results.filter((r) => r.status === 'fulfilled' && r.value?.success).length;
      const failed = results.filter(
        (r) => r.status === 'rejected' || r.value?.success === false
      ).length;
      return { success, failed, cancelled: targets.length > 0 && success + failed === 0 };
    },
    [isCurrent, prepare, targets]
  );

  return {
    refreshCurrentPageCodexUsage: useCallback(() => refresh('usage'), [refresh]),
    refreshCurrentPageCodexResetCredits: useCallback(() => refresh('credits'), [refresh]),
  };
}
