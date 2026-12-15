import { expect, it } from 'vitest';
import {
  calculateCost,
  calculateTotalCost,
  effectiveUsageModelPrices,
  estimateRequestCost,
  getApiStats,
  getModelStats,
  normalizeUsagePrices,
  type UsageDetail,
} from './usage';

const short = {
  'input-per-million': 2,
  'output-per-million': 5,
  'cached-input-per-million': 0.25,
};
const long = {
  'min-input-tokens': 272001,
  'input-per-million': 16,
  'output-per-million': 60,
  'cached-input-per-million': 0.8,
};
const catalog = {
  models: {},
  defaults: { ' Alpha ': short },
  long_context_defaults: { ALPHA: long },
};
const prices = effectiveUsageModelPrices(normalizeUsagePrices(catalog));

function request(input: number, cached: number, output: number): UsageDetail {
  return {
    __modelName: ' Alpha ',
    timestamp: '2026-12-15T01:00:00Z',
    failed: false,
    source: '',
    auth_index: null,
    tokens: {
      input_tokens: input,
      cached_tokens: cached,
      output_tokens: output,
      total_tokens: input + output,
      cache_creation_tokens: 0,
      reasoning_tokens: 0,
    },
  };
}

it('selects the tier from input including cache and applies it to every part of one request', () => {
  expect(calculateCost(request(272000, 200000, 1000), prices)).toBeCloseTo(0.199, 10);
  expect(calculateCost(request(272001, 200000, 1000), prices)).toBeCloseTo(1.372016, 10);
  const cached = request(300000, 0, 0);
  cached.tokens.cache_tokens = 300000;
  expect(calculateCost(cached, prices)).toBeCloseTo(0.24, 10);
});

it('keeps separate short requests short even when their combined input exceeds the threshold', () => {
  const details = [request(200000, 0, 0), request(200000, 0, 0), request(300000, 0, 0)];
  const usage = { apis: { example: { models: { ALPHA: { details } } } } };
  expect(calculateTotalCost(usage, prices)).toBeCloseTo(5.6, 10);
  expect(getApiStats(usage, prices)[0].totalCost).toBeCloseTo(5.6, 10);
  expect(getModelStats(usage, prices)[0].cost).toBeCloseTo(5.6, 10);
});

it('respects different model thresholds, fixed custom prices and zero overrides', () => {
  const response = normalizeUsagePrices({
    ...catalog,
    long_context_defaults: { alpha: { ...long, 'min-input-tokens': 100 } },
  })!;
  const detail = request(100, 50, 5);
  const fixed = { ...short, 'cached-input-per-million': 0 };
  const free = { 'input-per-million': 0, 'output-per-million': 0, 'cached-input-per-million': 0 };
  for (const [rate, cost] of [[fixed, 0.000125], [free, 0]] as const) {
    const custom = effectiveUsageModelPrices({ ...response, models: { alpha: rate } });
    expect(calculateCost(detail, custom)).toBeCloseTo(cost, 10);
  }
  expect(calculateCost(detail, effectiveUsageModelPrices(response))).toBeCloseTo(0.00114, 10);
  expect(response.defaults?.alpha).toEqual(short);
});

it('supports servers without tiers and legacy browser prices', () => {
  const detail = request(300000, 100000, 1000);
  const legacy = { ' Alpha ': { prompt: 2, completion: 5, cache: 0.25 } };
  const official = normalizeUsagePrices({ models: {}, defaults: { alpha: short } });
  expect(calculateCost(detail, legacy)).toBeCloseTo(0.43, 10);
  expect(calculateCost(detail, effectiveUsageModelPrices(official))).toBeCloseTo(0.43, 10);
  expect(calculateCost(detail, {})).toBe(0);
});

const accelerated = {
  ...catalog,
  billing_revision: 'v1',
  billing: { 'long-context': true, accelerated: true },
  fast_defaults: {
    ' ALPHA ': {
      ...short,
      'input-per-million': 4,
      'long-context': { ...long, 'min-input-tokens': 100, 'input-per-million': 8 },
    },
  },
  ultrafast_defaults: { alpha: { ...short, 'input-per-million': 10 } },
};

it.each([
  ['priority', 0.0008],
  [' Fast ', 0.0008],
  ['ultrafast', 0.001],
  ['default', 0.0002],
  [undefined, 0.0002],
])('uses only outbound tier %s and the selected catalog threshold', (sent, amount) => {
  const detail = {
    ...request(100, 0, 0),
    effective_service_tier: sent,
    request_service_tier: 'ultrafast',
    response_service_tier: 'fast',
  };
  const rates = effectiveUsageModelPrices(normalizeUsagePrices(accelerated));
  expect(estimateRequestCost(detail, rates)).toEqual({ amount, estimated: false });
});

it('resolves each switch by real index, current priority and global value independently', () => {
  const billing = {
    'long-context': true,
    accelerated: false,
    priorities: { 5: { accelerated: true } },
    credentials: { actual: { 'long-context': false }, other: { accelerated: false } },
  };
  const rates = effectiveUsageModelPrices(normalizeUsagePrices({ ...accelerated, billing }));
  const detail = { ...request(300000, 0, 0), auth_index: 'actual', source: 'other', effective_service_tier: 'priority' };
  const priorities = new Map([['actual', 5], ['other', 5]]);
  expect(estimateRequestCost(detail, rates, priorities).amount).toBe(1.2);
  expect(estimateRequestCost({ ...detail, auth_index: 'other' }, rates, priorities).amount).toBe(4.8);
  priorities.set('actual', 0);
  expect(estimateRequestCost(detail, rates, priorities).amount).toBe(0.6);
});

