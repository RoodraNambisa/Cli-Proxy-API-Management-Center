import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { CredentialInfo } from '@/types/sourceInfo';
import { buildSourceInfoMap, resolveSourceDisplay } from '@/utils/sourceResolver';
import { parseTimestampMs } from '@/utils/timestamp';
import { extractLatencyMs, type UsageDetail } from '@/utils/usage';
import {
  normalizeExecution,
  normalizeModalities,
  type UsageExecution,
  type UsageExecutionInfo,
  type UsageModalities,
} from '@/utils/usage/execution';
import {
  normalizeUsageFailureDetails,
  type UsageFailureDetails,
} from '@/utils/usage/failureDetails';
import type {
  GeminiKeyConfig,
  ProviderKeyConfig,
  OpenAIProviderConfig,
  UsageAuthSummary,
  UsageRangeQuery,
} from '@/types';
import type { UsageResourceStatus } from '@/components/usage/hooks/useUsageData';
import { persistentState } from './persistent';
import {
  channelNames,
  credentialIndex,
  credentialName,
  distinctNames,
  readableName,
  sourceText,
  unnamedCredential,
} from './credentialLabels';

const EMPTY_DETAILS: UsageDetail[] = [];

export type RequestEventRow = {
  // Stable while only the source metadata changes. Never spread into an export.
  record: Readonly<UsageDetail>;
  id: string;
  timestamp: string;
  timestampMs: number;
  timestampLabel: string;
  dateLabel: string;
  timeLabel: string;
  model: string;
  requestMethod: string;
  requestPath: string;
  sourceKey: string;
  sourceRaw: string;
  sourceFilterValue: string;
  sourceMasked?: boolean;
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
  evidence?: UsageExecutionInfo;
  persistent?: ReturnType<typeof persistentState>;
  transport?: UsageDetail['upstream_transport'];
  previousEffort?: UsageDetail['previous_effort'];
  attempts?: UsageDetail['attempt_details'];
  attemptNames?: string[];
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

export function useEventRows(
  {
    geminiKeys,
    interactionsKeys,
    claudeConfigs,
    codexConfigs,
    vertexConfigs,
    openaiProviders,
    authSummaries,
  }: RequestEventsDetailsCardProps,
  items: UsageDetail[] | undefined,
  showDetails: boolean,
  attemptLabels?: Record<string, string>,
  selectedAuth?: { value: string; label: string }
) {
  const { t, i18n } = useTranslation();
  const fallback = t('usage_stats.credential_name');
  const sourceFallback = t('usage_stats.request_events_source');
  const providers = useMemo(() => {
    if (!showDetails) return null;
    const config = {
      geminiApiKeys: geminiKeys,
      interactionsApiKeys: interactionsKeys,
      claudeApiKeys: claudeConfigs,
      codexApiKeys: codexConfigs,
      vertexApiKeys: vertexConfigs,
      openaiCompatibility: openaiProviders,
    };
    const sources = buildSourceInfoMap(config);
    return { sources, channels: channelNames(config, sources) };
  }, [
    claudeConfigs,
    codexConfigs,
    geminiKeys,
    interactionsKeys,
    openaiProviders,
    showDetails,
    vertexConfigs,
  ]);

  const details = items ?? EMPTY_DETAILS;

  const sourceInfoMap = providers?.sources;
  const authFileMap = useMemo(() => {
    const map = new Map<string, CredentialInfo>();
    if (!providers) return map;
    const { sources, channels } = providers;
    const register = (id: string, auth?: UsageAuthSummary) => {
      const provider = sources.byAuthIndex.get(id);
      const name =
        channels.get(id) ||
        (auth && credentialName(auth)) ||
        readableName(attemptLabels?.[id], id) ||
        (selectedAuth?.value === id && readableName(selectedAuth.label, id)) ||
        readableName(provider?.displayName, id);
      if (name) {
        map.set(id, {
          name,
          type: readableName(auth?.type || auth?.provider || provider?.type),
        });
      }
    };
    authSummaries.forEach((auth) => {
      const id = credentialIndex(auth.auth_index ?? auth.authIndex);
      if (id) register(id, auth);
    });
    details.forEach((detail) => {
      const id = credentialIndex(detail.auth_index);
      if (id && !map.has(id)) register(id);
      detail.attempt_details?.forEach((step) => {
        if (step.auth_index && !map.has(step.auth_index)) register(step.auth_index);
      });
    });
    return map;
  }, [attemptLabels, authSummaries, details, providers, selectedAuth]);

  const rows = useMemo<RequestEventRow[]>(() => {
    if (!sourceInfoMap) return [];
    const clock = new Intl.DateTimeFormat(i18n.language, {
      dateStyle: 'short',
      timeStyle: 'medium',
    });
    const dates = new Intl.DateTimeFormat(i18n.language, { month: '2-digit', day: '2-digit' });
    const times = new Intl.DateTimeFormat(i18n.language, {
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const baseRows = details.map((detail: UsageDetail, index) => {
      const timestamp = detail.timestamp;
      const timestampMs =
        typeof detail.__timestampMs === 'number' && detail.__timestampMs > 0
          ? detail.__timestampMs
          : parseTimestampMs(timestamp);
      const date =
        Number.isFinite(timestampMs) && Math.abs(timestampMs) <= 8.64e15
          ? new Date(timestampMs)
          : null;
      const sourceFilterValue = String(detail.__sourceFilterValue ?? '').trim();
      // The store explicitly clears the exact value for display-only sources.
      // A caller label must never resolve to a provider, including via its prefix.
      const sourceMasked = !!detail.source && '__sourceFilterValue' in detail && !sourceFilterValue;
      const sourceRaw = sourceMasked ? '' : String(detail.source ?? '').trim();
      const id = credentialIndex(detail.auth_index);
      const authIndex = id ?? '-';
      const sourceInfo = resolveSourceDisplay(sourceRaw, id, sourceInfoMap, authFileMap);
      const credential = id && authFileMap.get(id);
      const text = sourceText(sourceRaw, sourceInfoMap);
      const source =
        (credential && credential.name) ||
        readableName(sourceInfoMap.bySource.get(sourceRaw)?.displayName, id) ||
        text ||
        (id ? unnamedCredential(id, fallback) : sourceRaw || sourceMasked ? sourceFallback : '-');
      const sourceKey = id ?? 'source:' + sourceRaw;
      const sourceType = (credential && credential.type) || readableName(sourceInfo.type);
      const model = String(detail.__modelName ?? '').trim() || '-';
      const inputTokens = Math.max(toNumber(detail.tokens?.input_tokens), 0);
      const outputTokens = Math.max(toNumber(detail.tokens?.output_tokens), 0);
      const reasoningTokens = Math.max(toNumber(detail.tokens?.reasoning_tokens), 0);
      const cachedTokens = Math.max(
        Math.max(toNumber(detail.tokens?.cached_tokens), 0),
        Math.max(toNumber(detail.tokens?.cache_tokens), 0)
      );
      const cacheCreationTokens = Math.max(toNumber(detail.tokens?.cache_creation_tokens), 0);
      // Cached inputs and reasoning are often subsets of the primary counts.
      const totalTokens =
        detail.tokens?.total_tokens ??
        Math.max(inputTokens, cachedTokens, cacheCreationTokens) +
          Math.max(outputTokens, reasoningTokens);
      const latencyMs = extractLatencyMs(detail);

      return {
        record: detail,
        id: `${timestamp}-${model}-${detail.request_id ?? ''}-${authIndex}-${index}`,
        timestamp,
        timestampMs: date ? timestampMs : 0,
        timeLabel: date ? times.format(date) : timestamp || '-',
        dateLabel: date ? dates.format(date) : '',
        timestampLabel: date ? clock.format(date) : timestamp || '-',
        model,
        requestMethod: detail.request_method ?? '',
        requestPath: detail.request_path ?? '',
        sourceKey,
        sourceRaw: sourceRaw.startsWith('t:') && !text ? '-' : sourceRaw || '-',
        sourceFilterValue,
        sourceMasked,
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
        evidence: detail.execution,
        persistent: persistentState(detail),
        previousEffort: detail.previous_effort,
        attempts: detail.attempt_details,
        transport: detail.upstream_transport,
        media: normalizeModalities(detail.tokens ?? {}),
      };
    });

    const names = new Map<string, string>();
    const anonymous = new Map<string, string>();
    baseRows.forEach((row) => {
      if (row.authIndex === '-') {
        // Never derive a visible suffix from a source which may be an API key.
        if (!anonymous.has(row.sourceKey)) anonymous.set(row.sourceKey, '#' + (anonymous.size + 1));
        row.sourceKey = anonymous.get(row.sourceKey)!;
      }
      if (!row.sourceMasked || !names.has(row.sourceKey)) names.set(row.sourceKey, row.source);
      row.attempts?.forEach(({ auth_index: id }) => {
        if (id && !names.has(id)) {
          names.set(id, authFileMap.get(id)?.name || unnamedCredential(id, fallback));
        }
      });
    });
    const labels = distinctNames(names);
    return baseRows.map((row) => ({
      ...row,
      source: names.get(row.sourceKey) === row.source ? labels.get(row.sourceKey)! : row.source,
      attemptNames: row.attempts?.map(({ auth_index: id }) =>
        id ? labels.get(id) ?? '' : ''
      ),
    }));
  }, [authFileMap, details, fallback, i18n.language, sourceFallback, sourceInfoMap]);

  return { rows, sourceInfoMap, authFileMap, channels: providers?.channels };
}
