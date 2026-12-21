import type { ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ChatGptWebRoutingCapacityCard } from '../components/ChatGptWebRoutingCapacityCard';
import { CredentialDeskFilters } from '../components/CredentialDeskFilters';
import { normalizeProviderKey, type ResolvedTheme } from '../constants';
import type { CredentialDesk } from '../hooks/useCredentialDesk';
import type { useCredentialQuery } from './useCredentialQuery';
import type { DeskSession } from './useDeskSession';
import styles from '@/styles/views/AuthFilesPage.module.scss';

type Props = {
  t: TFunction;
  session: Pick<DeskSession, 'connectionGenerationKey' | 'isCurrentLayer' | 'disableControls'>;
  desk: CredentialDesk;
  query: Pick<
    ReturnType<typeof useCredentialQuery>,
    'data' | 'results' | 'queryPending' | 'serverPagination'
  >;
  theme: ResolvedTheme;
  children: ReactNode;
};

export function CredentialResultsPanel({
  session: { connectionGenerationKey, isCurrentLayer, disableControls },
  desk,
  theme: resolvedTheme,
  children,
  query: {
    data: { loading, error, filesLoadedAtMs, loadFiles, filesTotal },
    results,
    queryPending,
    serverPagination,
  },
  t,
}: Props) {
  const { sorted, pageItems, totalPages, currentPage } = results;
  const { pageSize, setPage } = desk;
  const normalizedFilter = normalizeProviderKey(String(desk.filters.filter));
  return (
    <div className={styles.filterSection}>
      <CredentialDeskFilters desk={desk} results={results} theme={resolvedTheme} />

      {normalizedFilter === 'chatgpt-web' ? (
        <ChatGptWebRoutingCapacityCard
          key={connectionGenerationKey}
          active={isCurrentLayer && !disableControls}
        />
      ) : null}

      <div className={styles.filterContent}>
        {loading || queryPending ? (
          <div className={styles.hint}>{t('common.loading')}</div>
        ) : error && !filesLoadedAtMs ? (
          <Button variant="secondary" size="sm" onClick={() => void loadFiles()}>
            {t('credential_desk.refresh')}
          </Button>
        ) : desk.sourceUnavailable ? (
          <EmptyState
            title={t('api_credentials.source_api')}
            description={t('common.quota_update_required')}
          />
        ) : pageItems.length === 0 ? (
          <EmptyState
            title={t('auth_files.search_empty_title')}
            description={t('auth_files.search_empty_desc')}
          />
        ) : (
          children
        )}

        {!loading &&
          !queryPending &&
          !desk.sourceUnavailable &&
          (serverPagination ? totalPages > 1 : sorted.length > pageSize) && (
            <div className={styles.pagination}>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPage(Math.max(1, currentPage - 1))}
                disabled={currentPage <= 1}
              >
                {t('auth_files.pagination_prev')}
              </Button>
              <div className={styles.pageInfo}>
                {t('auth_files.pagination_info', {
                  current: currentPage,
                  total: totalPages,
                  count: serverPagination ? filesTotal : sorted.length,
                })}
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
                disabled={currentPage >= totalPages}
              >
                {t('auth_files.pagination_next')}
              </Button>
            </div>
          )}
      </div>
    </div>
  );
}
