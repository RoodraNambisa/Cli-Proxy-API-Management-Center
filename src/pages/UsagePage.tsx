import { useState, useMemo, useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Button } from '@/components/ui/Button';
import { IconChevronDown, IconDownload, IconRefreshCw, IconUpload } from '@/components/ui/icons';
import { TrafficCards } from '@/features/traffic/TrafficCards';
import { AverageTps } from '@/components/usage/AverageTps';
import { RecentRates } from '@/components/usage/RecentRates';
import { UsageTrends } from '@/components/usage/UsageTrends';
import { costBreakdown } from '@/utils/usage/costs';
import { CostScopeNotice } from '@/components/usage/CostScopeNotice';
import { parseTimestamp } from '@/utils/timestamp';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { providersApi } from '@/services/api';
import { useAuthStore, useConfigStore } from '@/stores';
import { usageConnectionKey } from '@/components/usage/hooks/useUsageAction';
import type { OpenAIProviderConfig } from '@/types';
import {
  ApiDetailsCard,
  ModelStatsCard,
  PriceSettingsCard,
  CredentialStatsCard,
  RequestEventsDetailsCard,
  ServiceHealthCard,
  FailureSummaryCard,
  useUsageData,
} from '@/components/usage';
import {
  getModelNamesFromUsage,
  getApiStats,
  getModelStats,
  type UsageTimeRange,
} from '@/utils/usage';
import styles from './UsagePage.module.scss';

// Register Chart.js components
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

const CHART_LINES_STORAGE_KEY = 'cli-proxy-usage-chart-lines-v1';
const TIME_RANGE_STORAGE_KEY = 'cli-proxy-usage-time-range-v1';
const DEFAULT_CHART_LINES = ['all'];
const DEFAULT_TIME_RANGE: UsageTimeRange = '24h';
const MAX_CHART_LINES = 9;
const EMPTY_PROVIDERS: never[] = [];
const ranges = ['7h', '24h', '7d', 'all'] as const;
const sections = ['trends', 'events', 'models', 'credentials', 'failures'] as const;
type Section = (typeof sections)[number];
type Tool = 'prices' | 'data';
const isUsageTimeRange = (value: unknown): value is UsageTimeRange =>
  value === '7h' || value === '24h' || value === '7d' || value === 'all';

const normalizeChartLines = (value: unknown, maxLines = MAX_CHART_LINES): string[] => {
  if (!Array.isArray(value)) {
    return DEFAULT_CHART_LINES;
  }

  const filtered = [
    ...new Set(
      value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
    ),
  ].slice(0, maxLines);

  return filtered.length ? filtered : DEFAULT_CHART_LINES;
};

const loadChartLines = (): string[] => {
  try {
    if (typeof localStorage === 'undefined') {
      return DEFAULT_CHART_LINES;
    }
    const raw = localStorage.getItem(CHART_LINES_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_CHART_LINES;
    }
    return normalizeChartLines(JSON.parse(raw));
  } catch {
    return DEFAULT_CHART_LINES;
  }
};

const loadTimeRange = (): UsageTimeRange => {
  try {
    if (typeof localStorage === 'undefined') {
      return DEFAULT_TIME_RANGE;
    }
    const raw = localStorage.getItem(TIME_RANGE_STORAGE_KEY);
    return isUsageTimeRange(raw) ? raw : DEFAULT_TIME_RANGE;
  } catch {
    return DEFAULT_TIME_RANGE;
  }
};

export function UsagePage() {
  const connection = useAuthStore(usageConnectionKey);
  return <UsageWorkspace key={connection} />;
}

