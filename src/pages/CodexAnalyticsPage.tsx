import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconChevronLeft } from '@/components/ui/icons';
import { CodexAnalyticsFilters } from '@/features/codexAnalytics/CodexAnalyticsFilters';
import { CodexAnalyticsReport } from '@/features/codexAnalytics/CodexAnalyticsReport';
import { useAnalyticsCharts } from '@/features/codexAnalytics/useAnalyticsCharts';
import { useCodexAnalytics } from '@/features/codexAnalytics/useCodexAnalytics';
import { useAuthStore } from '@/stores';
import styles from '@/styles/views/CodexAnalyticsPage.module.scss';

export function CodexAnalyticsPage() {
  const generation = useAuthStore((state) => state.connectionGeneration);
  const [params] = useSearchParams();
  const linkedIndex = (params.get('auth_index') || params.get('authIndex') || '').trim();
  return <CodexAnalytics key={generation + ':' + linkedIndex} linkedIndex={linkedIndex} />;
}

function CodexAnalytics({ linkedIndex }: { linkedIndex: string }) {
  const { t } = useTranslation();
  const {
    connected,
    filesLoading,
    allCodexDisabled,
    selectedFile,
    credentials,
    range,
    data,
    loading,
    error,
    lastRefreshedAt,
    refreshDisabled,
    loadAuthFiles,
    loadAnalytics,
  } = useCodexAnalytics(linkedIndex, t);
  const charts = useAnalyticsCharts(data, t);
  const report = data && lastRefreshedAt && (
    <CodexAnalyticsReport totals={data.totals} loading={loading} charts={charts} />
  );

  return (
    <div className={styles.container}>
      <header className={styles.pageHeader}>
        <h1>{t('codex_analytics.title')}</h1>
        <Link to="/quota" title={t('common.back')}>
          <IconChevronLeft size={16} aria-hidden />
          {t('codex_analytics.back_to_quota')}
        </Link>
      </header>
      {!connected ? (
        <span role="status">{t('common.disconnected')}</span>
      ) : filesLoading ? (
        <span role="status">{t('common.loading')}</span>
      ) : !selectedFile && !error ? (
        <EmptyState
          title={t(
            allCodexDisabled
              ? 'overview_file_scope.codex_disabled'
              : 'codex_analytics.no_auth_title'
          )}
          action={
            <Link className="btn btn-secondary btn-sm" to="/auth-files?provider=codex&source=file">
              {t(allCodexDisabled ? 'overview_file_scope.manage_files' : 'nav.auth_files')}
            </Link>
          }
        />
      ) : (
        <>
          {credentials && (
            <CodexAnalyticsFilters
              credentials={credentials}
              range={range}
              loading={loading}
              lastRefreshedAt={lastRefreshedAt}
              onRefresh={loadAnalytics}
              refreshDisabled={refreshDisabled}
            />
          )}
          {error && !range.rangeError && (
            <div className={styles.errorBox} role="alert">
              <span>{error}</span>
              {!selectedFile && (
                <Button variant="ghost" size="sm" onClick={loadAuthFiles}>
                  {t('common.refresh')}
                </Button>
              )}
            </div>
          )}
          {loading && !report && <span role="status">{t('common.loading')}</span>}
          {!range.rangeError && report}
        </>
      )}
    </div>
  );
}
