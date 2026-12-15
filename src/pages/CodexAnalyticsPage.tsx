import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
  type ChartOptions,
  type TooltipItem,
} from 'chart.js';
import { Bar, Line } from 'react-chartjs-2';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { credentialHints, credentialLabel } from '@/features/authFiles/components/credentialLabels';
import { IconChevronLeft, IconInfo, IconRefreshCw } from '@/components/ui/icons';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { authFilesApi, fetchCodexAnalytics } from '@/services/api';
import { useAuthStore, useThemeStore } from '@/stores';
import type {
  AuthFileItem,
  AuthFilesResponse,
  CodexAnalyticsSeriesDataset,
  CodexAnalyticsViewModel,
} from '@/types';
import { buildChartOptions } from '@/utils/usage/chartConfig';
import { normalizeAuthIndex } from '@/utils/usage';
import { resolveCodexChatgptAccountId } from '@/utils/quota/resolvers';
import { isCodexFile, isDisabledAuthFile } from '@/utils/quota/validators';
import styles from './CodexAnalyticsPage.module.scss';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Tooltip,
  Legend,
  Filler
);

type RangePreset = '7d' | '30d' | 'custom';
type SurfaceMetric = 'credits' | 'tokens' | 'turns' | 'threads' | 'percent';
type ModelMetric = 'percent' | 'credits' | 'turns' | 'threads';

const SELECTED_AUTH_STORAGE_KEY = 'cli-proxy-codex-analytics-auth-v1';
const SURFACE_METRIC_STORAGE_KEY = 'cli-proxy-codex-analytics-surface-metric-v1';
const MODEL_METRIC_STORAGE_KEY = 'cli-proxy-codex-analytics-model-metric-v1';
const DEFAULT_RANGE_PRESET: RangePreset = '30d';
const USD_PER_CREDIT = 0.04;
const SURFACE_METRICS: SurfaceMetric[] = ['credits', 'tokens', 'turns', 'threads', 'percent'];
const MODEL_METRICS: ModelMetric[] = ['percent', 'credits', 'turns', 'threads'];

const padDatePart = (value: number): string => String(value).padStart(2, '0');

const formatDate = (date: Date): string =>
  `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}`;

const createRelativeRange = (days: number) => {
  const end = new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));
  return {
    startDate: formatDate(start),
    endDate: formatDate(end),
  };
};

const getStoredSelectedAuth = (): string => {
  try {
    return localStorage.getItem(SELECTED_AUTH_STORAGE_KEY) || '';
  } catch {
    return '';
  }
};

const storeSelectedAuth = (value: string) => {
  try {
    if (value) {
      localStorage.setItem(SELECTED_AUTH_STORAGE_KEY, value);
    } else {
      localStorage.removeItem(SELECTED_AUTH_STORAGE_KEY);
    }
  } catch {
    // Ignore unavailable localStorage.
  }
};

const getStoredChoice = <T extends string>(
  key: string,
  allowedValues: readonly T[],
  fallback: T
): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw && allowedValues.includes(raw as T) ? (raw as T) : fallback;
  } catch {
    return fallback;
  }
};

const storeChoice = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore unavailable localStorage.
  }
};

const getAuthFileKey = (file: AuthFileItem): string =>
  normalizeAuthIndex(file.auth_index ?? file.authIndex) || '';

const codexQuery = {
  provider: 'codex',
  // listPaged sends the source filter only when includeConfig is set.
  source: 'file',
  includeConfig: true,
  enabledOnly: true,
  pageSize: 20,
  page: 1,
} as const;

const availableFiles = (response: AuthFilesResponse) =>
  response.files.filter((file) => isCodexFile(file) && !isDisabledAuthFile(file));

const buildAuthLabel = (file: AuthFileItem) => {
  const name = credentialLabel(file, 'Codex', getAuthFileKey(file));
  const email = file.email?.trim();
  return email && !name.includes(email) ? email + ' · ' + name : name;
};

