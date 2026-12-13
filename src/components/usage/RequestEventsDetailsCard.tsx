import { UsageExecutionDetails } from './UsageExecutionDetails';
import { executionColumns, formatExecutionValue, normalizeExecution, normalizeModalities, type UsageExecution, type UsageModalities } from '@/utils/usage/execution';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { usageApi } from '@/services/api/usage';
import { useUsageStatsStore, type UsageDetailsPage } from '@/stores';
import type {
  GeminiKeyConfig,
  ProviderKeyConfig,
  OpenAIProviderConfig,
  UsageAuthSummary,
  UsageDetailsQuery,
  UsageRangeQuery,
} from '@/types';
import type { CredentialInfo } from '@/types/sourceInfo';
import { buildSourceInfoMap, resolveSourceDisplay } from '@/utils/sourceResolver';
import { parseTimestampMs } from '@/utils/timestamp';
import {
  extractLatencyMs,
  extractTotalTokens,
  formatDurationMs,
  LATENCY_SOURCE_FIELD,
  normalizeAuthIndex,
  normalizeUsageSourceId,
  type UsageDetail,
} from '@/utils/usage';
import { downloadBlob } from '@/utils/download';
import { buildUsageDetailsQuery } from './requestDetailsQuery';
import type { UsageResourceStatus } from './hooks/useUsageData';
import styles from '@/pages/UsagePage.module.scss';
import { UsageErrorDetails } from './UsageErrorDetails';
import { normalizeUsageFailureDetails, type UsageFailureDetails } from '@/utils/usage/failureDetails';

const ALL_FILTER = '__all__';
const FAILED_FILTER = 'failed';
const SUCCESS_FILTER = 'success';
const MAX_RENDERED_EVENTS = 500;
const EMPTY_DETAILS: UsageDetail[] = [];

type RequestEventRow = {
  id: string;
  timestamp: string;
  timestampMs: number;
  timestampLabel: string;
  model: string;
  requestMethod: string;
  requestPath: string;
  sourceKey: string;
  sourceRaw: string;
  sourceFilterKey: string;
  sourceFilterValue: string;
  source: string;
  sourceType: string;
  authIndex: string;
  failed: boolean;
  diagnostics: UsageFailureDetails;
  latencyMs: number | null;
  stream: boolean | undefined;
  generate: boolean | undefined;
  ttftMs: number | null;
  firstPacketMs: number | null;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cachedTokens: number;
  cacheCreationTokens: number;
  totalTokens: number;
  execution: UsageExecution;
  media: UsageModalities;
};

export interface RequestEventsDetailsCardProps {
  active?: boolean;
  loading: boolean;
  geminiKeys: GeminiKeyConfig[];
  interactionsKeys: GeminiKeyConfig[];
  claudeConfigs: ProviderKeyConfig[];
  codexConfigs: ProviderKeyConfig[];
  vertexConfigs: ProviderKeyConfig[];
  openaiProviders: OpenAIProviderConfig[];
  range: UsageRangeQuery;
  onRefresh?: () => void;
  availableModels: string[];
  availableSources: string[];
  authSummaries: UsageAuthSummary[];
  availabilityStatus: UsageResourceStatus;
  availabilityError?: string;
}

const toNumber = (value: unknown): number => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return parsed;
};

const encodeCsv = (value: string | number): string => {
  const text = String(value ?? '');
  const trimmedLeft = text.replace(/^\s+/, '');
  const safeText = trimmedLeft && /^[=+\-@]/.test(trimmedLeft) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
};

