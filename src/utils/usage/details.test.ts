import { describe, expect, it } from 'vitest';
import {
  collectUsageDetails,
  collectUsageDetailsWithEndpoint,
  computeKeyStats,
  computeKeyStatsFromDetails,
} from '@/utils/usage';

function snapshot() {
  const usage = {
    timestamp: '2026-01-01T00:00:00.000Z',
    source: 'provider',
    auth_index: 'credential',
    latency_ms: 50,
    tokens: { total_tokens: 40, input_tokens: 24, output_tokens: 16 },
    media_usage: { kind: 'realtime', status: 'reported', seconds: 8.8 },
    media_cost: { status: 'estimated', amount_micros: 7040 },
  };
  return {
    apis: {
      'POST /v1/responses': { models: { 'model-a': { details: [null, usage] } } },
      invalid: [],
      'GET /v1/models': {
        models: {
          empty: null,
          'model-b': {
            details: [
              {
                ...usage,
                failed: true,
                request_method: 'post',
                request_path: '/v1/realtime?demo=1',
              },
            ],
          },
        },
      },
    },
  };
}

describe('usage detail projections', () => {
  it.each([true, false])(
    'keeps endpoint and plain rows independent (endpoint first %s)',
    (first) => {
      const data = snapshot();
      if (first) collectUsageDetailsWithEndpoint(data);
      const plain = collectUsageDetails(data);
      const routed = collectUsageDetailsWithEndpoint(data);
      expect(plain).toBe(collectUsageDetails(data));
      expect(routed).toBe(collectUsageDetailsWithEndpoint(data));
      expect(plain).toHaveLength(2);
      expect(routed.map((row) => row.__endpoint)).toEqual([
        'POST /v1/responses',
        'POST /v1/realtime',
      ]);
      for (const [index, row] of plain.entries()) {
        expect(row).not.toHaveProperty('__endpoint');
        expect(row).not.toHaveProperty('request_path');
        expect(row.media_cost?.amount_micros).toBe(7040);
        expect(routed[index]).toMatchObject(row);
        expect(routed[index]).not.toBe(row);
      }
      expect(computeKeyStats(data)).toEqual(computeKeyStatsFromDetails(plain));
    }
  );

  it('counts legacy entries without a timestamp only in raw key stats', () => {
    const data = { apis: { group: { models: { model: { details: [{ auth_index: 0 }] } } } } };
    expect(collectUsageDetails(data)).toEqual([]);
    expect(computeKeyStats(data).byAuthIndex['0']).toEqual({ success: 1, failure: 0 });
  });
});