it('falls back to the matching Standard tier and preserves fixed zero prices for every speed', () => {
  const detail = { ...request(300000, 100000, 1000), effective_service_tier: 'ultrafast' };
  const rates = effectiveUsageModelPrices(normalizeUsagePrices(accelerated));
  expect(estimateRequestCost(detail, rates)).toEqual({ amount: 3.34, estimated: true });
  const missing = effectiveUsageModelPrices(normalizeUsagePrices({ ...accelerated, ultrafast_defaults: {} }));
  expect(estimateRequestCost({ ...detail, tokens: request(100, 0, 0).tokens }, missing))
    .toEqual({ amount: 0.0002, estimated: true });
  const free = { 'input-per-million': 0, 'output-per-million': 0, 'cached-input-per-million': 0 };
  const custom = effectiveUsageModelPrices(normalizeUsagePrices({ ...accelerated, models: { alpha: free } }));
  expect(estimateRequestCost(detail, custom)).toEqual({ amount: 0, estimated: false });
  expect(calculateCost({ ...detail, effective_service_tier: 'fast' }, custom)).toBe(0);
});

it('rejects invalid nested rates, thresholds and overrides before a full rule replacement', () => {
  expect(normalizeUsagePrices({ ...accelerated, fast_defaults: { alpha: { ...short, 'long-context': short } } })).toBeNull();
  expect(normalizeUsagePrices({ ...accelerated, ultrafast_defaults: { alpha: { ...short, 'input-per-million': -1 } } })).toBeNull();
  expect(normalizeUsagePrices({
    ...accelerated,
    billing: { ...accelerated.billing, priorities: { 5: { accelerated: 'false' } } },
  })).toBeNull();
});

it('keeps historical totals and breakdowns on the outbound tier only', () => {
  const rates = effectiveUsageModelPrices(normalizeUsagePrices(accelerated));
  const details = [undefined, 'default', 'priority', 'ultrafast'].map((sent) => ({
    ...request(100, 0, 0),
    request_service_tier: 'ultrafast',
    service_tier: 'priority',
    response_service_tier: 'fast',
    effective_service_tier: sent,
  }));
  const usage = { apis: { fixture: { models: { alpha: { details } } } } };
  const expected = 0.0002 + 0.0002 + 0.0008 + 0.001;
  expect(calculateTotalCost(usage, rates)).toBeCloseTo(expected, 10);
  expect(getApiStats(usage, rates)[0].totalCost).toBeCloseTo(expected, 10);
  expect(getModelStats(usage, rates)[0].cost).toBeCloseTo(expected, 10);
});

it('uses the same credential for historical totals and breakdowns with legacy indexes', () => {
  const billing = {
    ...accelerated.billing,
    credentials: { actual: { accelerated: false, 'long-context': false } },
  };
  const rates = effectiveUsageModelPrices(normalizeUsagePrices({ ...accelerated, billing }));
  const details = [{ authIndex: 'actual' }, { AuthIndex: 'actual' }].map((index) => ({
    ...request(300000, 0, 0),
    ...index,
    effective_service_tier: 'fast',
  }));
  const usage = { apis: { fixture: { models: { alpha: { details } } } } };
  expect(calculateTotalCost(usage, rates)).toBe(1.2);
  expect(getApiStats(usage, rates)[0].totalCost).toBe(1.2);
  expect(getModelStats(usage, rates)[0].cost).toBe(1.2);
});

it('ignores malformed outbound tiers in historical breakdowns', () => {
  const rates = effectiveUsageModelPrices(normalizeUsagePrices(accelerated));
  const details = [
    { ...request(100, 0, 0), effective_service_tier: 1, response_service_tier: 'fast' },
  ];
  const usage = { apis: { fixture: { models: { alpha: { details } } } } };
  expect(calculateTotalCost(usage, rates)).toBe(0.0002);
  expect(getApiStats(usage, rates)[0].totalCost).toBe(0.0002);
  expect(getModelStats(usage, rates)[0].cost).toBe(0.0002);
});

it('uses a speed-only catalog entry exclusively for matching outbound requests', () => {
  const rates = effectiveUsageModelPrices(
    normalizeUsagePrices({
      ...accelerated,
      defaults: {},
      long_context_defaults: {},
      ultrafast_defaults: {},
    })
  );
  const detail = request(100, 0, 0);
  expect(calculateCost({ ...detail, effective_service_tier: 'fast' }, rates)).toBe(0.0008);
  expect(calculateCost(detail, rates)).toBe(0);
  expect(calculateCost({ ...detail, effective_service_tier: 'ultrafast' }, rates)).toBe(0);
});

it('keeps the default switches for older catalogs even when both speed tables are present', () => {
  const rates = effectiveUsageModelPrices(
    normalizeUsagePrices({ ...accelerated, billing: undefined })
  );
  for (const tier of ['priority', 'ultrafast']) {
    const detail = { ...request(300000, 0, 0), effective_service_tier: tier };
    expect(estimateRequestCost(detail, rates)).toEqual({ amount: 4.8, estimated: false });
  }
});
