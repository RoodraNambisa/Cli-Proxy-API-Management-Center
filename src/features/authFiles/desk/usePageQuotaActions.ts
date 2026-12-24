import { useCallback, useMemo, useState } from 'react';
import { CODEX_CONFIG } from '@/components/quota/quotaConfigs';
import type { AuthFileItem } from '@/types';
import { isRuntimeOnlyAuthFile } from '../constants';
import { useCredentialQuotaRefresh } from '../hooks/useCredentialQuotaRefresh';
import type { useAuthFilesStats } from '../hooks/useAuthFilesStats';
import type { DeskFeedback } from './useDeskSession';

type QuotaOptions = {
  files: AuthFileItem[];
  serverPagination: boolean;
  active: boolean;
};

export function usePageQuotaActions(
  pageItems: AuthFileItem[],
  {
    usageLoading,
    refreshKeyStats: refreshVisibleKeyStats,
  }: Pick<ReturnType<typeof useAuthFilesStats>, 'usageLoading' | 'refreshKeyStats'>,
  options: QuotaOptions,
  { t, showNotification }: DeskFeedback
) {
  const [codexUsageRefreshing, setCodexUsageRefreshing] = useState(false);
  const [codexResetCreditsRefreshing, setCodexResetCreditsRefreshing] = useState(false);
  const currentPageCodexUsageTargets = useMemo(
    () => pageItems.filter((file) => CODEX_CONFIG.filterFn(file) && !isRuntimeOnlyAuthFile(file)),
    [pageItems]
  );
  const usageRefreshLoading = usageLoading || codexUsageRefreshing;

  const { refreshCurrentPageCodexUsage, refreshCurrentPageCodexResetCredits } =
    useCredentialQuotaRefresh(currentPageCodexUsageTargets, options);

  const handleRefreshPageUsageStats = useCallback(async () => {
    if (usageRefreshLoading) return;
    setCodexUsageRefreshing(true);
    try {
      const [, codexResult] = await Promise.all([
        refreshVisibleKeyStats(),
        refreshCurrentPageCodexUsage(),
      ]);
      if (codexResult.cancelled) return;
      if (codexResult.failed > 0) {
        showNotification(
          t('auth_files.usage_stats_refresh_partial', {
            success: codexResult.success,
            failed: codexResult.failed,
          }),
          'warning'
        );
        return;
      }
      showNotification(
        t('auth_files.usage_stats_refresh_success', { count: codexResult.success }),
        'success'
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t('common.unknown_error');
      showNotification(t('auth_files.usage_stats_refresh_failed', { message }), 'error');
    } finally {
      setCodexUsageRefreshing(false);
    }
  }, [
    refreshCurrentPageCodexUsage,
    refreshVisibleKeyStats,
    showNotification,
    t,
    usageRefreshLoading,
  ]);

  const handleRefreshPageResetCredits = useCallback(async () => {
    if (codexResetCreditsRefreshing) return;
    setCodexResetCreditsRefreshing(true);
    try {
      const result = await refreshCurrentPageCodexResetCredits();
      if (result.cancelled) return;
      if (result.failed > 0) {
        showNotification(
          t('auth_files.reset_credits_refresh_partial', {
            success: result.success,
            failed: result.failed,
          }),
          'warning'
        );
        return;
      }
      showNotification(
        t('auth_files.reset_credits_refresh_page_success', { count: result.success }),
        'success'
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t('common.unknown_error');
      showNotification(t('auth_files.reset_credits_refresh_page_failed', { message }), 'error');
    } finally {
      setCodexResetCreditsRefreshing(false);
    }
  }, [codexResetCreditsRefreshing, refreshCurrentPageCodexResetCredits, showNotification, t]);

  return {
    usageBusy: usageRefreshLoading,
    resetBusy: codexResetCreditsRefreshing,
    hasCodex: currentPageCodexUsageTargets.length > 0,
    refreshUsage: handleRefreshPageUsageStats,
    refreshCredits: handleRefreshPageResetCredits,
  };
}
