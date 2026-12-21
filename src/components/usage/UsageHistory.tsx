import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconRefreshCw } from '@/components/ui/icons';
import { providersApi } from '@/services/api';
import { useConfigStore } from '@/stores';
import type { OpenAIProviderConfig, UsageRangeQuery } from '@/types';
import { parseTimestamp } from '@/utils/timestamp';
import { getApiStats, getModelStats, type UsageTimeRange } from '@/utils/usage';
import { costBreakdown } from '@/utils/usage/costs';
import { AverageTps } from './AverageTps';
import { ApiDetailsCard } from './ApiDetailsCard';
import { ModelStatsCard } from './ModelStatsCard';
import { CostScopeNotice } from './CostScopeNotice';
import { RequestEventsDetailsCard } from './RequestEventsDetailsCard';
import type { UseUsageDataReturn } from './hooks/useUsageData';
import styles from '@/styles/views/UsagePage.module.scss';

const EMPTY_PROVIDERS: never[] = [];
const ranges = ['7h', '24h', '7d', 'all'] as const;
const sections = ['trends', 'events', 'models', 'credentials', 'failures'] as const;
export type UsageSection = (typeof sections)[number];

type SnapshotProps = Pick<UseUsageDataReturn, 'usage' | 'usageMeta' | 'querySnapshot'> & {
  id: string;
  range: UsageRangeQuery;
  timeRange: UsageTimeRange;
};

export function HistorySnapshot({
  id,
  range,
  timeRange,
  usage,
  usageMeta,
  querySnapshot,
}: SnapshotProps) {
  const { t, i18n } = useTranslation();
  const asOf = range.to ?? querySnapshot.asOf;
  const start = parseTimestamp(timeRange === 'all' ? usageMeta?.oldest_at : range.from);
  const showStart = start && start.getTime() > 0;
  const end = new Date(asOf);
  const dateFormat: Intl.DateTimeFormatOptions = {
    ...(timeRange === 'all' || start?.getFullYear() !== end.getFullYear()
      ? { year: 'numeric' }
      : {}),
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  };
  const endLabel = end.toLocaleString(i18n.language, { ...dateFormat, timeZoneName: 'short' });
  return (
    <div>
      <div className={styles.historyTitle}>
        <h2 id={`${id}-history`}>{t('usage_workspace.history')}</h2>
        {usage?.performance?.tps != null && (
          <span>
            {t('throughput.global')}{' '}
            <strong>
              <AverageTps performance={usage.performance} />
            </strong>
            {range.to !== querySnapshot.range.to && (
              <>
                {' '}
                ·{' '}
                {t('usage_workspace.as_of', {
                  time: new Date(querySnapshot.asOf).toLocaleString(i18n.language, dateFormat),
                })}
              </>
            )}
          </span>
        )}
        {usage?.truncated && (
          <span title={t('throughput.partial_hint')}>{t('throughput.partial')}</span>
        )}
      </div>
      <div className={styles.snapshot}>
        {showStart && (
          <>
            <time dateTime={start.toISOString()}>
              {start.toLocaleString(i18n.language, dateFormat)}
            </time>{' '}
            –{' '}
          </>
        )}
        <time dateTime={asOf}>
          {showStart ? endLabel : t('usage_workspace.as_of', { time: endLabel })}
        </time>
      </div>
    </div>
  );
}

export function HistoryControls({
  timeRange,
  setTimeRange,
  loading,
  busy,
  refresh,
}: {
  timeRange: UsageTimeRange;
  setTimeRange: (value: UsageTimeRange) => void;
  loading: boolean;
  busy: boolean;
  refresh: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.historyActions}>
      <div className={styles.segment} role="group" aria-label={t('usage_workspace.history_range')}>
        {ranges.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={timeRange === value}
            disabled={busy}
            onClick={() => setTimeRange(value)}
          >
            {t('usage_stats.range_' + value)}
          </button>
        ))}
      </div>
      <Button
        variant="ghost"
        size="sm"
        disabled={loading || busy}
        onClick={refresh}
        aria-label={t('usage_workspace.refresh')}
        title={t('usage_workspace.refresh')}
      >
        <IconRefreshCw size={16} />
      </Button>
    </div>
  );
}

type HistoryTabsProps = {
  id: string;
  section: UsageSection;
  selectSection: (section: UsageSection) => void;
  failureResource: UseUsageDataReturn['failureResource'];
  panels: Record<UsageSection, ReactNode>;
};

export function HistoryTabs({
  id,
  section,
  selectSection,
  failureResource,
  panels,
}: HistoryTabsProps) {
  const { t, i18n } = useTranslation();
  return (
    <>
      <div className={styles.tabs} role="tablist" aria-label={t('usage_workspace.history')}>
        {sections.map((item, index) => (
          <button
            type="button"
            role="tab"
            key={item}
            id={`${id}-tab-${item}`}
            aria-controls={`${id}-panel-${item}`}
            aria-selected={section === item}
            tabIndex={section === item ? 0 : -1}
            onClick={() => selectSection(item)}
            onKeyDown={(event) => {
              const position =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? sections.length - 1
                    : event.key === 'ArrowLeft'
                      ? (index + sections.length - 1) % sections.length
                      : event.key === 'ArrowRight'
                        ? (index + 1) % sections.length
                        : -1;
              if (position < 0) return;
              event.preventDefault();
              selectSection(sections[position]);
              document.getElementById(`${id}-tab-${sections[position]}`)?.focus();
            }}
          >
            {t('usage_workspace.' + item)}
            {item === 'failures' && failureResource.status === 'ready' && failureResource.data && (
              <span>{failureResource.data.total.toLocaleString(i18n.language)}</span>
            )}
          </button>
        ))}
      </div>
      {sections.map((item) => (
        <div
          role="tabpanel"
          id={`${id}-panel-${item}`}
          aria-labelledby={`${id}-tab-${item}`}
          hidden={section !== item}
          key={item}
          tabIndex={0}
          className={styles.panel}
        >
          {panels[item]}
        </div>
      ))}
    </>
  );
}

