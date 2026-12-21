import { useState, useMemo, useEffect, useId, useRef, type RefObject } from 'react';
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
import { IconChevronDown, IconDownload, IconUpload } from '@/components/ui/icons';
import { TrafficCards } from '@/features/traffic/TrafficCards';
import { RecentRates } from '@/components/usage/RecentRates';
import { UsageTrends } from '@/components/usage/UsageTrends';
import {
  HistorySnapshot,
  HistoryControls,
  HistoryTabs,
  SummaryState,
  UsageModelDetails,
  UsageEvents,
  type UsageSection,
} from '@/components/usage/UsageHistory';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useAuthStore } from '@/stores';
import { usageConnectionKey } from '@/components/usage/hooks/useUsageAction';
import {
  PriceSettingsCard,
  CredentialStatsCard,
  ServiceHealthCard,
  FailureSummaryCard,
  useUsageData,
  type UseUsageDataReturn,
} from '@/components/usage';
import { getModelNamesFromUsage, type UsageTimeRange } from '@/utils/usage';
import styles from '@/styles/views/UsagePage.module.scss';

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

function useHistoryPreferences() {
  const [chartLines, setChartLines] = useState<string[]>(loadChartLines);
  const [timeRange, setTimeRange] = useState<UsageTimeRange>(loadTimeRange);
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

  return {
    chartLines,
    timeRange,
    setTimeRange,
    changeLines: (lines: string[]) => setChartLines(normalizeChartLines(lines)),
  };
}

function UsageHeader({
  id,
  tool,
  setTool,
  priceButtonRef,
}: {
  id: string;
  tool: Tool | null;
  setTool: (tool: Tool | null) => void;
  priceButtonRef: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation();
  return (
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
  );
}

type HistoryAction = { onClick: () => void; loading: boolean };

function HistoryManagement({
  disabled,
  exportAction,
  importAction,
  clearAction,
  importInputRef,
  handleImportChange,
}: Pick<UseUsageDataReturn, 'importInputRef' | 'handleImportChange'> & {
  disabled: boolean;
  exportAction: HistoryAction;
  importAction: HistoryAction;
  clearAction: HistoryAction;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.management}>
      <div className={styles.headerActions}>
        <Button variant="secondary" size="sm" {...exportAction} disabled={disabled}>
          <IconDownload size={15} /> {t('usage_stats.export')}
        </Button>
        <Button variant="secondary" size="sm" {...importAction} disabled={disabled}>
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
        {...clearAction}
        disabled={disabled}
      >
        {t('usage_stats.clear_usage')}
      </Button>
    </div>
  );
}

export function UsagePage() {
  const connection = useAuthStore(usageConnectionKey);
  return <UsageWorkspace key={connection} />;
}

