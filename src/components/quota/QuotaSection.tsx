/**
 * Generic quota section component.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useNotificationStore } from '@/stores';
import type { AuthFileItem, CodexRateLimitResetCredit } from '@/types';
import { formatShanghaiDateTime } from '@/utils/quota';
import { QuotaCard } from './QuotaCard';
import type { QuotaStatusState } from './QuotaCard';
import { useQuotaLoader } from './useQuotaLoader';
import type { QuotaConfig } from './quotaConfigs';
import { useGridColumns } from './useGridColumns';
import { IconRefreshCw } from '@/components/ui/icons';
import styles from '@/pages/QuotaPage.module.scss';

type ViewMode = 'paged' | 'all';

const MAX_ITEMS_PER_PAGE = 25;
const MAX_SHOW_ALL_THRESHOLD = 30;

interface QuotaPaginationState<T> {
  pageSize: number;
  totalPages: number;
  currentPage: number;
  pageItems: T[];
  setPageSize: (size: number) => void;
  goToPrev: () => void;
  goToNext: () => void;
}

const useQuotaPagination = <T,>(items: T[], defaultPageSize = 6): QuotaPaginationState<T> => {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(defaultPageSize);
  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(items.length / pageSize)),
    [items.length, pageSize]
  );

  const currentPage = useMemo(() => Math.min(page, totalPages), [page, totalPages]);

  const pageItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, currentPage, pageSize]);

  const setPageSize = useCallback((size: number) => {
    setPageSizeState(size);
    setPage(1);
  }, []);

  const goToPrev = useCallback(() => {
    setPage((prev) => Math.max(1, prev - 1));
  }, []);

  const goToNext = useCallback(() => {
    setPage((prev) => Math.min(totalPages, prev + 1));
  }, [totalPages]);

  return {
    pageSize,
    totalPages,
    currentPage,
    pageItems,
    setPageSize,
    goToPrev,
    goToNext,
  };
};

export interface QuotaSectionProps {
  sectionFiles: AuthFileItem[];
  visibleFiles: AuthFileItem[];
  active: boolean;
  loading: boolean;
  disabled: boolean;
  refreshFiles: () => Promise<AuthFileItem[] | undefined>;
}

export function QuotaSection<TState extends QuotaStatusState, TData, TResetData = unknown>({
  config,
  sectionFiles,
  visibleFiles,
  active,
  loading,
  disabled,
  refreshFiles,
}: QuotaSectionProps & { config: QuotaConfig<TState, TData, TResetData> }) {
  const { t } = useTranslation();
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const [columns, gridRef] = useGridColumns(380); // Min card width 380px matches SCSS
  const [viewMode, setViewMode] = useState<ViewMode>('paged');
  const [showTooManyWarning, setShowTooManyWarning] = useState(false);
  const pagedSize = Math.min(columns * 3, MAX_ITEMS_PER_PAGE);
  const showAllAllowed = visibleFiles.length <= MAX_SHOW_ALL_THRESHOLD;
  const effectiveViewMode: ViewMode = viewMode === 'all' && !showAllAllowed ? 'paged' : viewMode;

  const { pageSize, totalPages, currentPage, pageItems, setPageSize, goToPrev, goToNext } =
    useQuotaPagination(visibleFiles);

  useEffect(() => {
    if (showAllAllowed) return;
    if (viewMode !== 'all') return;

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setViewMode('paged');
      setShowTooManyWarning(true);
    });

    return () => {
      cancelled = true;
    };
  }, [showAllAllowed, viewMode]);

  // Update page size based on view mode and columns
  useEffect(() => {
    if (effectiveViewMode === 'all') {
      setPageSize(Math.max(1, visibleFiles.length));
    } else {
      // Paged mode: 3 rows * columns, capped to avoid oversized pages.
      setPageSize(pagedSize);
    }
  }, [effectiveViewMode, pagedSize, visibleFiles.length, setPageSize]);

  const { quota, loadQuota, busy, hasPending, atCapacity } = useQuotaLoader(
    config,
    !disabled,
    refreshFiles
  );

  const resetQuotaForFile = (file: AuthFileItem, credit: CodexRateLimitResetCredit) => {
    const creditId = credit.id.trim();
    if (!config.resetQuota || !creditId || disabled || file.disabled || busy || hasPending) return;
    showConfirmation({
      title: t('codex_quota.reset_confirm_title'),
      message: t('codex_quota.reset_credit_confirm_message', {
        name: file.name,
        expiresAt: formatShanghaiDateTime(credit.expiresAt) || credit.expiresAt,
      }),
      confirmText: t('codex_quota.reset_confirm_button'),
      variant: 'primary',
      onConfirm: async () => {
        await loadQuota([file], { fileName: file.name, creditId });
      },
    });
  };

  if (!active || !visibleFiles.length) return null;

  const isRefreshing = busy === 'batch';
  const resettingCredit = typeof busy === 'object' ? busy : null;
  const resetCreditsLoading = busy === 'credits';
  const batchDisabled = disabled || loading || !!busy || hasPending;
  const canRefreshResetCredits = Boolean(
    config.fetchResetCredits && config.buildResetCreditsSuccessState
  );
  const paginated = visibleFiles.length > pageSize && effectiveViewMode === 'paged';
  const refreshLabel = t(
    paginated ? 'console_overview.refresh_page' : 'console_overview.refresh_quota',
    { count: pageItems.length }
  );
  const resetLabel = paginated
    ? t('console_overview.reset_page', { count: pageItems.length })
    : t('quota_management.refresh_all_reset_credits');
  const title = t(`${config.i18nPrefix}.title`);

  return (
    <Card
      className={styles.providerSection}
      title={
        <h2 className={styles.titleWrapper}>
          {title}
          <span className={styles.countBadge}>
            {visibleFiles.length === sectionFiles.length
              ? sectionFiles.length
              : `${visibleFiles.length}/${sectionFiles.length}`}
          </span>
        </h2>
      }
      extra={
        <div className={styles.headerActions}>
          {visibleFiles.length > pagedSize && (
            <div className={styles.viewModeToggle}>
              <Button
                variant="secondary"
                size="sm"
                aria-pressed={effectiveViewMode === 'paged'}
                className={`${styles.viewModeButton} ${
                  effectiveViewMode === 'paged' ? styles.viewModeButtonActive : ''
                }`}
                onClick={() => setViewMode('paged')}
              >
                {t('auth_files.view_mode_paged')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                aria-pressed={effectiveViewMode === 'all'}
                className={`${styles.viewModeButton} ${
                  effectiveViewMode === 'all' ? styles.viewModeButtonActive : ''
                }`}
                onClick={() => {
                  if (visibleFiles.length > MAX_SHOW_ALL_THRESHOLD) {
                    setShowTooManyWarning(true);
                  } else {
                    setViewMode('all');
                  }
                }}
              >
                {t('auth_files.view_mode_all')}
              </Button>
            </div>
          )}
          <Button
            variant="secondary"
            size="sm"
            className={styles.refreshAllButton}
            onClick={() => void loadQuota(pageItems, 'batch')}
            disabled={batchDisabled}
            loading={isRefreshing}
            aria-label={`${title} · ${refreshLabel}`}
          >
            {!isRefreshing && <IconRefreshCw size={16} />}
            {refreshLabel}
          </Button>
          {canRefreshResetCredits && (
            <Button
              variant="secondary"
              size="sm"
              className={styles.refreshAllButton}
              onClick={() => void loadQuota(pageItems, 'credits')}
              disabled={batchDisabled}
              loading={resetCreditsLoading}
              title={resetLabel}
              aria-label={`${title} · ${resetLabel}`}
            >
              {!resetCreditsLoading && <IconRefreshCw size={16} />}
              {resetLabel}
            </Button>
          )}
        </div>
      }
    >
      <div ref={gridRef} className={config.gridClassName}>
        {pageItems.map((item) => {
          const itemQuota = quota[item.name];
          const isResettingQuota = resettingCredit?.fileName === item.name;
          const canUseQuotaAction =
            !disabled &&
            !loading &&
            !busy &&
            !atCapacity &&
            !item.disabled &&
            itemQuota?.status !== 'loading';
          const renderResetCreditAction = config.resetQuota
            ? (credit: CodexRateLimitResetCredit) => {
                const isCurrentCredit =
                  isResettingQuota && resettingCredit?.creditId === credit.id.trim();
                return (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className={styles.codexResetCreditAction}
                    onClick={() => resetQuotaForFile(item, credit)}
                    disabled={!canUseQuotaAction || hasPending}
                    loading={isCurrentCredit}
                    title={t('codex_quota.use_reset_credit_button')}
                    aria-label={t('codex_quota.use_reset_credit_button')}
                  >
                    {t('codex_quota.use_reset_credit_button')}
                  </Button>
                );
              }
            : undefined;

          return (
            <QuotaCard
              key={item.name}
              item={item}
              quota={itemQuota}
              i18nPrefix={config.i18nPrefix}
              cardIdleMessageKey={config.cardIdleMessageKey}
              cardClassName={config.cardClassName}
              canRefresh={canUseQuotaAction && !isResettingQuota}
              onRefresh={() => void loadQuota([item], 'single')}
              renderResetCreditAction={renderResetCreditAction}
              renderQuotaItems={config.renderQuotaItems}
            />
          );
        })}
      </div>
      {paginated && (
        <div className={styles.pagination}>
          <Button variant="secondary" size="sm" onClick={goToPrev} disabled={currentPage <= 1}>
            {t('auth_files.pagination_prev')}
          </Button>
          <div className={styles.pageInfo}>
            {t('auth_files.pagination_info', {
              current: currentPage,
              total: totalPages,
              count: visibleFiles.length,
            })}
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={goToNext}
            disabled={currentPage >= totalPages}
          >
            {t('auth_files.pagination_next')}
          </Button>
        </div>
      )}
      <Modal
        open={showTooManyWarning}
        title={t('auth_files.view_mode_all')}
        onClose={() => setShowTooManyWarning(false)}
        footer={
          <Button size="sm" onClick={() => setShowTooManyWarning(false)}>
            {t('common.confirm')}
          </Button>
        }
      >
        {t('auth_files.too_many_files_warning')}
      </Modal>
    </Card>
  );
}