function UsageWorkspace() {
  const { t, i18n } = useTranslation();
  const id = useId();
  const priceButtonRef = useRef<HTMLButtonElement>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [section, setSection] = useState<Section>('trends');
  const [eventsOpened, setEventsOpened] = useState(false);
  const config = useConfigStore((state) => state.config);
  const openaiCompatibilityConfig = config?.openaiCompatibility;
  const [openaiProvidersWithAuthIndex, setOpenaiProvidersWithAuthIndex] = useState<{
    source: OpenAIProviderConfig[] | undefined;
    providers: OpenAIProviderConfig[];
  } | null>(null);

  // Chart lines and time range state
  const [chartLines, setChartLines] = useState<string[]>(loadChartLines);
  const [timeRange, setTimeRange] = useState<UsageTimeRange>(loadTimeRange);
  // Data hook
  const {
    usage,
    authUsage,
    authResource,
    authQuery,
    authPagination,
    loading,
    authUsageLoading,
    setAuthPage,
    setAuthPageSize,
    setAuthSearch,
    setAuthSort,
    error,
    usageMeta,
    modelPrices,
    summaryResource,
    healthResource,
    failureResource,
    ratesResource,
    tokensResource,
    costsResource,
    pricesResource,
    querySnapshot,
    detailsRange,
    refreshDetails,
    legacyPriceImportAvailable,
    loadUsage,
    handleExport,
    handleImport,
    handleImportChange,
    handleClearUsage,
    importInputRef,
    exporting,
    importing,
    clearing,
  } = useUsageData({ timeRange });

  const visible = usePageTransitionLayer()?.isCurrentLayer ?? true;
  useHeaderRefresh(loadUsage, visible);

  useEffect(() => {
    if (!eventsOpened) return;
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
  }, [eventsOpened, openaiCompatibilityConfig]);

  const openaiProviderState = openaiProvidersWithAuthIndex;
  const openaiProvidersForUsage =
    openaiProviderState && openaiProviderState.source === openaiCompatibilityConfig
      ? openaiProviderState.providers
      : (openaiCompatibilityConfig ?? EMPTY_PROVIDERS);

  useEffect(() => {
    try {
      if (typeof localStorage === 'undefined') {
        return;
      }
      localStorage.setItem(CHART_LINES_STORAGE_KEY, JSON.stringify(chartLines));
    } catch {
      // Ignore storage errors.
    }
  }, [chartLines]);

  useEffect(() => {
    try {
      if (typeof localStorage === 'undefined') {
        return;
      }
      localStorage.setItem(TIME_RANGE_STORAGE_KEY, timeRange);
    } catch {
      // Ignore storage errors.
    }
  }, [timeRange]);

  const modelNames = useMemo(
    () =>
      Array.from(
        new Set([...getModelNamesFromUsage(usage), ...Object.keys(usage?.models ?? {})])
      ).sort((a, b) => a.localeCompare(b)),
    [usage]
  );
  const sourceNames = useMemo(() => {
    const sources = usage?.sources;
    return sources && typeof sources === 'object' && !Array.isArray(sources)
      ? Object.keys(sources)
      : [];
  }, [usage]);
  const modelDetails = useMemo(() => {
    if (section !== 'models' || summaryResource.status !== 'ready') return null;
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
  }, [section, usage, summaryResource.status, costsResource]);

  const range = section === 'events' ? detailsRange : querySnapshot.range;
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
  const busy = exporting || importing || clearing;
  const hasPrices =
    modelDetails?.hasCosts ||
    Object.keys(modelPrices).length > 0 ||
    Object.keys(pricesResource.data?.media_defaults ?? {}).length > 0;
  const refresh = () => void loadUsage().catch(() => {});
  const openPrices = () => {
    setTool('prices');
    priceButtonRef.current?.focus();
    priceButtonRef.current?.scrollIntoView({ block: 'nearest' });
  };
  const selectSection = (next: Section) => {
    if (next === 'events') setEventsOpened(true);
    setSection(next);
  };
  const state = summaryResource.status;
  const authUnavailable =
    authResource.status === 'disabled' || authResource.status === 'unsupported';
  const showSummaryState = (section === 'trends' || section === 'models') && state !== 'ready';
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
    <div className={styles.container}>
      <header className={styles.header}>
        <h1 className={styles.pageTitle}>{t('usage_stats.title')}</h1>
        <div className={styles.headerActions}>
          {(['prices', 'data'] as const).map((item) => (
            <button
              type="button"
              key={item}
              ref={item === 'prices' ? priceButtonRef : undefined}
              className={styles.subAction}
              aria-expanded={tool === item}
              aria-controls={`${id}-${item}`}
              onClick={() => setTool(tool === item ? null : item)}
            >
              {t(item === 'prices' ? 'usage_stats.model_price_title' : 'usage_workspace.manage')}
              <IconChevronDown size={14} />
            </button>
          ))}
        </div>
      </header>
      <div id={`${id}-prices`} hidden={tool !== 'prices'}>
        <PriceSettingsCard
          active={tool === 'prices'}
          modelNames={modelNames}
          modelPrices={modelPrices}
          resource={pricesResource}
          legacyImportAvailable={legacyPriceImportAvailable}
          onChanged={loadUsage}
        />
      </div>
      <div id={`${id}-data`} hidden={tool !== 'data'}>
        <div className={styles.management}>
          <div className={styles.headerActions}>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExport}
              loading={exporting}
              disabled={loading || busy}
            >
              <IconDownload size={15} /> {t('usage_stats.export')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleImport}
              loading={importing}
              disabled={loading || busy}
            >
              <IconUpload size={15} /> {t('usage_stats.import')}
            </Button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={handleImportChange}
            />
          </div>
          <span>{t('usage_workspace.all_history')}</span>
          <Button
            variant="ghost"
            size="sm"
            className={styles.destructive}
            onClick={handleClearUsage}
            loading={clearing}
            disabled={loading || busy}
          >
            {t('usage_stats.clear_usage')}
          </Button>
        </div>
      </div>
      <div className={styles.traffic}>
        <TrafficCards />
        <RecentRates resource={ratesResource} />
      </div>
      <section className={styles.history} aria-labelledby={`${id}-history`}>
        <header className={styles.historyHeader}>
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
                        time: new Date(querySnapshot.asOf).toLocaleString(
                          i18n.language,
                          dateFormat
                        ),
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
          <div className={styles.historyActions}>
            <div
              className={styles.segment}
              role="group"
              aria-label={t('usage_workspace.history_range')}
            >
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
        </header>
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
              {item === 'failures' &&
                failureResource.status === 'ready' &&
                failureResource.data && (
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
            {item === 'trends' && (
              <UsageTrends
                active={section === item}
                chartLines={chartLines}
                modelNames={modelNames}
                onLines={(lines) => setChartLines(normalizeChartLines(lines))}
                onPrices={openPrices}
                onRetry={refresh}
                querySnapshot={querySnapshot}
                summaryResource={summaryResource}
                costsResource={costsResource}
                tokensResource={tokensResource}
              />
            )}
            {item === 'events' && eventsOpened && (
              <RequestEventsDetailsCard
                active={visible && section === item}
                loading={loading}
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
                availabilityStatus={state}
                availabilityError={error}
              />
            )}
            {section === item && (
              <>
                {showSummaryState && (
                  <div className={styles.empty} role={state === 'error' ? 'alert' : 'status'}>
                    {summaryMessage}
                    {state === 'error' && (
                      <Button variant="secondary" size="sm" onClick={refresh}>
                        {t('usage_workspace.retry')}
                      </Button>
                    )}
                  </div>
                )}
                {item === 'models' && modelDetails && (
                  <>
                    <CostScopeNotice resource={costsResource} />
                    <div className={styles.detailsGrid}>
                      <ModelStatsCard
                        modelStats={modelDetails.models}
                        loading={loading}
                        hasPrices={hasPrices}
                      />
                      <ApiDetailsCard
                        apiStats={modelDetails.apis}
                        loading={loading}
                        hasPrices={hasPrices}
                      />
                    </div>
                  </>
                )}
                {item === 'credentials' &&
                  (authUnavailable ? (
                    <div className={styles.hint}>
                      {t(
                        authResource.status === 'disabled'
                          ? 'usage_stats.state_disabled'
                          : 'usage_stats.state_unsupported'
                      )}
                    </div>
                  ) : (
                    <CredentialStatsCard
                      key={querySnapshot.asOf}
                      range={querySnapshot.range}
                      authUsage={authUsage}
                      loading={authUsageLoading}
                      error={
                        authResource.status === 'error'
                          ? authResource.error || t('usage_stats.state_error')
                          : ''
                      }
                      query={authQuery}
                      pagination={authPagination}
                      onPageChange={setAuthPage}
                      onPageSizeChange={setAuthPageSize}
                      onSearchChange={setAuthSearch}
                      onSortChange={setAuthSort}
                    />
                  ))}
                {item === 'failures' && <FailureSummaryCard resource={failureResource} />}
              </>
            )}
          </div>
        ))}
      </section>
      <ServiceHealthCard resource={healthResource} />
    </div>
  );
}