type SummaryProps = Pick<UseUsageDataReturn, 'summaryResource' | 'error'> & { refresh: () => void };

export function SummaryState({ summaryResource, error, refresh }: SummaryProps) {
  const { t } = useTranslation();
  const state = summaryResource.status;
  const summaryMessage =
    state === 'error'
      ? error || t('usage_stats.state_error')
      : state === 'unsupported'
        ? t('usage_stats.state_unsupported')
        : state === 'disabled'
          ? t('usage_stats.state_disabled')
          : state === 'empty'
            ? t('usage_stats.state_empty')
            : t('common.loading');
  return (
    <div className={styles.empty} role={state === 'error' ? 'alert' : 'status'}>
      {summaryMessage}
      {state === 'error' && (
        <Button variant="secondary" size="sm" onClick={refresh}>
          {t('usage_workspace.retry')}
        </Button>
      )}
    </div>
  );
}

type ModelDetailsProps = Pick<
  UseUsageDataReturn,
  'usage' | 'costsResource' | 'modelPrices' | 'pricesResource' | 'loading'
>;

// Mount this section only for a ready summary while Models is active.
export function UsageModelDetails({
  usage,
  costsResource,
  modelPrices,
  pricesResource,
  loading,
}: ModelDetailsProps) {
  const modelDetails = useMemo(() => {
    const costs = costsResource.status === 'ready' ? costsResource.data : null;
    const { byApi, byModel } = costBreakdown(costs);
    return {
      hasCosts: byApi.size > 0 || byModel.size > 0,
      apis: getApiStats(usage, {}).map((item) => {
        const cost = byApi.get(item.endpoint);
        return { ...item, totalCost: cost?.amount ?? null, costStatus: cost?.status };
      }),
      models: getModelStats(usage, {}).map((item) => {
        const cost = byModel.get(item.model);
        return { ...item, cost: cost?.amount ?? null, costStatus: cost?.status };
      }),
    };
  }, [usage, costsResource]);
  const hasPrices =
    modelDetails.hasCosts ||
    Object.keys(modelPrices).length > 0 ||
    Object.keys(pricesResource.data?.media_defaults ?? {}).length > 0;
  return (
    <>
      <CostScopeNotice resource={costsResource} />
      <div className={styles.detailsGrid}>
        <ModelStatsCard modelStats={modelDetails.models} loading={loading} hasPrices={hasPrices} />
        <ApiDetailsCard apiStats={modelDetails.apis} loading={loading} hasPrices={hasPrices} />
      </div>
    </>
  );
}

type EventsProps = Pick<
  UseUsageDataReturn,
  'summaryResource' | 'authUsage' | 'detailsRange' | 'refreshDetails'
> & {
  opened: boolean;
  active: boolean;
  modelNames: string[];
};

// Keep the lookup effect mounted from the start. Opening the tab updates its gate
// without replaying a mount-time request in StrictMode.
export function UsageEvents({
  opened,
  active,
  modelNames,
  summaryResource,
  authUsage,
  detailsRange,
  refreshDetails,
}: EventsProps) {
  const config = useConfigStore((state) => state.config);
  const openaiCompatibilityConfig = config?.openaiCompatibility;
  const [openaiProvidersWithAuthIndex, setOpenaiProvidersWithAuthIndex] = useState<{
    source: OpenAIProviderConfig[] | undefined;
    providers: OpenAIProviderConfig[];
  } | null>(null);
  useEffect(() => {
    if (!opened) return;
    let cancelled = false;
    const source = openaiCompatibilityConfig;

    providersApi
      .getOpenAIProviders()
      .then((providers) => {
        if (cancelled) return;
        setOpenaiProvidersWithAuthIndex({ source, providers: providers || [] });
      })
      .catch(() => {
        if (cancelled) return;
        setOpenaiProvidersWithAuthIndex(null);
      });

    return () => {
      cancelled = true;
    };
  }, [opened, openaiCompatibilityConfig]);

  const openaiProviderState = openaiProvidersWithAuthIndex;
  const openaiProvidersForUsage =
    openaiProviderState && openaiProviderState.source === openaiCompatibilityConfig
      ? openaiProviderState.providers
      : (openaiCompatibilityConfig ?? EMPTY_PROVIDERS);
  const usage = summaryResource.data;
  const sourceNames = useMemo(() => {
    const sources = usage?.sources;
    return sources && typeof sources === 'object' && !Array.isArray(sources)
      ? Object.keys(sources)
      : [];
  }, [usage]);

  if (!opened) return null;
  return (
    <RequestEventsDetailsCard
      active={active}
      loading={summaryResource.status === 'loading'}
      geminiKeys={config?.geminiApiKeys ?? EMPTY_PROVIDERS}
      interactionsKeys={config?.interactionsApiKeys ?? EMPTY_PROVIDERS}
      claudeConfigs={config?.claudeApiKeys ?? EMPTY_PROVIDERS}
      codexConfigs={config?.codexApiKeys ?? EMPTY_PROVIDERS}
      vertexConfigs={config?.vertexApiKeys ?? EMPTY_PROVIDERS}
      openaiProviders={openaiProvidersForUsage}
      range={detailsRange}
      onRefresh={refreshDetails}
      availableModels={modelNames}
      availableSources={sourceNames}
      authSummaries={authUsage}
      availabilityStatus={summaryResource.status}
      availabilityError={summaryResource.status === 'error' ? summaryResource.error : ''}
    />
  );
}
