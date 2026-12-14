import { useCallback, useRef } from 'react';
import { USAGE_STATS_STALE_TIME_MS, useUsageStatsStore } from '@/stores';
import type { UsageDetail } from '@/utils/usage';

export const CREDENTIAL_COST_REFRESH_MS = 30_000;

const EMPTY_USAGE_DETAILS: UsageDetail[] = [];

export function useAuthFilesStats() {
  const keyStats = useUsageStatsStore((state) => state.keyStats);
  const usageAuths = useUsageStatsStore((state) => state.usageAuths);
  const usageLoading = useUsageStatsStore((state) => state.authsLoading);
  const loadUsageAuths = useUsageStatsStore((state) => state.loadUsageAuths);
  const refresh = useRef<() => Promise<void>>(null);
  const refreshKeyStats = useCallback(async () => {
    await refresh.current?.();
  }, []);

  const watchPage = useCallback(
    (authIndexes: string[], includeCost: boolean) => {
      if (!authIndexes.length) return;
      let pending:
        | { controller: AbortController; promise: ReturnType<typeof loadUsageAuths> }
        | undefined;

      const cancel = () => {
        pending?.controller.abort();
        pending = undefined;
      };
      const load = async (force = false) => {
        if (document.hidden) return;
        if (pending) {
          await pending.promise;
          return;
        }
        const controller = new AbortController();
        // Omitting both dates requests cumulative counters, including evicted details.
        const promise = loadUsageAuths({
          authIndexes,
          ...(includeCost ? { includeCost: true } : {}),
          force,
          staleTimeMs: includeCost ? CREDENTIAL_COST_REFRESH_MS : USAGE_STATS_STALE_TIME_MS,
          signal: controller.signal,
        });
        pending = { controller, promise };
        try {
          await promise;
        } finally {
          if (pending?.controller === controller) pending = undefined;
        }
      };
      const syncVisibility = () => {
        if (document.hidden) cancel();
        else void load().catch(() => {});
      };

      refresh.current = () => load(true);
      syncVisibility();
      document.addEventListener('visibilitychange', syncVisibility);
      return () => {
        document.removeEventListener('visibilitychange', syncVisibility);
        refresh.current = null;
        cancel();
      };
    },
    [loadUsageAuths]
  );

  // Details are lazy, paginated, and may represent a filter from another page.
  return {
    keyStats,
    usageAuths,
    usageDetails: EMPTY_USAGE_DETAILS,
    usageLoading,
    watchPage,
    refreshKeyStats,
  };
}
