import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { getTps } from '@/utils/usage/throughput';
import { AverageTps } from '@/components/usage/AverageTps';
import {
  LATENCY_SOURCE_FIELD,
  formatCompactNumber,
  formatDurationMs,
  type ModelStatsSummary,
} from '@/utils/usage';
import { formatDetailCost, type CostStatus } from '@/utils/usage/costs';
import styles from '@/styles/views/UsagePage.module.scss';
import tableStyles from './ModelStatsCard.module.scss';

export type ModelStat = Omit<ModelStatsSummary, 'cost'> & {
  cost: number | null;
  costStatus?: CostStatus;
};

export interface ModelStatsCardProps {
  modelStats: ModelStat[];
  loading: boolean;
  hasPrices: boolean;
}

type SortKey =
  | 'model'
  | 'requests'
  | 'tokens'
  | 'tps'
  | 'cost'
  | 'successRate'
  | 'averageLatencyMs'
  | 'totalLatencyMs';
type SortDir = 'asc' | 'desc';

interface ModelStatWithRate extends ModelStat {
  successRate: number;
  tps: number | null;
}

export function ModelStatsCard({ modelStats, loading, hasPrices }: ModelStatsCardProps) {
  const { t, i18n } = useTranslation();
  const [selectedKey, setSortKey] = useState<SortKey>('requests');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const hasTpsData = modelStats.some((stat) => getTps(stat) !== null);
  const sortKey = selectedKey === 'tps' && !hasTpsData ? 'requests' : selectedKey;
  const latencyHint = t('usage_stats.latency_unit_hint', {
    field: LATENCY_SOURCE_FIELD,
    unit: t('usage_stats.duration_unit_ms'),
  });

  const handleSort = (key: SortKey) => {
    setSortKey(key);
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortDir(key === 'model' ? 'asc' : 'desc');
    }
  };

  const sorted = useMemo((): ModelStatWithRate[] => {
    const list: ModelStatWithRate[] = modelStats.map((s) => ({
      ...s,
      tps: getTps(s),
      successRate:
        s.hasOutcomeCounts && s.requests > 0 ? (s.successCount / s.requests) * 100 : Number.NaN,
    }));
    const dir = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (sortKey === 'model') return dir * a.model.localeCompare(b.model);
      const left = a[sortKey];
      const right = b[sortKey];
      const leftValid = typeof left === 'number' && Number.isFinite(left);
      const rightValid = typeof right === 'number' && Number.isFinite(right);

      if (!leftValid && !rightValid) return 0;
      if (!leftValid) return 1;
      if (!rightValid) return -1;
      return dir * (left - right);
    });
    return list;
  }, [modelStats, sortKey, sortDir]);

  const arrow = (key: SortKey) => (sortKey === key ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '');
  const ariaSort = (key: SortKey): 'none' | 'ascending' | 'descending' =>
    sortKey === key ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
  const renderOutcomeBreakdown = (stat: ModelStatWithRate) => {
    if (!stat.hasOutcomeCounts) {
      return <span className={styles.requestBreakdown}>(--)</span>;
    }
    return (
      <span className={styles.requestBreakdown}>
        (<span className={styles.statSuccess}>{stat.successCount.toLocaleString()}</span>{' '}
        <span className={styles.statFailure}>{stat.failureCount.toLocaleString()}</span>)
      </span>
    );
  };

  return (
    <Card title={t('usage_stats.models')} className={styles.detailsFixedCard}>
      {loading ? (
        <div className={styles.hint}>{t('common.loading')}</div>
      ) : sorted.length > 0 ? (
        <>
          <div className={styles.detailsScroll}>
            <div
              className={styles.tableWrapper}
              role="region"
              tabIndex={0}
              aria-label={t('usage_stats.models')}
            >
              <table
                className={hasTpsData ? `${styles.table} ${tableStyles.compact}` : styles.table}
              >
                <thead>
                  <tr>
                    <th className={styles.sortableHeader} aria-sort={ariaSort('model')}>
                      <button
                        type="button"
                        className={styles.sortHeaderButton}
                        onClick={() => handleSort('model')}
                      >
                        {t('usage_stats.model_name')}
                        {arrow('model')}
                      </button>
                    </th>
                    <th className={styles.sortableHeader} aria-sort={ariaSort('requests')}>
                      <button
                        type="button"
                        className={styles.sortHeaderButton}
                        onClick={() => handleSort('requests')}
                      >
                        {t('usage_stats.requests_count')}
                        {arrow('requests')}
                      </button>
                    </th>
                    <th className={styles.sortableHeader} aria-sort={ariaSort('tokens')}>
                      <button
                        type="button"
                        className={styles.sortHeaderButton}
                        onClick={() => handleSort('tokens')}
                      >
                        {t('usage_stats.tokens_count')}
                        {arrow('tokens')}
                      </button>
                    </th>
                    {hasTpsData && (
                      <th className={styles.sortableHeader} aria-sort={ariaSort('tps')}>
                        <button
                          type="button"
                          className={styles.sortHeaderButton}
                          onClick={() => handleSort('tps')}
                          title={t('throughput.hint')}
                        >
                          {t('throughput.average')}
                          {arrow('tps')}
                        </button>
                      </th>
                    )}
                    <th className={styles.sortableHeader} aria-sort={ariaSort('averageLatencyMs')}>
                      <button
                        type="button"
                        className={styles.sortHeaderButton}
                        onClick={() => handleSort('averageLatencyMs')}
                        title={latencyHint}
                      >
                        {t('usage_stats.avg_time')}
                        {arrow('averageLatencyMs')}
                      </button>
                    </th>
                    <th className={styles.sortableHeader} aria-sort={ariaSort('totalLatencyMs')}>
                      <button
                        type="button"
                        className={styles.sortHeaderButton}
                        onClick={() => handleSort('totalLatencyMs')}
                        title={latencyHint}
                      >
                        {t('usage_stats.total_time')}
                        {arrow('totalLatencyMs')}
                      </button>
                    </th>
                    <th className={styles.sortableHeader} aria-sort={ariaSort('successRate')}>
                      <button
                        type="button"
                        className={styles.sortHeaderButton}
                        onClick={() => handleSort('successRate')}
                      >
                        {t('usage_stats.success_rate')}
                        {arrow('successRate')}
                      </button>
                    </th>
                    {hasPrices && (
                      <th className={styles.sortableHeader} aria-sort={ariaSort('cost')}>
                        <button
                          type="button"
                          className={styles.sortHeaderButton}
                          onClick={() => handleSort('cost')}
                        >
                          {t('usage_stats.total_cost')}
                          {arrow('cost')}
                        </button>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((stat) => (
                    <tr key={stat.model}>
                      <td className={styles.modelCell}>{stat.model}</td>
                      <td>
                        <span className={styles.requestCountCell}>
                          <span>{stat.requests.toLocaleString()}</span>
                          {renderOutcomeBreakdown(stat)}
                        </span>
                      </td>
                      <td>{formatCompactNumber(stat.tokens)}</td>
                      {hasTpsData && (
                        <td className={styles.durationCell}>
                          <AverageTps performance={stat.performance} />
                        </td>
                      )}
                      <td className={styles.durationCell}>
                        {formatDurationMs(stat.averageLatencyMs)}
                      </td>
                      <td className={styles.durationCell}>
                        {formatDurationMs(stat.totalLatencyMs)}
                      </td>
                      <td>
                        {stat.hasOutcomeCounts ? (
                          <span
                            className={
                              stat.successRate >= 95
                                ? styles.statSuccess
                                : stat.successRate >= 80
                                  ? styles.statNeutral
                                  : styles.statFailure
                            }
                          >
                            {stat.successRate.toFixed(1)}%
                          </span>
                        ) : (
                          '--'
                        )}
                      </td>
                      {hasPrices && (
                        <td>{formatDetailCost(stat.cost, stat.costStatus, i18n.language, t)}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className={styles.hint}>{t('usage_stats.no_data')}</div>
      )}
    </Card>
  );
}