function UsageWorkspace() {
  const { t } = useTranslation();
  const id = useId();
  const priceButtonRef = useRef<HTMLButtonElement>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [section, setSection] = useState<UsageSection>('trends');
  const [eventsOpened, setEventsOpened] = useState(false);
  const { chartLines, timeRange, setTimeRange, changeLines } = useHistoryPreferences();
  const data = useUsageData({ timeRange });
  const {
    usage,
    authResource,
    querySnapshot,
    summaryResource,
    loading,
    loadUsage,
    error,
    importInputRef,
  } = data;
  const visible = usePageTransitionLayer()?.isCurrentLayer ?? true;
  useHeaderRefresh(loadUsage, visible);

  const modelNames = useMemo(
    () =>
      Array.from(
        new Set([...getModelNamesFromUsage(usage), ...Object.keys(usage?.models ?? {})])
      ).sort((a, b) => a.localeCompare(b)),
    [usage]
  );
  const busy = data.exporting || data.importing || data.clearing;
  const refresh = () => void loadUsage().catch(() => {});
  const openPrices = () => {
    setTool('prices');
    priceButtonRef.current?.focus();
    priceButtonRef.current?.scrollIntoView({ block: 'nearest' });
  };
  const selectSection = (next: UsageSection) => {
    if (next === 'events') setEventsOpened(true);
    setSection(next);
  };
  const authUnavailable =
    authResource.status === 'disabled' || authResource.status === 'unsupported';
  const summaryState =
    summaryResource.status !== 'ready' ? (
      <SummaryState summaryResource={summaryResource} error={error} refresh={refresh} />
    ) : null;

  return (
    <div className={styles.container}>
      <UsageHeader id={id} tool={tool} setTool={setTool} priceButtonRef={priceButtonRef} />
      <div id={`${id}-prices`} hidden={tool !== 'prices'}>
        <PriceSettingsCard
          active={tool === 'prices'}
          modelNames={modelNames}
          modelPrices={data.modelPrices}
          resource={data.pricesResource}
          legacyImportAvailable={data.legacyPriceImportAvailable}
          onChanged={loadUsage}
        />
      </div>
      <div id={`${id}-data`} hidden={tool !== 'data'}>
        <HistoryManagement
          disabled={loading || busy}
          exportAction={{ onClick: data.handleExport, loading: data.exporting }}
          importAction={{ onClick: data.handleImport, loading: data.importing }}
          clearAction={{ onClick: data.handleClearUsage, loading: data.clearing }}
          importInputRef={importInputRef}
          handleImportChange={data.handleImportChange}
        />
      </div>
      <div className={styles.traffic}>
        <TrafficCards />
        <RecentRates resource={data.ratesResource} />
      </div>
      <section className={styles.history} aria-labelledby={`${id}-history`}>
        <header className={styles.historyHeader}>
          <HistorySnapshot
            id={id}
            timeRange={timeRange}
            usage={usage}
            usageMeta={data.usageMeta}
            querySnapshot={querySnapshot}
            range={section === 'events' ? data.detailsRange : querySnapshot.range}
          />
          <HistoryControls
            timeRange={timeRange}
            setTimeRange={setTimeRange}
            loading={loading}
            busy={busy}
            refresh={refresh}
          />
        </header>
        <HistoryTabs
          id={id}
          section={section}
          selectSection={selectSection}
          failureResource={data.failureResource}
          panels={{
            trends: (
              <>
                <UsageTrends
                  active={section === 'trends'}
                  chartLines={chartLines}
                  modelNames={modelNames}
                  onLines={changeLines}
                  onPrices={openPrices}
                  onRetry={refresh}
                  querySnapshot={querySnapshot}
                  summaryResource={summaryResource}
                  costsResource={data.costsResource}
                  tokensResource={data.tokensResource}
                />
                {section === 'trends' && summaryState}
              </>
            ),
            events: (
              <UsageEvents
                opened={eventsOpened}
                active={visible && section === 'events'}
                detailsRange={data.detailsRange}
                refreshDetails={data.refreshDetails}
                modelNames={modelNames}
                authUsage={data.authUsage}
                summaryResource={summaryResource}
              />
            ),
            models:
              section === 'models' &&
              (summaryState ?? (
                <UsageModelDetails
                  usage={usage}
                  loading={loading}
                  modelPrices={data.modelPrices}
                  pricesResource={data.pricesResource}
                  costsResource={data.costsResource}
                />
              )),
            credentials:
              section === 'credentials' &&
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
                  authUsage={data.authUsage}
                  loading={data.authUsageLoading}
                  error={
                    authResource.status === 'error'
                      ? authResource.error || t('usage_stats.state_error')
                      : ''
                  }
                  query={data.authQuery}
                  pagination={data.authPagination}
                  onPageChange={data.setAuthPage}
                  onPageSizeChange={data.setAuthPageSize}
                  onSearchChange={data.setAuthSearch}
                  onSortChange={data.setAuthSort}
                />
              )),
            failures: section === 'failures' && (
              <FailureSummaryCard resource={data.failureResource} />
            ),
          }}
        />
      </section>
      <ServiceHealthCard resource={data.healthResource} />
    </div>
  );
}
