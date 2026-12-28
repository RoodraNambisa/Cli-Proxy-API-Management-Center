import { isRecord } from './records';
import type { TFunction } from 'i18next';
import type {
  UsageMediaCost,
  UsageMediaMetrics,
  UsageMediaPrice,
  UsageMediaStatus,
  UsageModelPrices,
} from '@/types/usage';
import { formatCost, readUsdAmount } from './trend';

export const mediaTokenRates = [
  ['text', 'text_input', 'cached_text', 'text_output'],
  ['image', 'image_input', 'cached_image', 'image_output'],
  ['audio', 'audio_input', 'cached_audio', 'audio_output'],
] as const;
export const mediaMinuteRates = ['active', 'standby', 'video'] as const;
export const mediaDurations = [
  'seconds',
  'active_seconds',
  'standby_seconds',
  'video_seconds',
] as const;
export const audioTokenEstimates = ['estimated_input_tokens', 'estimated_output_tokens'] as const;
export const audioScenarios = ['input_only_micros', 'output_only_micros'] as const;
const priceFields = [
  ...mediaTokenRates.flatMap(([, input, cached, output]) => [input, cached, output]),
  ...mediaMinuteRates,
  'minimum_seconds',
  'character_input',
] as const;
const nonnegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isMediaKind = (kind: unknown): kind is UsageMediaPrice['kind'] =>
  kind === 'image' ||
  kind === 'realtime' ||
  kind === 'live' ||
  kind === 'speech' ||
  kind === 'audio';

export function readMediaPrice(raw: unknown): UsageMediaPrice | null {
  if (!isRecord(raw) || !isMediaKind(raw.kind)) return null;
  const price: UsageMediaPrice = { kind: raw.kind };
  if (raw.reference !== undefined) {
    if (typeof raw.reference !== 'boolean') return null;
    price.reference = raw.reference;
  }
  for (const field of priceFields) {
    const value = raw[field];
    if (value === undefined) continue;
    if (!nonnegative(value)) return null;
    price[field] = value;
  }
  return price;
}

/** A prefixed ID can inherit a media default, but never a flat price for the bare ID. */
export function mediaPriceId(
  key: string,
  prices: Record<string, UsageMediaPrice> | undefined,
  overrides: UsageModelPrices
) {
  if (!prices) return;
  if (Object.prototype.hasOwnProperty.call(prices, key)) return key;
  const slash = key.lastIndexOf('/');
  if (slash < 0) return;
  const base = key.slice(slash + 1).trim();
  if (
    Object.prototype.hasOwnProperty.call(prices, base) &&
    !Object.prototype.hasOwnProperty.call(overrides, base)
  )
    return base;
}

export const webRTCFields = [
  'webrtc_mode',
  'webrtc_transport',
  'webrtc_control',
  'webrtc_reconnects',
  'webrtc_fallback',
  'webrtc_gap',
] as const;

function readWebRTC(record: Record<string, unknown>, metrics: UsageMediaMetrics) {
  const {
    webrtc_mode: mode,
    webrtc_transport: transport,
    webrtc_control: control,
    webrtc_reconnects: retries,
    webrtc_fallback: fallback,
    webrtc_gap: gap,
  } = record;
  if (mode === 'direct' || mode === 'relay' || mode === 'auto') metrics.webrtc_mode = mode;
  if (transport === 'direct' || transport === 'relay') metrics.webrtc_transport = transport;
  if (control === 'automatic' || control === 'client' || control === 'shared' || control === 'none')
    metrics.webrtc_control = control;
  if (fallback === 'protocol' || fallback === 'control_unavailable' || fallback === 'single_offer')
    metrics.webrtc_fallback = fallback;
  if (gap === 'disconnected' || gap === 'no_control' || gap === 'no_final' || gap === 'no_usage')
    metrics.webrtc_gap = gap;
  if (nonnegative(retries) && Number.isSafeInteger(retries)) metrics.webrtc_reconnects = retries;
}

export interface UsageMediaDetail {
  media_usage?: UsageMediaMetrics;
  media_cost?: UsageMediaCost;
}

export const mediaStatus = (value: unknown): UsageMediaStatus =>
  value === 'reported' || value === 'estimated' || value === 'partial' ? value : 'unknown';

export function normalizeUsageMedia(record: Record<string, unknown>): UsageMediaDetail {
  const result: UsageMediaDetail = {};
  const usage = record.media_usage;
  if (isRecord(usage) && typeof usage.kind === 'string' && usage.kind.trim()) {
    const metrics: UsageMediaMetrics = {
      kind: usage.kind.trim(),
      status: mediaStatus(usage.status),
    };
    for (const field of mediaDurations) {
      const seconds = usage[field];
      if (nonnegative(seconds)) metrics[field] = seconds;
    }
    if (typeof usage.project === 'boolean') metrics.project = usage.project;
    if (
      metrics.kind === 'audio' &&
      nonnegative(usage.input_characters) &&
      Number.isSafeInteger(usage.input_characters)
    )
      metrics.input_characters = usage.input_characters;
    if (metrics.kind === 'live' || metrics.kind === 'realtime' || metrics.kind === 'speech')
      readWebRTC(usage, metrics);
    result.media_usage = metrics;
  }
  const cost = record.media_cost;
  if (isRecord(cost)) {
    const status = mediaStatus(cost.status);
    const evidence: UsageMediaCost = { status };
    const amount = cost.amount_micros;
    if (status !== 'unknown' && nonnegative(amount) && Number.isSafeInteger(amount)) {
      evidence.amount_micros = amount;
    }
    // Duration estimates describe the cost basis only. Never add them to observed tokens.
    if (
      cost.estimate_method === 'audio_duration' &&
      (status === 'estimated' || status === 'partial')
    ) {
      evidence.estimate_method = cost.estimate_method;
      for (const field of [...audioTokenEstimates, ...audioScenarios]) {
        const value = cost[field];
        if (nonnegative(value) && Number.isSafeInteger(value)) evidence[field] = value;
      }
    }
    result.media_cost = evidence;
  }
  return result;
}

export function mediaKindLabel(kind: string, t: TFunction) {
  return isMediaKind(kind) ? t('usage_stats.media_' + kind) : kind;
}

export function mediaCostLabel(cost: UsageMediaCost, t: TFunction) {
  if (cost.estimate_method === 'audio_duration' && cost.status === 'partial') {
    return t('usage_stats.media_billing.audio_partial');
  }
  return t('usage_stats.media_billing.cost_' + cost.status);
}

export function formatMediaAmount(
  cost: UsageMediaCost | undefined,
  locale: string,
  field: 'amount_micros' | (typeof audioScenarios)[number] = 'amount_micros'
) {
  const amount =
    cost?.status === 'unknown' ? null : readUsdAmount({ amount_micros: cost?.[field] });
  return amount == null ? '—' : formatCost(amount, locale);
}