export function RequestEventsDetailsCard({
  active,
  loading,
  geminiKeys,
  interactionsKeys,
  claudeConfigs,
  codexConfigs,
  vertexConfigs,
  openaiProviders,
  range,
  onRefresh,
  availableModels,
  availableSources,
  authSummaries,
  availabilityStatus,
  availabilityError = '',
}: RequestEventsDetailsCardProps) {
  const { t, i18n } = useTranslation();
  const loadUsageDetails = useUsageStatsStore((state) => state.loadUsageDetails);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const latencyHint = t('usage_stats.latency_unit_hint', {
    field: LATENCY_SOURCE_FIELD,
    unit: t('usage_stats.duration_unit_ms'),
  });

  const [opened, setDetailsOpened] = useState(false);
  const detailsOpened = active ?? opened;
  const [selectedExecution, setSelectedExecution] = useState<RequestEventRow | null>(null);
  const [selectedError, setSelectedError] = useState<UsageFailureDetails | null>(null);
  const [detailsUnsupported, setDetailsUnsupported] = useState(false);
  const [loaded, setLoaded] = useState<{ query: UsageDetailsQuery; page: UsageDetailsPage } | null>(
    null
  );
  const [modelFilter, setModelFilter] = useState(ALL_FILTER);
  const [pathSearch, setPathSearch] = useState('');
  const [pathFilter, setPathFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState(ALL_FILTER);
  const [sourceSearch, setSourceSearch] = useState('');
  const [remoteSources, setRemoteSources] = useState<string[]>([]);
  const [sourceFacetsLoading, setSourceFacetsLoading] = useState(false);
  const [sourceFacetsUnsupported, setSourceFacetsUnsupported] = useState(false);
  const [authIndexFilter, setAuthIndexFilter] = useState(ALL_FILTER);
  const [resultFilter, setResultFilter] = useState(ALL_FILTER);
  const [sourceValue, setSourceValue] = useState<string>();
  // Each refresh supplies a new range, even when the clock returns the same millisecond.
  const query = useMemo(
    () =>
      buildUsageDetailsQuery(
        {
          requestPath: pathFilter,
          model: modelFilter,
          source: sourceFilter,
          authIndex: authIndexFilter,
          result: resultFilter,
        },
        range,
        sourceValue
      ),
    [authIndexFilter, modelFilter, pathFilter, range, resultFilter, sourceFilter, sourceValue]
  );
  const detailsPage = loaded?.query === query ? loaded.page : null;
  // A pending or failed filter query does not change the server's capabilities.
  const pathSupported = loaded?.page.requestPathSupported === true;
  const pathPending = pathSupported && pathSearch.trim() !== pathFilter;
  const [failure, setFailure] = useState<{ query: UsageDetailsQuery; message: string } | null>(
    null
  );
  const detailsError =
    failure?.query === query ? failure.message || t('usage_stats.loading_error') : null;
  const canLoadDetails = availabilityStatus === 'ready' || availabilityStatus === 'empty';
  const showDetails = detailsOpened && canLoadDetails && !detailsUnsupported;
  const detailsControllerRef = useRef<AbortController | null>(null);
  const sourceFacetsControllerRef = useRef<AbortController | null>(null);

  const authFileMap = useMemo(() => {
    const map = new Map<string, CredentialInfo>();
    if (!showDetails) return map;
    authSummaries.forEach((auth) => {
      const key = normalizeAuthIndex(auth.auth_index ?? auth.authIndex);
      if (!key) return;
      map.set(key, {
        name: auth.name || auth.label || auth.email || auth.account || key,
        type: String(auth.type || auth.provider || ''),
      });
    });
    return map;
  }, [authSummaries, showDetails]);

  const sourceInfoMap = useMemo(() => {
    if (!showDetails) return null;
    return buildSourceInfoMap({
      geminiApiKeys: geminiKeys,
      interactionsApiKeys: interactionsKeys,
      claudeApiKeys: claudeConfigs,
      codexApiKeys: codexConfigs,
      vertexApiKeys: vertexConfigs,
      openaiCompatibility: openaiProviders,
    });
  }, [
    claudeConfigs,
    codexConfigs,
    geminiKeys,
    interactionsKeys,
    openaiProviders,
    showDetails,
    vertexConfigs,
  ]);

  const details = detailsPage?.details ?? EMPTY_DETAILS;

  const rows = useMemo<RequestEventRow[]>(() => {
    if (!sourceInfoMap) return [];
    const baseRows = details.map((detail: UsageDetail, index) => {
      const timestamp = detail.timestamp;
      const timestampMs =
        typeof detail.__timestampMs === 'number' && detail.__timestampMs > 0
          ? detail.__timestampMs
          : parseTimestampMs(timestamp);
      const date = Number.isNaN(timestampMs) ? null : new Date(timestampMs);
      const sourceRaw = String(detail.source ?? '').trim();
      const sourceFilterValue = String(detail.__sourceFilterValue ?? '').trim();
      const sourceFilterKey = sourceRaw || `source-${index}`;
      const authIndexRaw = detail.auth_index as unknown;
      const authIndex =
        authIndexRaw === null || authIndexRaw === undefined || authIndexRaw === ''
          ? '-'
          : String(authIndexRaw);
      const sourceInfo = resolveSourceDisplay(sourceRaw, authIndexRaw, sourceInfoMap, authFileMap);
      const source = sourceInfo.displayName;
      const sourceKey = sourceInfo.identityKey ?? `source:${sourceRaw || source}`;
      const sourceType = sourceInfo.type;
      const model = String(detail.__modelName ?? '').trim() || '-';
      const inputTokens = Math.max(toNumber(detail.tokens?.input_tokens), 0);
      const outputTokens = Math.max(toNumber(detail.tokens?.output_tokens), 0);
      const reasoningTokens = Math.max(toNumber(detail.tokens?.reasoning_tokens), 0);
      const cachedTokens = Math.max(
        Math.max(toNumber(detail.tokens?.cached_tokens), 0),
        Math.max(toNumber(detail.tokens?.cache_tokens), 0)
      );
      const cacheCreationTokens = Math.max(toNumber(detail.tokens?.cache_creation_tokens), 0);
      const totalTokens = Math.max(
        toNumber(detail.tokens?.total_tokens),
        extractTotalTokens(detail)
      );
      const latencyMs = extractLatencyMs(detail);

      return {
        id: `${timestamp}-${model}-${sourceKey}-${authIndex}-${index}`,
        timestamp,
        timestampMs: Number.isNaN(timestampMs) ? 0 : timestampMs,
        timestampLabel: date ? date.toLocaleString(i18n.language) : timestamp || '-',
        model,
        requestMethod: detail.request_method ?? '',
        requestPath: detail.request_path ?? '',
        sourceKey,
        sourceRaw: sourceRaw || '-',
        sourceFilterKey,
        sourceFilterValue,
        source,
        sourceType,
        authIndex,
        failed: detail.failed === true,
        diagnostics: normalizeUsageFailureDetails({ ...detail }),
        latencyMs,
        stream: detail.stream,
        generate: detail.generate,
        ttftMs: detail.ttft_ms ?? null,
        firstPacketMs: detail.first_packet_ms ?? null,
        inputTokens,
        outputTokens,
        reasoningTokens,
        cachedTokens,
        cacheCreationTokens,
        totalTokens,
        execution: normalizeExecution({ ...detail }),
        media: normalizeModalities(detail.tokens ?? {}),
      };
    });

    const sourceLabelKeyMap = new Map<string, Set<string>>();
    baseRows.forEach((row) => {
      const keys = sourceLabelKeyMap.get(row.source) ?? new Set<string>();
      keys.add(row.sourceFilterKey);
      sourceLabelKeyMap.set(row.source, keys);
    });

    return baseRows.map((row) => {
      const labelKeyCount = sourceLabelKeyMap.get(row.source)?.size ?? 0;
      if (labelKeyCount <= 1) return row;
      if (row.authIndex !== '-') return { ...row, source: `${row.source} · ${row.authIndex}` };
      if (row.sourceRaw !== '-' && row.sourceRaw !== row.source) {
        return { ...row, source: `${row.source} · ${row.sourceRaw}` };
      }
      if (row.sourceType) return { ...row, source: `${row.source} · ${row.sourceType}` };
      return { ...row, source: `${row.source} · ${row.sourceKey}` };
    });
  }, [authFileMap, details, i18n.language, sourceInfoMap]);

  const hasLatencyData = useMemo(() => rows.some((row) => row.latencyMs !== null), [rows]);
  const hasStreamData = rows.some((row) => row.stream !== undefined);
  const hasGenerateData = rows.some((row) => row.generate !== undefined);
  const hasTTFTData = rows.some((row) => row.ttftMs !== null);
  const hasFirstPacketData = rows.some((row) => row.firstPacketMs !== null);
  const columns = useMemo(() => executionColumns(rows), [rows]);

  const modelOptions = useMemo(() => {
    if (!showDetails) return [];
    const values = new Set(
      [...availableModels, ...rows.map((row) => row.model)]
        .map((model) => model.trim())
        .filter((model) => model && model !== '-')
    );
    if (modelFilter !== ALL_FILTER) values.add(modelFilter);
    return [
      { value: ALL_FILTER, label: t('usage_stats.filter_all') },
      ...Array.from(values).map((model) => ({ value: model, label: model })),
    ];
  }, [availableModels, modelFilter, rows, showDetails, t]);

  const { sourceOptions, sourceValues } = useMemo(() => {
    const sourceValues = new Map<string, string>();
    if (!sourceInfoMap) return { sourceOptions: [], sourceValues };
    const optionMap = new Map<string, string>();
    [...availableSources, ...remoteSources].forEach((source) => {
      const sourceFilterValue = source.trim();
      const sourceFilterKey = normalizeUsageSourceId(sourceFilterValue);
      if (!sourceFilterValue || !sourceFilterKey) return;
      sourceValues.set(sourceFilterKey, sourceFilterValue);
      const sourceInfo = resolveSourceDisplay(sourceFilterKey, null, sourceInfoMap, authFileMap);
      optionMap.set(sourceFilterKey, sourceInfo.displayName);
    });
    rows.forEach((row) => {
      if (row.sourceFilterValue) {
        sourceValues.set(row.sourceFilterKey, row.sourceFilterValue);
      }
      if (row.sourceFilterValue && row.sourceFilterKey && !optionMap.has(row.sourceFilterKey)) {
        optionMap.set(row.sourceFilterKey, row.source);
      }
    });
    if (sourceFilter !== ALL_FILTER && !optionMap.has(sourceFilter)) {
      optionMap.set(sourceFilter, sourceFilter);
    }

    const labelCounts = new Map<string, number>();
    optionMap.forEach((label) => labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1));

    const sourceOptions = [
      { value: ALL_FILTER, label: t('usage_stats.filter_all') },
      ...Array.from(optionMap.entries()).map(([value, label]) => ({
        value,
        label: (labelCounts.get(label) ?? 0) > 1 ? `${label} · ${value}` : label,
      })),
    ];
    return { sourceOptions, sourceValues };
  }, [authFileMap, availableSources, remoteSources, rows, sourceFilter, sourceInfoMap, t]);

  const authIndexOptions = useMemo(() => {
    if (!showDetails) return [];
    const values = new Set(
      [
        ...authSummaries.map((auth) => auth.auth_index ?? auth.authIndex ?? ''),
        ...rows.map((row) => row.authIndex),
      ]
        .map((authIndex) => normalizeAuthIndex(authIndex))
        .filter((authIndex): authIndex is string => Boolean(authIndex) && authIndex !== '-')
    );
    if (authIndexFilter !== ALL_FILTER) values.add(authIndexFilter);
    return [
      { value: ALL_FILTER, label: t('usage_stats.filter_all') },
      ...Array.from(values).map((authIndex) => ({
        value: authIndex,
        label: authIndex,
      })),
    ];
  }, [authIndexFilter, authSummaries, rows, showDetails, t]);

  const resultOptions = useMemo(
    () => [
      { value: ALL_FILTER, label: t('usage_stats.filter_all') },
      { value: SUCCESS_FILTER, label: t('stats.success') },
      { value: FAILED_FILTER, label: t('stats.failure') },
    ],
    [t]
  );

  const loadDetailsPage = useCallback(
    async (previous?: UsageDetailsPage) => {
      detailsControllerRef.current?.abort();
      const controller = new AbortController();
      detailsControllerRef.current = controller;
      setDetailsLoading(true);
      setFailure(null);
      try {
        const page = await loadUsageDetails({
          query: { ...query, offset: previous?.nextOffset ?? 0,
            ...(previous?.snapshot ? {snapshot:previous.snapshot}:{}),
          },
          appendTo: previous,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setDetailsUnsupported(false);
          setLoaded({ query, page });
        }
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        const status =
          error && typeof error === 'object' && 'status' in error
            ? Number((error as { status?: unknown }).status)
            : undefined;
        if (status === 409 && previous?.snapshot && onRefresh &&
            error instanceof Error && error.message === 'usage_detail_snapshot_expired') {
          // Only continuations can expire. Restart once from a fresh first page.
          onRefresh();
          return;
        }
        if (status === 404) {
          setDetailsUnsupported(true);
          return;
        }
        setFailure({ query, message: error instanceof Error ? error.message : '' });
        throw error;
      } finally {
        if (detailsControllerRef.current === controller) {
          detailsControllerRef.current = null;
          setDetailsLoading(false);
        }
      }
    },
    [loadUsageDetails, onRefresh, query]
  );

  useEffect(
    () => () => {
      detailsControllerRef.current?.abort();
      sourceFacetsControllerRef.current?.abort();
    },
    []
  );

  useEffect(() => {
    if (!detailsOpened || sourceFacetsUnsupported || (availabilityStatus !== 'ready' && availabilityStatus !== 'empty')) return;
    const timer = window.setTimeout(() => {
      sourceFacetsControllerRef.current?.abort();
      const controller = new AbortController();
      sourceFacetsControllerRef.current = controller;
      setSourceFacetsLoading(true);
      void usageApi
        .getUsageFacets(
          { ...range, kind: 'source', q: sourceSearch.trim(), limit: 100 },
          { signal: controller.signal }
        )
        .then((response) => {
          if (controller.signal.aborted) return;
          setRemoteSources(
            (response.items ?? []).map((item) => String(item.value ?? '').trim()).filter(Boolean)
          );
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          const status =
            error && typeof error === 'object' && 'status' in error
              ? Number((error as { status?: unknown }).status)
              : undefined;
          if (status === 404) setSourceFacetsUnsupported(true);
        })
        .finally(() => {
          if (sourceFacetsControllerRef.current === controller) {
            sourceFacetsControllerRef.current = null;
            setSourceFacetsLoading(false);
          }
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      sourceFacetsControllerRef.current?.abort();
    };
  }, [availabilityStatus, detailsOpened, range, sourceFacetsUnsupported, sourceSearch]);

  useEffect(() => {
    if (!pathSupported) return;
    const timer = window.setTimeout(() => setPathFilter(pathSearch.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [pathSupported, pathSearch]);

  useEffect(() => {
    if (!showDetails) return;
    if (detailsPage || pathPending) return () => detailsControllerRef.current?.abort();
    let disposed = false;
    void Promise.resolve()
      .then(() => {
        if (!disposed) return loadDetailsPage();
      })
      .catch(() => {});
    return () => {
      disposed = true;
      detailsControllerRef.current?.abort();
    };
  }, [detailsPage, loadDetailsPage, pathPending, showDetails]);

  const handleRefresh = () => {
    if (pathPending) setPathFilter(pathSearch.trim());
    if (onRefresh) onRefresh();
    else if (!pathPending) void loadDetailsPage().catch(() => {});
  };

  const handleOpenDetails = () => {
    setDetailsOpened(true);
  };

  const handleModelFilterChange = (value: string) => {
    setModelFilter(value);
  };

  const handleSourceFilterChange = (value: string) => {
    setSourceFilter(value);
    setSourceValue(sourceValues.get(value));
  };

  const handleAuthIndexFilterChange = (value: string) => {
    setAuthIndexFilter(value);
  };

  const handleResultFilterChange = (value: string) => {
    setResultFilter(value);
  };

  const renderedRows = useMemo(() => rows.slice(0, MAX_RENDERED_EVENTS), [rows]);

  const hasActiveFilters =
    sourceSearch !== '' || pathSearch !== '' || pathFilter !== '' ||
    modelFilter !== ALL_FILTER ||
    sourceFilter !== ALL_FILTER ||
    authIndexFilter !== ALL_FILTER ||
    resultFilter !== ALL_FILTER;

  const handleClearFilters = () => {
    setPathSearch('');
    setPathFilter('');
    setModelFilter(ALL_FILTER);
    setSourceFilter(ALL_FILTER);
    setSourceValue(undefined);
    setSourceSearch('');
    setAuthIndexFilter(ALL_FILTER);
    setResultFilter(ALL_FILTER);
  };

  const handleExportCsv = () => {
    if (!rows.length) return;
    const includeFailureDetails = rows.some((row) => row.diagnostics.error_code || row.diagnostics.status_code);
    const includeLogId = !includeFailureDetails && rows.some((row) => row.diagnostics.request_id);
    const aggregationFields = rows.some((row) => row.diagnostics.image_aggregation)
      ? (['role', 'batch_id', 'image_index', 'attempt_index', 'requested', 'generated', 'delivered',
          'retry_attempts', 'executed', 'original_code', 'original_stage'] as const)
      : [];

    const csvHeader = [
      'timestamp',
      'request_method',
      'request_path',
      'model',
      'source',
      'source_raw',
      'auth_index',
      'result',
      ...aggregationFields.map((field) => `image_aggregation_${field}`),
      ...(hasStreamData ? ['stream'] : []),
      ...(hasGenerateData ? ['generate'] : []),
      ...(hasLatencyData ? ['latency_ms'] : []),
      ...(hasTTFTData ? ['ttft_ms'] : []),
      ...(hasFirstPacketData ? ['first_packet_ms'] : []),
      ...columns.tiers,
      ...columns.fields,
      ...columns.media,
      ...(includeLogId ? ['request_id'] : []),
      ...(includeFailureDetails ? ['status_code', 'upstream_status_code', 'error_code', 'error_type', 'failure_stage', 'error_message', 'request_id', 'upstream_request_id', 'error_response'] : []),
      'input_tokens',
      'output_tokens',
      'reasoning_tokens',
      'cached_tokens',
      'cache_creation_tokens',
      'total_tokens',
    ];

    const csvRows = rows.map((row) =>
      [
        row.timestamp,
        row.requestMethod,
        row.requestPath,
        row.model,
        row.source,
        row.sourceRaw,
        row.authIndex,
        row.failed ? 'failed' : 'success',
        ...aggregationFields.map((field) => String(row.diagnostics.image_aggregation?.[field] ?? '')),
        ...(hasStreamData ? [row.stream === undefined ? '' : String(row.stream)] : []),
        ...(hasGenerateData ? [row.generate === undefined ? '' : String(row.generate)] : []),
        ...(hasLatencyData ? [row.latencyMs ?? ''] : []),
        ...(hasTTFTData ? [row.ttftMs ?? ''] : []),
        ...(hasFirstPacketData ? [row.firstPacketMs ?? ''] : []),
        ...columns.tiers.map((field) => row.execution[field] ?? ''),
        ...columns.fields.map((field) => row.execution[field] ?? ''),
        ...columns.media.map((field) => row.media[field] ?? ''),
        ...(includeLogId ? [row.diagnostics.request_id ?? ''] : []),
        ...(includeFailureDetails ? [row.diagnostics.status_code ?? '', row.diagnostics.upstream_status_code ?? '', row.diagnostics.error_code ?? '', row.diagnostics.error_type ?? '', row.diagnostics.failure_stage ?? '', row.diagnostics.error_message ?? '', row.diagnostics.request_id ?? '', row.diagnostics.upstream_request_id ?? '', row.diagnostics.error_response ?? ''] : []),
        row.inputTokens,
        row.outputTokens,
        row.reasoningTokens,
        row.cachedTokens,
        row.cacheCreationTokens,
        row.totalTokens,
      ]
        .map((value) => encodeCsv(value))
        .join(',')
    );

    const content = [csvHeader.join(','), ...csvRows].join('\n');
    const fileTime = new Date().toISOString().replace(/[:.]/g, '-');
    downloadBlob({
      filename: `usage-events-${fileTime}.csv`,
      blob: new Blob([content], { type: 'text/csv;charset=utf-8' }),
    });
  };

  const handleExportJson = () => {
    if (!rows.length) return;

    const payload = rows.map((row) => ({
      timestamp: row.timestamp,
      ...(row.requestMethod ? { request_method: row.requestMethod } : {}),
      ...(row.requestPath ? { request_path: row.requestPath } : {}),
      model: row.model,
      source: row.source,
      source_raw: row.sourceRaw,
      auth_index: row.authIndex,
      failed: row.failed,
      ...row.diagnostics,
      ...(row.stream !== undefined ? { stream: row.stream } : {}),
      ...(row.generate !== undefined ? { generate: row.generate } : {}),
      ...(hasLatencyData && row.latencyMs !== null ? { latency_ms: row.latencyMs } : {}),
      ...(row.ttftMs !== null ? { ttft_ms: row.ttftMs } : {}),
      ...(row.firstPacketMs !== null ? { first_packet_ms: row.firstPacketMs } : {}),
      ...row.execution,
      tokens: {
        ...row.media,
        input_tokens: row.inputTokens,
        output_tokens: row.outputTokens,
        reasoning_tokens: row.reasoningTokens,
        cached_tokens: row.cachedTokens,
        cache_creation_tokens: row.cacheCreationTokens,
        total_tokens: row.totalTokens,
      },
    }));

    const content = JSON.stringify(payload, null, 2);
    const fileTime = new Date().toISOString().replace(/[:.]/g, '-');
    downloadBlob({
      filename: `usage-events-${fileTime}.json`,
      blob: new Blob([content], { type: 'application/json;charset=utf-8' }),
    });
  };

  if (active === false) return null;

  const totalMatched = detailsPage?.totalMatched;
  const loadedCount = rows.length;
  const availabilityText =
    availabilityStatus === 'disabled'
      ? t('usage_stats.state_disabled')
      : availabilityStatus === 'unsupported'
        ? t('usage_stats.state_unsupported')
        : availabilityStatus === 'error'
          ? availabilityError || t('usage_stats.state_error')
          : t('common.loading');

  return (
    <Card
      title={t('usage_stats.request_events_title')}
      extra={
        <div className={styles.requestEventsActions}>
          {!canLoadDetails || detailsUnsupported ? null : !detailsOpened ? (
            <Button variant="secondary" size="sm" onClick={handleOpenDetails} disabled={loading}>
              {t('usage_stats.request_events_load')}
            </Button>
          ) : (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleClearFilters}
                disabled={!hasActiveFilters || detailsLoading}
              >
                {t('usage_stats.clear_filters')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleRefresh}
                disabled={detailsLoading}
              >
                {detailsLoading ? t('common.loading') : t('usage_stats.refresh')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleExportCsv}
                disabled={rows.length === 0 || detailsLoading || pathPending}
              >
                {t('usage_stats.export_csv')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleExportJson}
                disabled={rows.length === 0 || detailsLoading || pathPending}
              >
                {t('usage_stats.export_json')}
              </Button>
            </>
          )}
        </div>
      }
    >
      {!canLoadDetails ? (
        <div className={styles.hint}>{availabilityText}</div>
      ) : detailsUnsupported ? (
        <div className={styles.hint}>{t('usage_stats.state_unsupported')}</div>
      ) : !detailsOpened ? (
        <EmptyState
          title={t('usage_stats.request_events_lazy_title')}
          description={t('usage_stats.request_events_lazy_desc')}
        />
      ) : (
        <>
          <div className={styles.requestEventsToolbar}>
            <div className={`${styles.requestEventsFilterItem} ${styles.requestEventsPathFilter}`}>
              <span className={styles.requestEventsFilterLabel}>{t('usage_stats.request_path_filter')}</span>
              <Input
                aria-label={t('usage_stats.request_path_filter')}
                value={pathSearch}
                onChange={(event) => setPathSearch(event.target.value)}
                placeholder={t('usage_stats.request_path_placeholder')}
                disabled={!pathSupported}
              />
              {loaded && !pathSupported && (
                <span className={styles.requestEventsFilterHint}>
                  {t('usage_stats.request_path_unsupported')}
                </span>
              )}
            </div>
            <div className={styles.requestEventsFilterItem}>
              <span className={styles.requestEventsFilterLabel}>
                {t('usage_stats.request_events_filter_model')}
              </span>
              <Select
                value={modelFilter}
                options={modelOptions}
                onChange={handleModelFilterChange}
                className={styles.requestEventsSelect}
                ariaLabel={t('usage_stats.request_events_filter_model')}
                fullWidth={false}
              />
            </div>
            <div className={styles.requestEventsFilterItem}>
              <span className={styles.requestEventsFilterLabel}>
                {t('usage_stats.request_events_filter_source')}
              </span>
              <Input
                value={sourceSearch}
                onChange={(event) => setSourceSearch(event.target.value)}
                placeholder={t('usage_stats.request_events_source_search')}
                aria-label={t('usage_stats.request_events_source_search')}
                className={styles.requestEventsSourceSearch}
              />
              <Select
                value={sourceFilter}
                options={sourceOptions}
                onChange={handleSourceFilterChange}
                className={styles.requestEventsSelect}
                ariaLabel={t('usage_stats.request_events_filter_source')}
                fullWidth={false}
              />
              {sourceFacetsLoading && (
                <span className={styles.requestEventsFilterHint}>{t('common.loading')}</span>
              )}
            </div>
            <div className={styles.requestEventsFilterItem}>
              <span className={styles.requestEventsFilterLabel}>
                {t('usage_stats.request_events_filter_auth_index')}
              </span>
              <Select
                value={authIndexFilter}
                options={authIndexOptions}
                onChange={handleAuthIndexFilterChange}
                className={styles.requestEventsSelect}
                ariaLabel={t('usage_stats.request_events_filter_auth_index')}
                fullWidth={false}
              />
            </div>
            <div className={styles.requestEventsFilterItem}>
              <span className={styles.requestEventsFilterLabel}>
                {t('usage_stats.request_events_filter_result')}
              </span>
              <Select
                value={resultFilter}
                options={resultOptions}
                onChange={handleResultFilterChange}
                className={styles.requestEventsSelect}
                ariaLabel={t('usage_stats.request_events_filter_result')}
                fullWidth={false}
              />
            </div>
          </div>

          {detailsError && <div role="alert" className={styles.errorBox}>{detailsError}</div>}

          {detailsError && !rows.length ? null : (detailsLoading || !detailsPage) && rows.length === 0 ? (
            <div className={styles.hint}>{t('common.loading')}</div>
          ) : rows.length === 0 ? (
            <EmptyState
              title={t(hasActiveFilters ? 'usage_stats.request_events_no_result_title' : 'usage_stats.request_events_empty_title')}
              description={t(hasActiveFilters ? 'usage_stats.request_events_no_result_desc' : 'usage_stats.request_events_empty_desc')}
            />
          ) : (
            <>
              <div className={styles.requestEventsMeta}>
                <span>
                  {t('usage_stats.request_events_loaded_count', {
                    count: loadedCount,
                    total: totalMatched ?? loadedCount,
                  })}
                </span>
                <details className={styles.metricHints}>
                  <summary>{t('usage_workspace.field_notes')}</summary>
                  <p>{t('usage_stats.request_path_hint')}</p>
                  {hasLatencyData && <p>{latencyHint}</p>}
                  {(hasTTFTData || hasFirstPacketData) && <p>{t('usage_stats.response_timing_hint')}</p>}
                </details>
                {rows.length > MAX_RENDERED_EVENTS && (
                  <span className={styles.requestEventsLimitHint}>
                    {t('usage_stats.request_events_limit_hint', {
                      shown: MAX_RENDERED_EVENTS,
                      total: rows.length,
                    })}
                  </span>
                )}
              </div>

              <div className={styles.requestEventsTableWrapper} tabIndex={0} role="region"
                aria-label={t('usage_stats.request_events_title')}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>{t('usage_stats.request_events_timestamp')}</th>
                      <th>{t('usage_stats.request_path')}</th>
                      <th>{t('usage_stats.model_name')}</th>
                      {columns.reasoning.map((field) => <th key={field}>{t(`usage_stats.${field}`)}</th>)}
                      <th>{t('usage_stats.request_events_source')}</th>
                      <th>{t('usage_stats.request_events_auth_index')}</th>
                      <th>{t('usage_stats.request_events_result')}</th>
                      {hasStreamData && (
                        <th title={t('usage_stats.response_mode_hint')}>
                          {t('usage_stats.response_mode')}
                        </th>
                      )}
                      {hasGenerateData && (
                        <th title={t('usage_stats.generate_hint')}>
                          {t('usage_stats.generate')}
                        </th>
                      )}
                      {hasLatencyData && <th title={latencyHint}>{t('usage_stats.time')}</th>}
                      {hasTTFTData && <th>{t('usage_stats.first_content_latency')}</th>}
                      {hasFirstPacketData && <th>{t('usage_stats.first_packet_latency')}</th>}
                      {columns.tiers.map((field) => <th key={field}>{t(`usage_stats.${field}`)}</th>)}
                      <th>{t('usage_stats.input_tokens')}</th>
                      <th>{t('usage_stats.output_tokens')}</th>
                      <th>{t('usage_stats.reasoning_tokens')}</th>
                      <th>{t('usage_stats.cached_tokens')}</th>
                      <th>{t('usage_stats.cache_creation_tokens')}</th>
                      <th>{t('usage_stats.total_tokens')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {renderedRows.map((row) => (
                      <tr key={row.id}>
                        <td title={row.timestamp} className={styles.requestEventsTimestamp}>
                          {row.timestampLabel}
                        </td>
                        <td className={styles.requestEventsRouteCell}
                          title={[row.requestMethod, row.requestPath].filter(Boolean).join(' ')}>
                          {row.requestMethod && <span className={styles.requestEventsMethod}>{row.requestMethod}</span>}
                          <span>{row.requestPath || t('usage_stats.request_path_unknown')}</span>
                        </td>
                        <td className={styles.modelCell}>
                          <span>{row.model}</span>
                          {row.execution.response_model && row.execution.response_model !== row.model && (
                            <span className={styles.credentialType} title={t('usage_stats.response_model')}>
                              {row.execution.response_model}
                            </span>
                          )}
                          {(row.diagnostics.request_id || Object.keys(row.execution).length > 0 ||
                            Object.keys(row.media).length > 0) && (
                            <Button type="button" variant="ghost" size="sm"
                              onClick={() => setSelectedExecution(row)}>
                              {t('usage_stats.execution_details')}
                            </Button>
                          )}
                        </td>
                        {columns.reasoning.map((field) => (
                          <td key={field}>{formatExecutionValue(field, row.execution[field], t)}</td>
                        ))}
                        <td className={styles.requestEventsSourceCell} title={row.source}>
                          <span>{row.source}</span>
                          {row.sourceType && (
                            <span className={styles.credentialType}>{row.sourceType}</span>
                          )}
                        </td>
                        <td className={styles.requestEventsAuthIndex} title={row.authIndex}>
                          {row.authIndex}
                        </td>
                        <td>
                          <span
                            className={
                              row.failed
                                ? styles.requestEventsResultFailed
                                : styles.requestEventsResultSuccess
                            }
                          >
                            {row.failed || row.diagnostics.image_aggregation ? <Button type="button" variant="ghost" size="sm"
                              style={{ color: 'inherit' }}
                              title={row.diagnostics.error_message || row.diagnostics.error_code}
                              aria-label={`${t('usage_stats.error_details.view')}: ${row.timestampLabel}`}
                              onClick={() => setSelectedError(row.diagnostics)}
                            >{t(row.failed ? 'stats.failure' : 'stats.success')}{row.diagnostics.status_code ? ` · ${row.diagnostics.status_code}` : ''} ⓘ</Button> : t('stats.success')}
                          </span>
                        </td>
                        {hasStreamData && (
                          <td>
                            {row.stream === undefined
                              ? '--'
                              : t(
                                  row.stream
                                    ? 'usage_stats.response_streaming'
                                    : 'usage_stats.response_non_streaming'
                                )}
                          </td>
                        )}
                        {hasGenerateData && (
                          <td>
                            {row.generate === undefined
                              ? '--'
                              : t(
                                  row.generate
                                    ? 'usage_stats.generation_requested'
                                    : 'usage_stats.generation_not_requested'
                                )}
                          </td>
                        )}
                        {hasLatencyData && (
                          <td className={styles.durationCell}>{formatDurationMs(row.latencyMs)}</td>
                        )}
                        {hasTTFTData && (
                          <td className={styles.durationCell}>{formatDurationMs(row.ttftMs)}</td>
                        )}
                        {hasFirstPacketData && (
                          <td className={styles.durationCell}>{formatDurationMs(row.firstPacketMs)}</td>
                        )}
                        {columns.tiers.map((field) => <td key={field}>{formatExecutionValue(field, row.execution[field], t)}</td>)}
                        <td>{row.inputTokens.toLocaleString()}</td>
                        <td>{row.outputTokens.toLocaleString()}</td>
                        <td>{row.reasoningTokens.toLocaleString()}</td>
                        <td>{row.cachedTokens.toLocaleString()}</td>
                        <td>{row.cacheCreationTokens.toLocaleString()}</td>
                        <td>{row.totalTokens.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {detailsPage?.hasMore && (
                <div className={styles.requestEventsLoadMore}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void loadDetailsPage(detailsPage).catch(() => {})}
                    disabled={detailsLoading || pathPending}
                  >
                    {detailsLoading
                      ? t('common.loading')
                      : t('usage_stats.request_events_load_more')}
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {selectedExecution && (
        <UsageExecutionDetails
          model={selectedExecution.model}
          execution={selectedExecution.execution}
          media={selectedExecution.media}
          requestId={selectedExecution.diagnostics.request_id}
          onClose={() => setSelectedExecution(null)}
        />
      )}
      <UsageErrorDetails detail={selectedError} onClose={() => setSelectedError(null)} />
    </Card>
  );
}
