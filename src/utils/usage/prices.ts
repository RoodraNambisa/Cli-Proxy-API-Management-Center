import serverDefaults from '@/contracts/server-defaults.json';
import type {
  UsageModelPrices,
  UsagePricesResponse,
  EffectiveUsageModelPrices,
  UsageModelPriceConfig,
  UsageLongContextPrice,
  UsageAcceleratedPrice,
} from '@/types/usage';
import type { ModelPrice, UsageDetail } from './types';
import { normalizeAuthIndex } from './sources';
import { detailAuthIndex, collectUsageDetails } from './details';
import { billingSetting, normalizeBilling } from './billing';
import { isRecord } from './records';
import { readMediaPrice } from './media';

const TOKENS_PER_PRICE_UNIT = 1_000_000;

const MODEL_PRICE_STORAGE_KEY = 'cli-proxy-model-prices-v2';

// The server uses the same key for price writes, lookups and deletes.
export const usagePriceKey = (model: string) => model.trim().toLowerCase();

export function sameModelPrices(left: UsageModelPrices, right: UsageModelPrices): boolean {
  const names = Object.keys(left);
  return (
    names.length === Object.keys(right).length &&
    names.every((name) => {
      const a = left[name];
      const b = right[name];
      return (
        Object.prototype.hasOwnProperty.call(right, name) &&
        a['input-per-million'] === b['input-per-million'] &&
        a['output-per-million'] === b['output-per-million'] &&
        a['cached-input-per-million'] === b['cached-input-per-million']
      );
    })
  );
}

// The numeric estimator returns zero for an unpriced request. A model may
// still have a billable Fast or Ultrafast entry without a Standard rate.
const unpricedStandard = {
  'input-per-million': 0,
  'output-per-million': 0,
  'cached-input-per-million': 0,
};

export function effectiveUsageModelPrices(
  response: UsagePricesResponse | null
): EffectiveUsageModelPrices {
  const prices: EffectiveUsageModelPrices = Object.create(null);
  if (!response) return prices;
  const names = new Set([
    ...Object.keys(response.defaults ?? {}),
    ...Object.keys(response.fast_defaults ?? {}),
    ...Object.keys(response.ultrafast_defaults ?? {}),
  ]);
  for (const name of Object.keys(response.media_defaults ?? {})) names.delete(name);
  for (const name of names) {
    prices[name] = {
      ...(response.defaults?.[name] ?? unpricedStandard),
      longContext: response.long_context_defaults?.[name],
      fast: response.fast_defaults?.[name],
      ultrafast: response.ultrafast_defaults?.[name],
      billing: response.billing,
    };
  }
  // Replace the whole entry, even when every custom rate is zero.
  return Object.assign(prices, response.models);
}

export type CostPrices = EffectiveUsageModelPrices | Record<string, ModelPrice>;

export function findModelPrice(prices: CostPrices, name: string) {
  // Legacy browser prices may still have mixed-case keys.
  if (Object.prototype.hasOwnProperty.call(prices, name)) return prices[name];
  const key = usagePriceKey(name);
  return Object.prototype.hasOwnProperty.call(prices, key) ? prices[key] : undefined;
}

function tokenCount(value: unknown): number {
  const count = Number(value);
  return Number.isFinite(count) ? Math.max(count, 0) : 0;
}