function CodexCredentialSelect({
  initial,
  selected,
  onSelect,
  disabled,
}: {
  initial: AuthFilesResponse;
  selected: AuthFileItem | null;
  onSelect: (file: AuthFileItem) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const descriptionId = useId();
  const [query, setQuery] = useState({ search: '', page: 1 });
  const [result, setResult] = useState<{ query: typeof query; data?: AuthFilesResponse }>();
  const search = query.search.trim();
  const remote = initial.pagination?.enabled && (initial.pagination.total_pages ?? 1) > 1;
  const lookup = remote && (search !== '' || query.page > 1);
  const response = lookup ? (result?.query === query ? result.data : undefined) : initial;
  const pending = lookup && result?.query !== query;
  const page = response?.pagination?.page ?? query.page;
  const pages = response?.pagination?.total_pages ?? 1;

  useEffect(() => {
    if (!lookup) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await authFilesApi.listPaged(
          { ...codexQuery, search, page: query.page },
          undefined,
          abort.signal
        );
        if (!abort.signal.aborted) setResult({ query, data });
      } catch {
        if (!abort.signal.aborted) setResult({ query });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [lookup, query, search]);

  const files = response ? availableFiles(response).filter((file) => getAuthFileKey(file)) : [];
  const selectedKey = selected ? getAuthFileKey(selected) : '';
  // An off-page selection can have the same name as a search result.
  const choices =
    selected && !files.some((file) => getAuthFileKey(file) === selectedKey)
      ? [...files, selected]
      : files;
  const entries = choices.map((file) => ({
    id: getAuthFileKey(file),
    label: buildAuthLabel(file),
    description: file.routing_alias,
  }));
  const hints = credentialHints(entries);
  const labels = entries.map(({ label }, i) => [label, hints[i]].filter(Boolean).join(' · '));
  const needle = search.toLowerCase();
  const options = files
    .map((file, i) => ({ value: getAuthFileKey(file), label: labels[i] }))
    .filter(
      ({ label, value }, i) =>
        remote ||
        !needle ||
        [label, value, files[i].name].some((text) => text.toLowerCase().includes(needle))
    );
  const selectedLabel =
    labels[entries.findIndex(({ id }) => id === selectedKey)] ||
    t('codex_analytics.auth_placeholder');
  const searchLabel = t('codex_analytics.auth_search');
  const matches = remote ? response?.total ?? options.length : options.length;

  return (
    <div className={styles.authPicker}>
      <Input
        type="search"
        aria-label={searchLabel}
        placeholder={searchLabel}
        value={query.search}
        onChange={(event) => setQuery({ search: event.target.value, page: 1 })}
      />
      <div
        className={styles.authSelect}
        title={[selectedLabel, selectedKey].filter(Boolean).join(' · ')}
      >
        <Select
          value={selectedKey}
          options={options}
          onChange={(value) => {
            const file = files.find((item) => getAuthFileKey(item) === value);
            if (file && value !== selectedKey) onSelect(file);
          }}
          placeholder={selectedLabel}
          disabled={disabled || !options.length}
          ariaLabel={t('codex_analytics.auth_label')}
          ariaDescribedBy={descriptionId}
        />
        <span id={descriptionId} hidden>
          {selectedLabel}
        </span>
      </div>
      {(search || pages > 1 || lookup) && (
        <div className={styles.authResults}>
          <span role="status">
            {pending
              ? t('common.loading')
              : !response
                ? t('codex_analytics.load_failed')
                : t('codex_analytics.auth_matches', { count: matches })}
          </span>
          {!pending && !response && (
            <Button size="sm" variant="ghost" onClick={() => setQuery({ ...query })}>
              {t('common.refresh')}
            </Button>
          )}
          {pages > 1 && (
            <>
              <Button
                size="sm"
                variant="ghost"
                disabled={page <= 1}
                onClick={() => setQuery({ ...query, page: page - 1 })}
              >
                {t('codex_analytics.auth_previous')}
              </Button>
              <span>{page} / {pages}</span>
              <Button
                size="sm"
                variant="ghost"
                disabled={page >= pages}
                onClick={() => setQuery({ ...query, page: page + 1 })}
              >
                {t('codex_analytics.auth_next')}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const hexToRgba = (color: string, alpha: number): string => {
  const normalized = color.replace('#', '');
  if (normalized.length !== 6) return color;
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const formatNumber = (value: number, options?: Intl.NumberFormatOptions): string =>
  new Intl.NumberFormat(undefined, options).format(value);

const formatCredits = (value: number): string =>
  formatNumber(value, { maximumFractionDigits: value >= 100 ? 0 : 2 });

const formatUsd = (value: number): string =>
  new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: value >= 100 ? 0 : 2,
  }).format(value);

const formatChartNumber = (value: unknown): string => {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return String(value ?? '');
  return formatNumber(numeric, {
    maximumFractionDigits: Math.abs(numeric) >= 10 ? 0 : 2,
  });
};

const formatChartLabel = (
  context: TooltipItem<'line'> | TooltipItem<'bar'>,
  valueSuffix: string
): string => {
  const dataset = context.dataset as { label?: string; description?: string };
  const name = dataset.description
    ? `${dataset.label ?? ''} (${dataset.description})`
    : dataset.label;
  const label = name ? `${name}: ` : '';
  return `${label}${formatChartNumber(context.parsed.y)}${valueSuffix}`;
};

const buildChartMinWidth = (labelCount: number, isMobile: boolean): string | undefined => {
  if (labelCount <= 14) return undefined;
  return `${Math.min(labelCount * (isMobile ? 40 : 32), 3200)}px`;
};

const buildStackedLineOptions = ({
  labels,
  isDark,
  isMobile,
  valueSuffix = '',
}: {
  labels: string[];
  isDark: boolean;
  isMobile: boolean;
  valueSuffix?: string;
}): ChartOptions<'line'> => {
  const base = buildChartOptions({ period: 'day', labels, isDark, isMobile });
  const baseTooltip = typeof base.plugins?.tooltip === 'object' ? base.plugins.tooltip : {};
  const baseYScale = base.scales?.y ?? {};
  return {
    ...base,
    plugins: {
      ...base.plugins,
      tooltip: {
        ...baseTooltip,
        callbacks: {
          ...baseTooltip.callbacks,
          label: (context) => formatChartLabel(context, valueSuffix),
        },
      },
    },
    scales: {
      ...base.scales,
      y: {
        ...baseYScale,
        stacked: true,
        beginAtZero: true,
        ticks: {
          ...baseYScale.ticks,
          callback: (value) => `${formatChartNumber(value)}${valueSuffix}`,
        },
      },
    },
  };
};

const buildStackedBarOptions = ({
  labels,
  isDark,
  isMobile,
  valueSuffix = '',
}: {
  labels: string[];
  isDark: boolean;
  isMobile: boolean;
  valueSuffix?: string;
}): ChartOptions<'bar'> => {
  const tickFontSize = isMobile ? 10 : 12;
  const maxTickLabelCount = isMobile ? 6 : 10;
  const gridColor = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(17, 24, 39, 0.06)';
  const axisBorderColor = isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(17, 24, 39, 0.10)';
  const tickColor = isDark ? 'rgba(255, 255, 255, 0.72)' : 'rgba(17, 24, 39, 0.72)';
  const tooltipBg = isDark ? 'rgba(17, 24, 39, 0.92)' : 'rgba(255, 255, 255, 0.98)';
  const tooltipTitle = isDark ? '#ffffff' : '#111827';
  const tooltipBody = isDark ? 'rgba(255, 255, 255, 0.86)' : '#374151';
  const tooltipBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(17, 24, 39, 0.10)';

  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: tooltipBg,
        titleColor: tooltipTitle,
        bodyColor: tooltipBody,
        borderColor: tooltipBorder,
        borderWidth: 1,
        padding: 10,
        displayColors: true,
        callbacks: {
          label: (context) => formatChartLabel(context, valueSuffix),
        },
      },
    },
    scales: {
      x: {
        stacked: true,
        grid: { color: gridColor, drawTicks: false },
        border: { color: axisBorderColor },
        ticks: {
          color: tickColor,
          font: { size: tickFontSize },
          autoSkip: true,
          maxRotation: isMobile ? 0 : 45,
          maxTicksLimit: maxTickLabelCount,
          callback: (value) => {
            const index = typeof value === 'number' ? value : Number(value);
            const raw = Number.isFinite(index) && labels[index] ? labels[index] : String(value);
            if (!isMobile) return raw;
            const parts = raw.split('-');
            return parts.length === 3 ? `${parts[1]}-${parts[2]}` : raw;
          },
        },
      },
      y: {
        stacked: true,
        beginAtZero: true,
        grid: { color: gridColor },
        border: { color: axisBorderColor },
        ticks: {
          color: tickColor,
          font: { size: tickFontSize },
          callback: (value) => `${formatChartNumber(value)}${valueSuffix}`,
        },
      },
    },
  };
};

const filterSeries = (
  series: CodexAnalyticsSeriesDataset[] | undefined,
  activeKey: string | null
): CodexAnalyticsSeriesDataset[] => {
  const resolvedSeries = series ?? [];
  if (!activeKey) return resolvedSeries;
  return resolvedSeries.filter((item) => item.key === activeKey);
};

function SeriesLegend({
  series,
  activeKey,
  onToggle,
}: {
  series: CodexAnalyticsSeriesDataset[];
  activeKey: string | null;
  onToggle: (key: string) => void;
}) {
  return (
    <div className={styles.chartLegend}>
      {series.map((item) => {
        const isActive = activeKey === item.key;
        const isMuted = Boolean(activeKey) && !isActive;
        const title = item.description ? `${item.label} (${item.description})` : item.label;
        return (
          <button
            type="button"
            className={[
              styles.legendItem,
              isActive ? styles.legendItemActive : '',
              isMuted ? styles.legendItemMuted : '',
            ]
              .filter(Boolean)
              .join(' ')}
            key={item.key}
            title={title}
            aria-pressed={isActive}
            onClick={() => onToggle(item.key)}
          >
            <span className={styles.legendDot} style={{ backgroundColor: item.color }} />
            <span className={styles.legendLabel}>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  return (
    <div className={styles.metricToggle} role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          className={styles.metricToggleButton}
          disabled={disabled}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function ChartFrame({
  title,
  description,
  action,
  series,
  activeKey,
  onToggle,
  minWidth,
  emptyMessage,
  children,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  series: CodexAnalyticsSeriesDataset[];
  activeKey: string | null;
  onToggle: (key: string) => void;
  minWidth?: string;
  emptyMessage?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const descriptionId = useId();
  const [showInfo, setShowInfo] = useState(false);

  return (
    <section className={styles.chart} aria-labelledby={titleId}>
      <div className={styles.chartHeader}>
        <div className={styles.chartTitle}>
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className={styles.iconButton}
            aria-label={`${title} · ${t('common.info')}`}
            aria-controls={descriptionId}
            aria-expanded={showInfo}
            title={t('common.info')}
            onClick={() => setShowInfo((open) => !open)}
          >
            <IconInfo size={15} aria-hidden />
          </button>
        </div>
        {action}
      </div>
      <p id={descriptionId} className={styles.description} hidden={!showInfo}>
        {description}
      </p>
      {series.length ? (
        <>
          <SeriesLegend series={series} activeKey={activeKey} onToggle={onToggle} />
          <div className={styles.chartScroller} tabIndex={minWidth ? 0 : undefined}>
            <div className={styles.chartCanvas} style={{ minWidth }}>
              {children}
            </div>
          </div>
        </>
      ) : (
        <p className={styles.chartEmpty}>{emptyMessage ?? t('codex_analytics.no_data')}</p>
      )}
    </section>
  );
}

export function CodexAnalyticsPage() {
  const generation = useAuthStore((state) => state.connectionGeneration);
  const [params] = useSearchParams();
  const linkedIndex = (params.get('auth_index') || params.get('authIndex') || '').trim();
  return <CodexAnalytics key={generation + ':' + linkedIndex} linkedIndex={linkedIndex} />;
}

function CodexAnalytics({ linkedIndex }: { linkedIndex: string }) {
  const { t } = useTranslation();
  const current = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const isMobile = useMediaQuery('(max-width: 768px)');
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const resolvedTheme = useThemeStore((state) => state.resolvedTheme);
  const isDark = resolvedTheme === 'dark';
  const defaultRange = useMemo(() => createRelativeRange(30), []);
  const requestIdRef = useRef(0);
  const loadingRef = useRef(false);

  const lookupRef = useRef<AbortController | null>(null);
  const [firstPage, setFirstPage] = useState<AuthFilesResponse | null>(null);
  const [allCodexDisabled, setAllCodexDisabled] = useState(false);
  const [selectedFile, setSelectedFile] = useState<AuthFileItem | null>(null);
  const selectedAuthKey = selectedFile ? getAuthFileKey(selectedFile) : '';
  const [rangePreset, setRangePreset] = useState<RangePreset>(DEFAULT_RANGE_PRESET);
  const [customStartDate, setCustomStartDate] = useState(defaultRange.startDate);
  const [customEndDate, setCustomEndDate] = useState(defaultRange.endDate);
  const [data, setData] = useState<CodexAnalyticsViewModel | null>(null);
  const [loading, setLoading] = useState(false);
  const [filesLoading, setFilesLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastRefresh, setLastRefresh] = useState<{ authKey: string; time: Date } | null>(null);
  const [surfaceFilterKey, setSurfaceFilterKey] = useState<string | null>(null);
  const [modelFilterKey, setModelFilterKey] = useState<string | null>(null);
  const [tokenFilterKey, setTokenFilterKey] = useState<string | null>(null);
  const [skillFilterKey, setSkillFilterKey] = useState<string | null>(null);
  const [pluginFilterKey, setPluginFilterKey] = useState<string | null>(null);
  const [surfaceMetric, setSurfaceMetric] = useState<SurfaceMetric>(() =>
    getStoredChoice(SURFACE_METRIC_STORAGE_KEY, SURFACE_METRICS, 'credits')
  );
  const [modelMetric, setModelMetric] = useState<ModelMetric>(() =>
    getStoredChoice(MODEL_METRIC_STORAGE_KEY, MODEL_METRICS, 'turns')
  );

  const dateRange = useMemo(() => {
    if (rangePreset === '7d') return createRelativeRange(7);
    if (rangePreset === '30d') return createRelativeRange(30);
    return { startDate: customStartDate, endDate: customEndDate };
  }, [customEndDate, customStartDate, rangePreset]);

  const rangeError = useMemo(() => {
    if (rangePreset !== 'custom') return '';
    if (!customStartDate || !customEndDate) return t('codex_analytics.invalid_range');
    if (customStartDate > customEndDate) return t('codex_analytics.invalid_range');
    return '';
  }, [customEndDate, customStartDate, rangePreset, t]);

  const rangeOptions = useMemo<Array<{ value: RangePreset; label: string }>>(
    () => [
      { value: '7d', label: t('codex_analytics.range_7d') },
      { value: '30d', label: t('codex_analytics.range_30d') },
      { value: 'custom', label: t('codex_analytics.range_custom') },
    ],
    [t]
  );

  const connected = connectionStatus === 'connected';
  const canRequestAnalytics = connected && !rangeError && Boolean(selectedFile);
  const refreshDisabled = loading || !canRequestAnalytics;

  const loadAuthFiles = useCallback(async () => {
    lookupRef.current?.abort();
    const abort = new AbortController();
    lookupRef.current = abort;
    setFilesLoading(true);
    setError('');
    try {
      const response = await authFilesApi.listPaged(codexQuery, undefined, abort.signal);
      if (abort.signal.aborted) return;
      const { files, pagination } = response;
      const nextFiles = availableFiles(response);
      const complete =
        (response.total === undefined || response.total === files.length) &&
        (!pagination?.enabled || (pagination.page === 1 && pagination.total_pages === 1));
      const preferred = linkedIndex || getStoredSelectedAuth();
      const exact = (file: AuthFileItem) => getAuthFileKey(file) === preferred;
      let match = preferred ? nextFiles.find(exact) : undefined;
      if (preferred && !match && !complete && pagination?.enabled) {
        const result = await authFilesApi.listPaged(
          { ...codexQuery, search: preferred },
          undefined,
          abort.signal
        );
        if (abort.signal.aborted) return;
        match = availableFiles(result).find(exact);
      }
      let allDisabled = complete && !nextFiles.length && files.some(isCodexFile);
      if (pagination?.enabled && response.total === 0) {
        const disabled = await authFilesApi.listPaged(
          { ...codexQuery, enabledOnly: false, disabledOnly: true, pageSize: 1 },
          undefined,
          abort.signal
        );
        if (abort.signal.aborted) return;
        allDisabled = disabled.files.some((file) => isCodexFile(file) && isDisabledAuthFile(file));
      }
      setAllCodexDisabled(allDisabled);
      setFirstPage(response);
      const first = nextFiles.find((file) => getAuthFileKey(file));
      setSelectedFile((preferred ? match : first) ?? null);
      if (preferred && !match && (first || linkedIndex)) {
        setError(t('codex_analytics.auth_unavailable'));
      } else if (nextFiles.length && !first && !match) {
        setError(t('codex_analytics.missing_auth_index'));
      }
    } catch (err: unknown) {
      if (abort.signal.aborted) return;
      const message = err instanceof Error ? err.message : t('codex_analytics.load_failed');
      setError(message);
    } finally {
      if (!abort.signal.aborted) setFilesLoading(false);
    }
  }, [linkedIndex, t]);

  const loadAnalytics = useCallback(async () => {
    if (connectionStatus !== 'connected' || rangeError || !selectedFile) return;
    if (loadingRef.current) return;

    const authIndex = normalizeAuthIndex(selectedFile.auth_index ?? selectedFile.authIndex);
    if (!authIndex) {
      setError(t('codex_analytics.missing_auth_index'));
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    loadingRef.current = true;
    setLoading(true);
    setError('');

    try {
      const nextData = await fetchCodexAnalytics({
        authIndex,
        accountId: resolveCodexChatgptAccountId(selectedFile) || undefined,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
      });
      if (requestIdRef.current !== requestId) return;
      setData(nextData);
      setLastRefresh({ authKey: getAuthFileKey(selectedFile), time: new Date() });
    } catch (err: unknown) {
      if (requestIdRef.current !== requestId) return;
      const message = err instanceof Error ? err.message : t('codex_analytics.load_failed');
      setError(message);
    } finally {
      if (requestIdRef.current === requestId) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, [connectionStatus, dateRange.endDate, dateRange.startDate, rangeError, selectedFile, t]);

  useHeaderRefresh(
    selectedFile ? loadAnalytics : loadAuthFiles,
    current && connected && !filesLoading && !rangeError
  );

  useEffect(() => {
    if (connected) void loadAuthFiles();
    return () => lookupRef.current?.abort();
  }, [connected, loadAuthFiles]);

  useEffect(() => {
    if (selectedAuthKey) storeSelectedAuth(selectedAuthKey);
  }, [selectedAuthKey]);

  useEffect(() => {
    storeChoice(SURFACE_METRIC_STORAGE_KEY, surfaceMetric);
  }, [surfaceMetric]);

  useEffect(() => {
    storeChoice(MODEL_METRIC_STORAGE_KEY, modelMetric);
  }, [modelMetric]);

  useEffect(() => {
    if (filesLoading || !canRequestAnalytics) return;
    loadAnalytics();
  }, [
    canRequestAnalytics,
    dateRange.endDate,
    dateRange.startDate,
    filesLoading,
    loadAnalytics,
    selectedAuthKey,
  ]);

  const chartMinWidth = buildChartMinWidth(data?.labels.length ?? 0, isMobile);
  const surfaceMetricOptions = useMemo(
    () =>
      SURFACE_METRICS.map((value) => ({
        value,
        label: t(`codex_analytics.metric_${value}`),
      })),
    [t]
  );
  const modelMetricOptions = useMemo(
    () =>
      MODEL_METRICS.map((value) => ({
        value,
        label: t(`codex_analytics.metric_${value}`),
      })),
    [t]
  );
  const surfaceAllSeries = useMemo(() => {
    if (!data) return [];
    if (surfaceMetric === 'credits') return data.clientCreditSeries;
    if (surfaceMetric === 'tokens') return data.clientTokenSeries;
    if (surfaceMetric === 'turns') return data.clientTurnSeries;
    if (surfaceMetric === 'threads') return data.clientThreadSeries;
    return data.surfacePercentSeries;
  }, [data, surfaceMetric]);
  const modelAllSeries = useMemo(() => {
    if (!data) return [];
    if (modelMetric === 'credits') return data.modelActualCreditSeries;
    if (modelMetric === 'turns') return data.modelTurnSeries;
    if (modelMetric === 'threads') return data.modelThreadSeries;
    return data.modelPercentSeries;
  }, [data, modelMetric]);
  const tokenBreakdownSeries = useMemo(
    () =>
      (data?.tokenBreakdownSeries ?? []).map((series) => ({
        ...series,
        label: t(`codex_analytics.${series.key}`),
      })),
    [data?.tokenBreakdownSeries, t]
  );
  const visibleSurfaceSeries = useMemo(
    () => filterSeries(surfaceAllSeries, surfaceFilterKey),
    [surfaceAllSeries, surfaceFilterKey]
  );
  const visibleModelSeries = useMemo(
    () => filterSeries(modelAllSeries, modelFilterKey),
    [modelAllSeries, modelFilterKey]
  );
  const visibleTokenSeries = useMemo(
    () => filterSeries(tokenBreakdownSeries, tokenFilterKey),
    [tokenBreakdownSeries, tokenFilterKey]
  );
  const visibleSkillSeries = useMemo(
    () => filterSeries(data?.skillInvocationSeries, skillFilterKey),
    [data?.skillInvocationSeries, skillFilterKey]
  );
  const visiblePluginSeries = useMemo(
    () => filterSeries(data?.pluginInvocationSeries, pluginFilterKey),
    [data?.pluginInvocationSeries, pluginFilterKey]
  );

  useEffect(() => {
    if (!surfaceAllSeries.some((item) => item.key === surfaceFilterKey)) {
      setSurfaceFilterKey(null);
    }
    if (!modelAllSeries.some((item) => item.key === modelFilterKey)) {
      setModelFilterKey(null);
    }
    if (!tokenBreakdownSeries.some((item) => item.key === tokenFilterKey)) {
      setTokenFilterKey(null);
    }
    if (!data?.skillInvocationSeries.some((item) => item.key === skillFilterKey)) {
      setSkillFilterKey(null);
    }
    if (!data?.pluginInvocationSeries.some((item) => item.key === pluginFilterKey)) {
      setPluginFilterKey(null);
    }
  }, [
    data,
    modelAllSeries,
    modelFilterKey,
    pluginFilterKey,
    skillFilterKey,
    surfaceAllSeries,
    surfaceFilterKey,
    tokenBreakdownSeries,
    tokenFilterKey,
  ]);

  const toggleSurfaceFilter = useCallback(
    (key: string) => setSurfaceFilterKey((current) => (current === key ? null : key)),
    []
  );
  const toggleModelFilter = useCallback(
    (key: string) => setModelFilterKey((current) => (current === key ? null : key)),
    []
  );
  const toggleTokenFilter = useCallback(
    (key: string) => setTokenFilterKey((current) => (current === key ? null : key)),
    []
  );
  const toggleSkillFilter = useCallback(
    (key: string) => setSkillFilterKey((current) => (current === key ? null : key)),
    []
  );
  const togglePluginFilter = useCallback(
    (key: string) => setPluginFilterKey((current) => (current === key ? null : key)),
    []
  );

  const surfaceChartData = useMemo(
    () => ({
      labels: data?.labels ?? [],
      datasets:
        visibleSurfaceSeries.map((series) => ({
          label: series.label,
          description: series.description,
          data: series.values,
          stack: 'surface',
          backgroundColor: hexToRgba(series.color, 0.82),
          borderColor: series.color,
          borderWidth: 1,
          borderRadius: 3,
          maxBarThickness: 32,
        })) ?? [],
    }),
    [data?.labels, visibleSurfaceSeries]
  );

  const modelChartData = useMemo(
    () => ({
      labels: data?.labels ?? [],
      datasets:
        visibleModelSeries.map((series) => ({
          label: series.label,
          description: series.description,
          data: series.values,
          borderColor: series.color,
          backgroundColor: hexToRgba(series.color, 0.18),
          fill: true,
          tension: 0.35,
          pointRadius: isMobile ? 0 : 2,
        })) ?? [],
    }),
    [data?.labels, isMobile, visibleModelSeries]
  );

  const tokenChartData = useMemo(
    () => ({
      labels: data?.labels ?? [],
      datasets:
        visibleTokenSeries.map((series) => ({
          label: series.label,
          description: series.description,
          data: series.values,
          stack: 'tokens',
          backgroundColor: hexToRgba(series.color, 0.76),
          borderColor: series.color,
          borderWidth: 1,
          borderRadius: 3,
          maxBarThickness: 32,
        })) ?? [],
    }),
    [data?.labels, visibleTokenSeries]
  );

  const skillChartData = useMemo(
    () => ({
      labels: data?.labels ?? [],
      datasets:
        visibleSkillSeries.map((series) => ({
          label: series.label,
          description: series.description,
          data: series.values,
          borderColor: series.color,
          backgroundColor: hexToRgba(series.color, 0.16),
          fill: true,
          tension: 0.35,
          pointRadius: isMobile ? 0 : 2,
        })) ?? [],
    }),
    [data?.labels, isMobile, visibleSkillSeries]
  );

  const pluginChartData = useMemo(
    () => ({
      labels: data?.labels ?? [],
      datasets:
        visiblePluginSeries.map((series) => ({
          label: series.label,
          description: series.description,
          data: series.values,
          borderColor: series.color,
          backgroundColor: hexToRgba(series.color, 0.16),
          fill: true,
          tension: 0.35,
          pointRadius: isMobile ? 0 : 2,
        })) ?? [],
    }),
    [data?.labels, isMobile, visiblePluginSeries]
  );

  const percentBarOptions = useMemo(
    () =>
      buildStackedBarOptions({ labels: data?.labels ?? [], isDark, isMobile, valueSuffix: '%' }),
    [data?.labels, isDark, isMobile]
  );

  const creditsBarOptions = useMemo(
    () =>
      buildStackedBarOptions({
        labels: data?.labels ?? [],
        isDark,
        isMobile,
        valueSuffix: t('codex_analytics.credits_suffix'),
      }),
    [data?.labels, isDark, isMobile, t]
  );

  const tokenBarOptions = useMemo(
    () =>
      buildStackedBarOptions({
        labels: data?.labels ?? [],
        isDark,
        isMobile,
        valueSuffix: t('codex_analytics.tokens_suffix'),
      }),
    [data?.labels, isDark, isMobile, t]
  );

  const countBarOptions = useMemo(
    () =>
      buildStackedBarOptions({
        labels: data?.labels ?? [],
        isDark,
        isMobile,
        valueSuffix: t('codex_analytics.count_suffix'),
      }),
    [data?.labels, isDark, isMobile, t]
  );

  const percentLineOptions = useMemo(
    () =>
      buildStackedLineOptions({ labels: data?.labels ?? [], isDark, isMobile, valueSuffix: '%' }),
    [data?.labels, isDark, isMobile]
  );

  const creditsLineOptions = useMemo(
    () =>
      buildStackedLineOptions({
        labels: data?.labels ?? [],
        isDark,
        isMobile,
        valueSuffix: t('codex_analytics.credits_suffix'),
      }),
    [data?.labels, isDark, isMobile, t]
  );

  const countLineOptions = useMemo(
    () =>
      buildStackedLineOptions({
        labels: data?.labels ?? [],
        isDark,
        isMobile,
        valueSuffix: t('codex_analytics.count_suffix'),
      }),
    [data?.labels, isDark, isMobile, t]
  );

  const surfaceChartOptions =
    surfaceMetric === 'percent'
      ? percentBarOptions
      : surfaceMetric === 'credits'
        ? creditsBarOptions
        : surfaceMetric === 'tokens'
          ? tokenBarOptions
          : countBarOptions;
  const modelChartOptions =
    modelMetric === 'percent'
      ? percentLineOptions
      : modelMetric === 'credits'
        ? creditsLineOptions
        : countLineOptions;
  const surfaceDescription = t(`codex_analytics.surface_metric_${surfaceMetric}_unit`);
  const modelDescription = t(`codex_analytics.model_metric_${modelMetric}_unit`);
  const modelActualCreditsEmpty =
    modelMetric === 'credits' && data && modelAllSeries.length === 0
      ? t('codex_analytics.model_actual_credits_empty')
      : undefined;

  const summaryCards = [
    {
      key: 'credits',
      label: t('codex_analytics.summary_credits'),
      value: data ? formatCredits(data.totals.credits) : '-',
      detail: data
        ? t('codex_analytics.summary_credits_usd', {
            amount: formatUsd(data.totals.credits * USD_PER_CREDIT),
          })
        : '',
      footnote: t('codex_analytics.summary_credits_rate'),
    },
    {
      key: 'turns',
      label: t('codex_analytics.summary_turns'),
      value: data ? formatNumber(data.totals.turns) : '-',
    },
    {
      key: 'threads',
      label: t('codex_analytics.summary_threads'),
      value: data ? formatNumber(data.totals.threads) : '-',
    },
    {
      key: 'tokens',
      label: t('codex_analytics.summary_tokens'),
      value: data ? formatNumber(data.totals.textTotalTokens) : '-',
    },
  ];

  // Keep the previous report while refreshing only if it belongs to these filters.
  const lastRefreshedAt =
    lastRefresh?.authKey === selectedAuthKey &&
    data?.startDate === dateRange.startDate &&
    data.endDate === dateRange.endDate
      ? lastRefresh.time
      : null;
  const lastUpdatedText = lastRefreshedAt
    ? t('codex_analytics.last_updated', {
        time: lastRefreshedAt.toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }),
      })
    : '';

  const filters = (
    <div className={styles.filters}>
      <div className={styles.filterRow}>
        {firstPage && (
          <CodexCredentialSelect
            initial={firstPage}
            selected={selectedFile}
            onSelect={setSelectedFile}
            disabled={loading}
          />
        )}
        <SegmentedControl
          value={rangePreset}
          options={rangeOptions}
          onChange={setRangePreset}
          disabled={loading || filesLoading}
          ariaLabel={t('codex_analytics.range_label')}
        />
        <div className={styles.refresh}>
          {lastUpdatedText && <span aria-live="polite">{lastUpdatedText}</span>}
          <button
            type="button"
            className={styles.iconButton}
            onClick={loadAnalytics}
            disabled={refreshDisabled || filesLoading}
            aria-label={t('codex_analytics.refresh')}
            title={t('codex_analytics.refresh')}
          >
            {loading ? (
              <span className="loading-spinner" aria-hidden />
            ) : (
              <IconRefreshCw size={16} aria-hidden />
            )}
          </button>
        </div>
      </div>
      {rangePreset === 'custom' && (
        <div className={styles.dateRow} title={t('codex_analytics.custom_range_hint')}>
          <Input
            type="date"
            label={t('codex_analytics.start_date')}
            value={customStartDate}
            readOnly={loading}
            onChange={(event) => setCustomStartDate(event.target.value)}
          />
          <Input
            type="date"
            label={t('codex_analytics.end_date')}
            value={customEndDate}
            readOnly={loading}
            onChange={(event) => setCustomEndDate(event.target.value)}
            error={rangeError || undefined}
          />
        </div>
      )}
    </div>
  );

  const hasTrends =
    data &&
    [
      data.clientCreditSeries,
      data.clientTokenSeries,
      data.clientTurnSeries,
      data.clientThreadSeries,
      data.surfacePercentSeries,
      data.modelPercentSeries,
      data.modelActualCreditSeries,
      data.modelTurnSeries,
      data.modelThreadSeries,
      tokenBreakdownSeries,
      data.skillInvocationSeries,
      data.pluginInvocationSeries,
    ].some((series) => series.length > 0);

  const report = data && lastRefreshedAt && (
    <div className={styles.report} aria-busy={loading}>
      <dl className={styles.summaryGrid}>
        {summaryCards.map((card) => (
          <div className={styles.summaryItem} key={card.key}>
            <dt>{card.label}</dt>
            <dd className={styles.summaryValue}>{card.value}</dd>
            {card.detail && (
              <dd className={styles.summaryDetail}>
                <span>{card.detail}</span>
                <span>{card.footnote}</span>
              </dd>
            )}
          </div>
        ))}
      </dl>
      {!hasTrends ? (
        <p className={styles.noTrends} role="status">
          {t('codex_analytics.no_data')}
        </p>
      ) : (
        <>
          <ChartFrame
            title={t('codex_analytics.surface_usage')}
            description={surfaceDescription}
            series={surfaceAllSeries}
            activeKey={surfaceFilterKey}
            onToggle={toggleSurfaceFilter}
            minWidth={chartMinWidth}
            action={
              <SegmentedControl
                value={surfaceMetric}
                options={surfaceMetricOptions}
                onChange={setSurfaceMetric}
                ariaLabel={t('codex_analytics.surface_metric_label')}
              />
            }
          >
            <Bar
              aria-label={t('codex_analytics.surface_usage')}
              data={surfaceChartData}
              options={surfaceChartOptions}
            />
          </ChartFrame>
          <ChartFrame
            title={t('codex_analytics.model_usage')}
            description={modelDescription}
            series={modelAllSeries}
            activeKey={modelFilterKey}
            onToggle={toggleModelFilter}
            minWidth={chartMinWidth}
            emptyMessage={modelActualCreditsEmpty}
            action={
              <SegmentedControl
                value={modelMetric}
                options={modelMetricOptions}
                onChange={setModelMetric}
                ariaLabel={t('codex_analytics.model_metric_label')}
              />
            }
          >
            <Line
              aria-label={t('codex_analytics.model_usage')}
              data={modelChartData}
              options={modelChartOptions}
            />
          </ChartFrame>
          <ChartFrame
            title={t('codex_analytics.token_breakdown')}
            description={t('codex_analytics.token_breakdown_unit')}
            series={tokenBreakdownSeries}
            activeKey={tokenFilterKey}
            onToggle={toggleTokenFilter}
            minWidth={chartMinWidth}
          >
            <Bar
              aria-label={t('codex_analytics.token_breakdown')}
              data={tokenChartData}
              options={tokenBarOptions}
            />
          </ChartFrame>
          <ChartFrame
            title={t('codex_analytics.skills_used')}
            description={t('codex_analytics.skills_used_unit')}
            series={data.skillInvocationSeries}
            activeKey={skillFilterKey}
            onToggle={toggleSkillFilter}
            minWidth={chartMinWidth}
          >
            <Line
              aria-label={t('codex_analytics.skills_used')}
              data={skillChartData}
              options={countLineOptions}
            />
          </ChartFrame>
          <ChartFrame
            title={t('codex_analytics.plugins_calls')}
            description={t('codex_analytics.plugins_calls_unit')}
            series={data.pluginInvocationSeries}
            activeKey={pluginFilterKey}
            onToggle={togglePluginFilter}
            minWidth={chartMinWidth}
            emptyMessage={t('codex_analytics.no_plugin_data')}
          >
            <Line
              aria-label={t('codex_analytics.plugins_calls')}
              data={pluginChartData}
              options={countLineOptions}
            />
          </ChartFrame>
        </>
      )}
    </div>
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
          {firstPage && filters}
          {error && !rangeError && (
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
          {!rangeError && report}
        </>
      )}
    </div>
  );
}
