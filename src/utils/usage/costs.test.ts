import { describe, expect, it } from 'vitest';
import type { UsageCostCoverage } from '@/types';
import { bucketCost, costBreakdown, totalCost } from './costs';

const zero = { amount_micros: 0 };
const paid = { amount_micros: 5_000 };
const mixed = {
  total_requests: 1,
  priced_requests: 0,
  calculated_requests: 0,
  total_tokens: 2500,
  priced_tokens: 2000,
  calculated_tokens: 2000,
};

function api(coverage: UsageCostCoverage, cost = zero) {
  return costBreakdown({ by_api: [{ api: 'test', coverage, cost }] }).byApi.get('test');
}

describe('usage cost coverage', () => {
  it.each([paid, zero])('keeps a partially calculated auxiliary cost of %o', (cost) => {
    expect(api(mixed, cost)).toEqual({ amount: cost.amount_micros / 1e6, status: 'partial' });
  });

  it('accepts a free auxiliary-only row and marks token gaps despite full request coverage', () => {
    expect(api({ ...mixed, total_requests: 0, total_tokens: 2000 })).toEqual({ amount: 0 });
    expect(api({ ...mixed, priced_requests: 1, calculated_requests: 1 })).toEqual({
      amount: 0,
      status: 'partial',
    });
  });

  it('distinguishes unpriced tokens from priced tokens with no usable breakdown', () => {
    const tokensOnly = { ...mixed, total_requests: 0, calculated_tokens: 0 };
    expect(api({ ...tokensOnly, priced_tokens: 0 })).toEqual({ amount: null, status: 'unpriced' });
    expect(api(tokensOnly)).toEqual({ amount: null });
    expect(
      api({ ...tokensOnly, total_requests: 1, priced_requests: 1, calculated_requests: 1 })
    ).toEqual({ amount: null });
  });

  it('uses row totals and supports older responses without calculation counts', () => {
    const { byApi } = costBreakdown({
      by_api: [
        { api: 'tokens', total_tokens: 8, coverage: { calculated_tokens: 3 }, cost: zero },
        { api: 'old', requests: 2, coverage: { priced_requests: 1 }, cost: paid },
        { api: 'free', cost: zero },
        { api: 'missing', coverage: { calculated_tokens: 3 } },
      ],
    });
    expect(byApi.get('tokens')).toEqual({ amount: 0, status: 'partial' });
    expect(byApi.get('old')).toEqual({ amount: 0.005, status: 'partial' });
    expect(byApi.get('free')).toEqual({ amount: 0 });
    expect(byApi.get('missing')).toEqual({ amount: null });
  });

  it('keeps a known zero subtotal for uncalculated models without inventing unknown amounts', () => {
    const { byModel } = costBreakdown({
      by_model: [
        {
          model: 'free',
          priced: true,
          requests: 0,
          calculated_requests: 0,
          total_tokens: 9,
          calculated_tokens: 4,
          cost: zero,
        },
        {
          model: 'mixed',
          priced: true,
          requests: 1,
          calculated_requests: 0,
          total_tokens: 9,
          calculated_tokens: 4,
          cost: paid,
        },
        {
          model: 'unknown',
          priced: true,
          requests: 0,
          calculated_requests: 0,
          total_tokens: 5,
          calculated_tokens: 0,
          cost: zero,
        },
        { model: 'unpriced', priced: false, cost: zero },
      ],
      uncalculated_models: [
        { model: 'free', total_tokens: 5 },
        { model: 'unknown', total_tokens: 5 },
      ],
    });
    expect(byModel.get('free')).toEqual({ amount: 0, status: 'partial' });
    expect(byModel.get('mixed')).toEqual({ amount: 0.005, status: 'partial' });
    expect(byModel.get('unknown')).toEqual({ amount: null });
    expect(byModel.get('unpriced')).toEqual({ amount: null, status: 'unpriced' });
  });
});

it('keeps range estimates out of explicitly idle buckets', () => {
  const coverage = { ...mixed, estimated: true };
  expect(totalCost({ total: paid, coverage })).toEqual({
    amount: 0.005,
    status: 'partial-estimated',
  });
  expect(bucketCost({ requests: 0, total_tokens: 0, cost: zero }, coverage)).toBeUndefined();
  expect(bucketCost({ requests: 0, cost: paid }, coverage)).toEqual({
    amount: 0.005,
    status: 'partial-estimated',
  });
  expect(bucketCost({ requests: 1, total_tokens: 10, cost: paid }, coverage)).toEqual({
    amount: 0.005,
    status: 'partial-estimated',
  });
});

it('uses model cost evidence even when there are no tokens or all requests have prices', () => {
  const { byModel } = costBreakdown({
    by_model: [
      { model: 'live', media_status: 'reported', requests: 1, calculated_requests: 1, cost: paid },
      { model: 'reference', media_status: 'estimated', cost: paid },
      { model: 'mixed', media_status: 'partial', cost: paid },
      { model: 'subset', media_status: 'partial', estimated: true, cost: paid },
      { model: 'unknown', media_status: 'unknown', priced: true, cost: zero },
      { model: 'missing', media_status: 'estimated' },
      { model: 'free', media_status: 'reported', cost: zero },
    ],
  });
  expect(byModel.get('live')).toEqual({ amount: 0.005, status: 'reported' });
  expect(byModel.get('reference')).toEqual({ amount: 0.005, status: 'estimated' });
  expect(byModel.get('mixed')).toEqual({ amount: 0.005, status: 'partial' });
  expect(byModel.get('subset')).toEqual({ amount: 0.005, status: 'partial-estimated' });
  expect(byModel.get('unknown')).toEqual({ amount: null, status: 'unknown' });
  expect(byModel.get('missing')?.amount).toBeNull();
  expect(byModel.get('free')).toEqual({ amount: 0, status: 'reported' });
});

it('does not show a zero total for unknown media or infer a complete subtotal from token coverage', () => {
  const pricedOnly = {
    total_requests: 1,
    priced_requests: 1,
    request_coverage: 1,
    calculation_request_coverage: 0,
  };
  expect(totalCost({ total: zero, coverage: pricedOnly }).amount).toBeNull();
  expect(api(pricedOnly)?.amount).toBeNull();
  expect(
    totalCost({ total: zero, by_model: [{ model: 'live', media_status: 'unknown' }] }).amount
  ).toBeNull();
  expect(
    totalCost({
      total: paid,
      coverage: {
        estimated: true,
        calculation_request_coverage: 0.5,
        calculation_token_coverage: 1,
      },
    })
  ).toEqual({ amount: 0.005, status: 'partial-estimated' });
  expect(
    bucketCost({
      cost: zero,
      requests: 1,
      coverage: { priced_requests: 1, calculated_requests: 0, total_tokens: 0 },
    })
  ).toEqual({ amount: null });
});