/** Local estimates only. Historical reports, including compacted usage, come from /usage/costs. */
export function estimateRequestCost(
  detail: UsageDetail,
  modelPrices: CostPrices,
  currentPriorities?: ReadonlyMap<string, number>
) {
  const price = findModelPrice(modelPrices, detail.__modelName || '');
  const tokens = detail.tokens;
  if (!price || !tokens) return { amount: 0, estimated: false };
  const input = tokenCount(tokens.input_tokens);
  const output = tokenCount(tokens.output_tokens);
  const cached = Math.max(tokenCount(tokens.cached_tokens), tokenCount(tokens.cache_tokens));
  let rate: UsageModelPriceConfig | ModelPrice = price;
  let estimated = false;
  if ('input-per-million' in price) {
    const index = normalizeAuthIndex(detailAuthIndex(detail));
    const priority = index ? currentPriorities?.get(index) : undefined;
    const enabled = (field: 'long-context' | 'accelerated') =>
      price.billing
        ? billingSetting(price.billing, field, priority, index).enabled
        : serverDefaults.billing[field];
    const allowLong = enabled('long-context');
    const standardLong =
      allowLong && price.longContext && input >= price.longContext['min-input-tokens'];
    if (standardLong && price.longContext) rate = price.longContext;
    // Only the outbound tier is billable. The client and response may report different tiers.
    const tier = detail.effective_service_tier;
    const sent = typeof tier === 'string' ? tier.trim().toLowerCase() : undefined;
    const speed = sent === 'priority' ? 'fast' : sent;
    if (enabled('accelerated') && (speed === 'fast' || speed === 'ultrafast')) {
      const accelerated = price[speed];
      const long = accelerated?.['long-context'];
      if (!accelerated || (standardLong && !long)) estimated = true;
      else rate = allowLong && long && input >= long['min-input-tokens'] ? long : accelerated;
    }
  }
  const promptRate = 'prompt' in rate ? Number(rate.prompt) || 0 : rate['input-per-million'];
  const cacheRate = 'cache' in rate ? Number(rate.cache) || 0 : rate['cached-input-per-million'];
  const outputRate =
    'completion' in rate ? Number(rate.completion) || 0 : rate['output-per-million'];
  const total =
    (Math.max(input - cached, 0) * promptRate + cached * cacheRate + output * outputRate) /
    TOKENS_PER_PRICE_UNIT;
  return { amount: Number.isFinite(total) && total > 0 ? total : 0, estimated };
}

export function calculateCost(detail: UsageDetail, modelPrices: CostPrices): number {
  return estimateRequestCost(detail, modelPrices).amount;
}

/**
 * 计算总成本
 */
export function calculateTotalCost(usageData: unknown, modelPrices: CostPrices): number {
  const details = collectUsageDetails(usageData);
  if (!details.length || !Object.keys(modelPrices).length) {
    return 0;
  }
  return details.reduce((sum, detail) => sum + calculateCost(detail, modelPrices), 0);
}

function readUsageRate(price: Record<string, unknown>): UsageModelPriceConfig | null {
  const valid = (rate: unknown): rate is number =>
    typeof rate === 'number' && Number.isFinite(rate) && rate >= 0;
  const input = price['input-per-million'];
  const output = price['output-per-million'];
  const cached = price['cached-input-per-million'];
  if (!valid(input) || !valid(output) || !valid(cached)) return null;
  return {
    'input-per-million': input,
    'output-per-million': output,
    'cached-input-per-million': cached,
  };
}

export function normalizeUsageModelPrices(value: unknown): UsageModelPrices | null {
  if (!isRecord(value)) return null;
  const models: UsageModelPrices = Object.create(null);
  for (const [name, price] of Object.entries(value)) {
    const key = usagePriceKey(name);
    if (!key || models[key] || !isRecord(price)) return null;
    const rate = readUsageRate(price);
    if (!rate) return null;
    models[key] = rate;
  }
  return models;
}

function readLongRate(value: unknown): UsageLongContextPrice | null {
  if (!isRecord(value)) return null;
  const min = value['min-input-tokens'];
  const rate = readUsageRate(value);
  if (typeof min !== 'number' || !Number.isSafeInteger(min) || min <= 0 || !rate) return null;
  return { ...rate, 'min-input-tokens': min };
}

function readAcceleratedRates(value: unknown): Record<string, UsageAcceleratedPrice> | null {
  if (!isRecord(value)) return null;
  const rates: Record<string, UsageAcceleratedPrice> = Object.create(null);
  for (const [name, raw] of Object.entries(value)) {
    const key = usagePriceKey(name);
    if (!key || rates[key] || !isRecord(raw)) return null;
    const rate = readUsageRate(raw);
    if (!rate) return null;
    rates[key] = rate;
    if (raw['long-context'] !== undefined) {
      const long = readLongRate(raw['long-context']);
      if (!long) return null;
      rates[key]['long-context'] = long;
    }
  }
  return rates;
}

