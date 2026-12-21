import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { getTps } from '@/utils/usage/throughput';
import { AverageTps } from '@/components/usage/AverageTps';
import { formatCompactNumber, type ApiStats } from '@/utils/usage';
import { formatDetailCost, type CostStatus } from '@/utils/usage/costs';
import styles from '@/styles/views/UsagePage.module.scss';
import apiStyles from './ApiDetailsCard.module.scss';

export interface ApiDetailsCardProps {
  apiStats: (Omit<ApiStats, 'totalCost'> & {
    totalCost: number | null;
    costStatus?: CostStatus;
  })[];
  loading: boolean;
  hasPrices: boolean;
}

type ApiSortKey = 'endpoint' | 'requests' | 'tokens' | 'tps' | 'cost';
type SortDir = 'asc' | 'desc';

export function ApiDetailsCard({ apiStats, loading, hasPrices }: ApiDetailsCardProps) {
  const { t, i18n } = useTranslation();
  const [expandedApis, setExpandedApis] = useState<Set<string>>(new Set());
  const [selectedKey, setSortKey] = useState<ApiSortKey>('requests');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const hasTpsData = apiStats.some((api) => getTps(api) !== null);
  const sortKey = selectedKey === 'tps' && !hasTpsData ? 'requests' : selectedKey;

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
    setSortKey(key);
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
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
        case 'tps':
        case 'cost': {
          const left = sortKey === 'tps' ? getTps(a) : a.totalCost;
          const right = sortKey === 'tps' ? getTps(b) : b.totalCost;
          if (left == null) return right == null ? 0 : 1;
          if (right == null) return -1;
          return dir * (left - right);
        }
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
                ...(hasTpsData ? [['tps', 'throughput.average']] : []),
                ...(hasPrices ? [['cost', 'usage_stats.total_cost']] : []),
              ] as [ApiSortKey, string][]
            ).map(([key, labelKey]) => (
              <button
                key={key}
                type="button"
                aria-pressed={sortKey === key}
                title={key === 'tps' ? t('throughput.hint') : undefined}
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
                const models = isExpanded ? Object.entries(api.models) : [];
                const hasModelTps = models.some(([, stats]) => getTps(stats) !== null);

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
                          {hasTpsData && (
                            <span className={styles.apiBadge}>
                              {t('throughput.average')}:{' '}
                              <AverageTps performance={api.performance} />
                            </span>
                          )}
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
                      <div
                        id={panelId}
                        className={
                          hasModelTps ? `${styles.apiModels} ${apiStyles.models}` : styles.apiModels
                        }
                      >
                        {models.map(([model, stats]) => (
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
                            {hasModelTps && (
                              <span className={styles.modelStat}>
                                {t('throughput.average')}{' '}
                                <AverageTps performance={stats.performance} />
                              </span>
                            )}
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
