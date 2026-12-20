import { useCallback, useEffect, useMemo } from 'react';
import { hasCredentialConcurrencySummary } from '@/features/traffic/credentialSummary';
import { isQuotaVersion } from '@/features/traffic/quotaSnapshots';
import { useTrafficBatch } from '@/features/traffic/useTraffic';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useInterval } from '@/hooks/useInterval';
import type { AuthFileItem } from '@/types';
import { normalizeAuthIndex } from '@/utils/usage';
import type { UseAuthFilesDataResult } from '../hooks/useAuthFilesData';
import type { UseAuthFilesOauthResult } from '../hooks/useAuthFilesOauth';
import { CREDENTIAL_COST_REFRESH_MS, type useAuthFilesStats } from '../hooks/useAuthFilesStats';
import { useAuthFilesStatusBarCache } from '../hooks/useAuthFilesStatusBarCache';
import { useAuthFilesUsageSummary } from '../hooks/useAuthFilesUsageSummary';
import type { DeskSession } from './useDeskSession';

type RefreshSession = Pick<DeskSession, 'connectionGenerationKey' | 'isCurrentLayer'>;
type RefreshOptions = {
  session: RefreshSession;
  data: Pick<UseAuthFilesDataResult, 'loadFiles' | 'refreshCodexPlanTypeRefreshStatus'>;
  oauth: Pick<UseAuthFilesOauthResult, 'loadExcluded' | 'loadModelAlias'>;
  queryPending: boolean;
  showCost: boolean;
  refreshKeyStats: () => Promise<void>;
};

export function useDeskRefresh({
  session: { isCurrentLayer, connectionGenerationKey },
  data: { loadFiles, refreshCodexPlanTypeRefreshStatus },
  oauth: { loadExcluded, loadModelAlias },
  queryPending,
  showCost,
  refreshKeyStats,
}: RefreshOptions) {
  const refresh = useCallback(async () => {
    await Promise.all([
      loadFiles(),
      refreshKeyStats(),
      refreshCodexPlanTypeRefreshStatus(),
      loadExcluded(),
      loadModelAlias(),
    ]);
  }, [loadFiles, refreshKeyStats, refreshCodexPlanTypeRefreshStatus, loadExcluded, loadModelAlias]);
  useHeaderRefresh(refresh);

  useEffect(() => {
    if (isCurrentLayer && !queryPending) void loadFiles();
  }, [isCurrentLayer, loadFiles, queryPending]);

  useEffect(() => {
    if (!isCurrentLayer) return;
    void loadExcluded();
    void loadModelAlias();
  }, [connectionGenerationKey, isCurrentLayer, loadExcluded, loadModelAlias]);

  useInterval(
    () => {
      void refreshKeyStats().catch(() => {});
    },
    isCurrentLayer ? (showCost ? CREDENTIAL_COST_REFRESH_MS : 240_000) : null
  );
  return refresh;
}

export function collectPageIndexes(files: readonly AuthFileItem[]) {
  const indexes = new Set<string>();
  const fallback = new Set<string>();
  const versions: Record<string, string> = Object.create(null);
  for (const file of files) {
    const index = normalizeAuthIndex(file.auth_index ?? file.authIndex);
    if (!index) continue;
    if (!hasCredentialConcurrencySummary(file)) fallback.add(index);
    // A duplicate index stays ambiguous even if one row disappears on the server.
    if (indexes.has(index)) {
      delete versions[index];
      continue;
    }
    indexes.add(index);
    const version = file.quota_observation_version;
    if (isQuotaVersion(version)) versions[index] = version;
  }
  return {
    indexes: Array.from(indexes),
    pageIndexesKey: JSON.stringify([...indexes].sort()),
    fallbackIds: Array.from(fallback),
    quotaVersions: Object.keys(versions).length ? versions : undefined,
  };
}

export function useVisibleMetrics(
  { connectionGenerationKey, isCurrentLayer }: RefreshSession,
  pageItems: AuthFileItem[],
  {
    usageAuths,
    usageDetails,
    keyStats,
    usageLoading,
    watchPage,
  }: ReturnType<typeof useAuthFilesStats>,
  showCost: boolean
) {
  const usageSummaryCache = useAuthFilesUsageSummary(usageAuths, showCost);
  const statusBarCache = useAuthFilesStatusBarCache(pageItems, usageDetails);
  const { indexes, pageIndexesKey, fallbackIds, quotaVersions } = useMemo(
    () => collectPageIndexes(pageItems),
    [pageItems]
  );
  const traffic = useTrafficBatch('auth-files', indexes, isCurrentLayer, {
    ids: fallbackIds,
    revision: pageItems,
    quotaVersions,
  });

  // A new list snapshot need not restart a subscription to the same set of IDs.
  useEffect(() => {
    if (!isCurrentLayer) return;
    return watchPage(JSON.parse(pageIndexesKey) as string[], showCost);
  }, [connectionGenerationKey, isCurrentLayer, pageIndexesKey, showCost, watchPage]);

  return { traffic, showCost, keyStats, usageLoading, statusBarCache, usageSummaryCache };
}

export type VisibleMetrics = ReturnType<typeof useVisibleMetrics>;