// Only an explicit, valid empty custom table permits an import.
export function normalizeUsagePrices(
  value: unknown
): (UsagePricesResponse & { models: UsageModelPrices }) | null {
  if (!isRecord(value)) return null;
  const models = normalizeUsageModelPrices(value.models);
  if (!models) return null;
  const response: UsagePricesResponse & { models: UsageModelPrices } = { models };
  if (value.defaults !== undefined) {
    const defaults = normalizeUsageModelPrices(value.defaults);
    if (!defaults) return null;
    response.defaults = defaults;
    if (typeof value.defaults_as_of === 'string') response.defaults_as_of = value.defaults_as_of;
  }
  if (value.long_context_defaults !== undefined) {
    if (!isRecord(value.long_context_defaults) || !response.defaults) return null;
    const tiers: Record<string, UsageLongContextPrice> = Object.create(null);
    for (const [name, price] of Object.entries(value.long_context_defaults)) {
      const key = usagePriceKey(name);
      const long = readLongRate(price);
      if (!response.defaults[key] || tiers[key] || !long) return null;
      tiers[key] = long;
    }
    response.long_context_defaults = tiers;
  }
  for (const field of ['fast_defaults', 'ultrafast_defaults'] as const) {
    if (value[field] === undefined) continue;
    const rates = readAcceleratedRates(value[field]);
    if (!rates) return null;
    response[field] = rates;
  }
  if (value.media_defaults !== undefined) {
    if (!isRecord(value.media_defaults)) return null;
    const media: NonNullable<UsagePricesResponse['media_defaults']> = Object.create(null);
    for (const [name, raw] of Object.entries(value.media_defaults)) {
      const key = usagePriceKey(name);
      const price = readMediaPrice(raw);
      if (!key || media[key] || !price) return null;
      media[key] = price;
      // Some catalogs still list these IDs in their older flat text tables.
      // Only remove those defaults from our copies. Explicit custom prices win.
      delete response.defaults?.[key];
      delete response.long_context_defaults?.[key];
      delete response.fast_defaults?.[key];
      delete response.ultrafast_defaults?.[key];
    }
    response.media_defaults = media;
    if (typeof value.media_defaults_as_of === 'string') {
      response.media_defaults_as_of = value.media_defaults_as_of;
    }
  }
  if (value.billing !== undefined) {
    const billing = normalizeBilling(value.billing);
    if (!billing || typeof value.billing_revision !== 'string') return null;
    response.billing = billing;
    response.billing_revision = value.billing_revision;
  }
  return response;
}

export function loadModelPrices(snapshot?: string): Record<string, ModelPrice> {
  try {
    if (typeof localStorage === 'undefined') {
      return {};
    }
    const raw = snapshot ?? localStorage.getItem(MODEL_PRICE_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return {};
    }
    const normalized: Record<string, ModelPrice> = Object.create(null);
    Object.entries(parsed).forEach(([model, price]: [string, unknown]) => {
      if (!model) return;
      const priceRecord = isRecord(price) ? price : null;
      const promptRaw = Number(priceRecord?.prompt);
      const completionRaw = Number(priceRecord?.completion);
      const cacheRaw = Number(priceRecord?.cache);

      if (
        !Number.isFinite(promptRaw) &&
        !Number.isFinite(completionRaw) &&
        !Number.isFinite(cacheRaw)
      ) {
        return;
      }

      const prompt = Number.isFinite(promptRaw) && promptRaw >= 0 ? promptRaw : 0;
      const completion = Number.isFinite(completionRaw) && completionRaw >= 0 ? completionRaw : 0;
      const cache =
        Number.isFinite(cacheRaw) && cacheRaw >= 0
          ? cacheRaw
          : Number.isFinite(promptRaw) && promptRaw >= 0
            ? promptRaw
            : prompt;

      normalized[model] = {
        prompt,
        completion,
        cache,
      };
    });
    // When importing a snapshot, never delete the local copy after a partial decode.
    if (snapshot !== undefined && Object.keys(normalized).length !== Object.keys(parsed).length) {
      return {};
    }
    return normalized;
  } catch {
    return {};
  }
}

export function buildSharedModelPricesFromLegacy(
  prices: Record<string, ModelPrice>
): UsageModelPrices {
  return Object.fromEntries(
    Object.entries(prices).map(([name, price]) => [
      name,
      {
        'input-per-million': Math.max(Number(price.prompt) || 0, 0),
        'output-per-million': Math.max(Number(price.completion) || 0, 0),
        'cached-input-per-million': Math.max(Number(price.cache) || 0, 0),
      },
    ])
  );
}

/**
 * 保存模型价格到 localStorage
 */
export function saveModelPrices(prices: Record<string, ModelPrice>): void {
  try {
    if (typeof localStorage === 'undefined') {
      return;
    }
    localStorage.setItem(MODEL_PRICE_STORAGE_KEY, JSON.stringify(prices));
  } catch {
    console.warn('保存模型价格失败');
  }
}
