import { useCallback, useId, useRef, useState } from 'react';
import type { UsageModelPriceConfig, UsageModelPrices, UsagePricesResponse } from '@/types';
import { usagePriceKey } from '@/utils/usage';
import { mediaPriceId } from '@/utils/usage/media';

export const emptyRates: NonNullable<UsagePricesResponse['fast_defaults']> = {};
const parsePrice = (value: string): number | null => {
  const parsed = value.trim() === '' ? 0 : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

export const priceFields = [
  ['input-per-million', 'usage_stats.model_price_input'],
  ['output-per-million', 'usage_stats.model_price_output'],
  ['cached-input-per-million', 'usage_stats.model_price_cached_input'],
] as const;

export const hasPrice = (prices: UsageModelPrices, name: string) =>
  Object.prototype.hasOwnProperty.call(prices, name);

export type PriceSource = 'official' | 'media' | 'custom';
export function priceCatalog(data: UsagePricesResponse | null) {
  const media = data?.media_defaults;
  const custom = data?.models ?? {};
  const defaults = data?.defaults ?? {};
  const hasDefaults =
    Object.keys(defaults).length > 0 || Boolean(data?.fast_defaults || data?.ultrafast_defaults);
  const hasOfficialPrice = (name: string) =>
    hasPrice(defaults, name) ||
    hasPrice(data?.fast_defaults ?? emptyRates, name) ||
    hasPrice(data?.ultrafast_defaults ?? emptyRates, name);
  const billing = data?.billing;
  const standardTiers =
    !billing ||
    (billing['long-context'] &&
      !billing.accelerated &&
      !billing.priorities &&
      !billing.credentials);
  const customRows = Object.entries(custom);
  const sourceFor = (name: string): PriceSource => {
    if (hasOfficialPrice(name)) return 'official';
    return mediaPriceId(name, media, custom) ? 'media' : 'custom';
  };
  return {
    custom,
    customRows,
    defaults,
    hasDefaults,
    standardTiers,
    sourceFor,
    media,
    fast: data?.fast_defaults,
    ultrafast: data?.ultrafast_defaults,
    longContextDefaults: data?.long_context_defaults,
    asOf: data?.defaults_as_of,
  };
}
export type PriceCatalog = ReturnType<typeof priceCatalog>;

export function readFixedPrice(
  fieldValue: (key: keyof UsageModelPriceConfig) => string
): UsageModelPriceConfig | null {
  const input = parsePrice(fieldValue('input-per-million'));
  const output = parsePrice(fieldValue('output-per-million'));
  const cachedInput = parsePrice(fieldValue('cached-input-per-million'));
  if (input === null || output === null || cachedInput === null) return null;
  return {
    'input-per-million': input,
    'output-per-million': output,
    'cached-input-per-million': cachedInput,
  };
}

// Only touched fields are stored. Other inputs keep following the current server prices.
export function useModelPriceEditor() {
  const listId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [model, setModel] = useState('');
  const [draft, setDraft] = useState<Partial<Record<keyof UsageModelPriceConfig, string>>>({});
  const normalizedModel = usagePriceKey(model);
  const resetForm = useCallback(() => {
    setModel('');
    setDraft({});
  }, []);
  const editPrice = useCallback((name: string, price: UsageModelPriceConfig) => {
    setModel(name);
    setDraft(Object.fromEntries(priceFields.map(([key]) => [key, String(price[key] ?? 0)])));
    formRef.current?.querySelector<HTMLInputElement>('input[type="number"]')?.focus();
  }, []);
  const changeModel = (name: string) => {
    if (usagePriceKey(name) !== normalizedModel) setDraft({});
    setModel(name);
  };
  const changeField = (field: keyof UsageModelPriceConfig, value: string) => {
    setDraft({ ...draft, [field]: value });
  };
  return {
    listId,
    formRef,
    model,
    normalizedModel,
    draft,
    changeField,
    changeModel,
    resetForm,
    editPrice,
  };
}
