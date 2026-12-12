import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { formatCompactNumber, type ApiStats } from '@/utils/usage';
import { formatDetailCost, type CostStatus } from '@/utils/usage/costs';
import styles from '@/pages/UsagePage.module.scss';

export interface ApiDetailsCardProps {
  apiStats: (Omit<ApiStats, 'totalCost'> & {
    totalCost: number | null;
    costStatus?: CostStatus;
  })[];
  loading: boolean;
  hasPrices: boolean;
}

type ApiSortKey = 'endpoint' | 'requests' | 'tokens' | 'cost';
type SortDir = 'asc' | 'desc';

export function ApiDetailsCard({ apiStats, loading, hasPrices }: ApiDetailsCardProps) {
  const { t, i18n } = useTranslation();
  const [expandedApis, setExpandedApis] = useState<Set<string>>(new Set());
  const [sortKey, setSortKey] = useState<ApiSortKey>('requests');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const toggleExpand = (endpoint: string) => {
    setExpandedApis((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(endpoint)) {
        newSet.delete(endpoint);
      } else {
        newSet.add(endpoint);
      }
      return newSet;
    });
  };

  const handleSort = (key: ApiSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'endpoint' ? 'asc' : 'desc');
    }
  };

  const sorted = useMemo(() => {
    const list = [...apiStats];
    const dir = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      switch (sortKey) {
        case 'endpoint':
          return dir * a.endpoint.localeCompare(b.endpoint);
        case 'requests':
          return dir * (a.totalRequests - b.totalRequests);
        case 'tokens':
          return dir * (a.totalTokens - b.totalTokens);
        case 'cost':
          if (a.totalCost == null) return b.totalCost == null ? 0 : 1;
          if (b.totalCost == null) return -1;
          return dir * (a.totalCost - b.totalCost);
        default:
          return 0;
      }
    });
    return list;
  }, [apiStats, sortKey, sortDir]);

  const arrow = (key: ApiSortKey) => (sortKey === key ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '');

  const renderOutcomeBreakdown = (success: number, failure: number, known: boolean) => (
    <span className={styles.requestBreakdown}>
      (
      {known ? (
        <>
          <span className={styles.statSuccess}>{success.toLocaleString()}</span>{' '}
          <span className={styles.statFailure}>{failure.toLocaleString()}</span>
        </>
      ) : (
        '--'
      )}
      )
    </span>
  );

  return (
    <Card title={t('usage_stats.api_details')} className={styles.detailsFixedCard}>
      {loading ? (
        <div className={styles.hint}>{t('common.loading')}</div>
      ) : sorted.length > 0 ? (
        <>
          <div className={styles.apiSortBar}>
            {(
              [
                ['endpoint', 'usage_stats.api_endpoint'],
                ['requests', 'usage_stats.requests_count'],
                ['tokens', 'usage_stats.tokens_count'],
                ...(hasPrices ? [['cost', 'usage_stats.total_cost']] : []),
              ] as [ApiSortKey, string][]
            ).map(([key, labelKey]) => (
              <button
                key={key}
                type="button"
                aria-pressed={sortKey === key}
                className={`${styles.apiSortBtn} ${sortKey === key ? styles.apiSortBtnActive : ''}`}
                onClick={() => handleSort(key)}
              >
                {t(labelKey)}
                {arrow(key)}
              </button>
            ))}
          </div>
          <div className={styles.detailsScroll}>
            <div className={styles.apiList}>
              {sorted.map((api, index) => {
                const isExpanded = expandedApis.has(api.endpoint);
                const panelId = `api-models-${index}`;

                return (
                  <div key={api.endpoint} className={styles.apiItem}>
                    <button
                      type="button"
                      className={styles.apiHeader}
                      onClick={() => toggleExpand(api.endpoint)}
                      aria-expanded={isExpanded}
                      aria-controls={panelId}
                    >
                      <div className={styles.apiInfo}>
                        <span className={styles.apiEndpoint}>{api.endpoint}</span>
                        <div className={styles.apiStats}>
                          <span className={styles.apiBadge}>
                            <span className={styles.requestCountCell}>
                              <span>
                                {t('usage_stats.requests_count')}:{' '}
                                {api.totalRequests.toLocaleString()}
                              </span>
                              {renderOutcomeBreakdown(
                                api.successCount,
                                api.failureCount,
                                api.hasOutcomeCounts
                              )}
                            </span>
                          </span>
                          <span className={styles.apiBadge}>
                            {t('usage_stats.tokens_count')}: {formatCompactNumber(api.totalTokens)}
                          </span>
                          {hasPrices && (
                            <span className={styles.apiBadge}>
                              {t('usage_stats.total_cost')}:{' '}
                              {formatDetailCost(api.totalCost, api.costStatus, i18n.language, t)}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className={styles.expandIcon}>{isExpanded ? '▼' : '▶'}</span>
                    </button>
                    {isExpanded && (
                      <div id={panelId} className={styles.apiModels}>
                        {Object.entries(api.models).map(([model, stats]) => (
                          <div key={model} className={styles.modelRow}>
                            <span className={styles.modelName}>{model}</span>
                            <span className={styles.modelStat}>
                              <span className={styles.requestCountCell}>
                                <span>{stats.requests.toLocaleString()}</span>
                                {renderOutcomeBreakdown(
                                  stats.successCount,
                                  stats.failureCount,
                                  stats.hasOutcomeCounts
                                )}
                              </span>
                            </span>
                            <span className={styles.modelStat}>
                              {formatCompactNumber(stats.tokens)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <div className={styles.hint}>{t('usage_stats.no_data')}</div>
      )}
    </Card>
  );
}
