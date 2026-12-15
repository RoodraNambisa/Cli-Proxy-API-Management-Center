import { describe, expect, it } from 'vitest';
import { getApiStats, getModelStats } from '@/utils/usage';
import { normalizeUsageResponseMetrics } from './responseMetrics';
import { formatTps, tpsCalculation } from './throughput';

const legacy = {
  latency_ms: 10_000,
  ttft_ms: 8_000,
  first_packet_ms: 22,
  tokens: { input_tokens: 150_000, output_tokens: 900, reasoning_tokens: 800 },
};

describe('output throughput', () => {
  it('uses the inclusive output exactly once and the full duration on older servers', () => {
    expect(normalizeUsageResponseMetrics(legacy)).toMatchObject({ tps: 90, ttft_ms: 8000 });
    expect(normalizeUsageResponseMetrics({ ...legacy, tokens: { output_tokens: 900 } }).tps).toBe(
      90
    );
    expect(normalizeUsageResponseMetrics({ ...legacy, tps: 81.125 }).tps).toBe(81.125);
    expect(formatTps(0.001, 'zh-CN')).toBe('<0.01');
    expect(tpsCalculation(900, 359, 'zh-CN')).toBe('900 Token ÷ 0.359 s');
    expect(tpsCalculation(900, 359, 'ru')).toBe('900 Token ÷ 0,359 s');
    expect(tpsCalculation(900, 0)).toBe('');
    expect(tpsCalculation(900, 10000, 'zh-CN', 81.125)).toBe('');
    expect(formatTps(12.3125, 'ru')).toBe('12,31');
    for (const value of [undefined, NaN, null, 0, -1, Infinity]) {
      expect(formatTps(value)).toBe('—');
    }
  });

  it.each([
    { tps: null },
    { tps: 0 },
    { tps: NaN },
    { latency_ms: 0 },
    { latency_ms: -1 },
    { tokens: { output_tokens: 10, reasoning_tokens: 12 } },
    { tokens: { total_tokens: 1234 } },
    { tokens: { output_tokens: 50, image_output_tokens: 5 } },
    { request_path: '/v1/audio/speech' },
    { request_path: '/v1/images/edits' },
    { tps: 42, failed: true },
    { status_code: 503 },
    { execution: { status: 'incomplete' } },
    { generate: false },
    { auxiliary: true },
    { image_aggregation: { role: 'attempt' } },
  ])('rejects unavailable or ineligible samples %o', (patch) => {
    expect(normalizeUsageResponseMetrics({ ...legacy, ...patch }).tps).toBeUndefined();
  });

  it('uses the aggregate for a model across keys and never averages per-key averages', () => {
    const first = { tps: 90, tps_samples: 1 };
    const second = { tps: 200, tps_samples: 1 };
    const performance = {
      tps: 100,
      tps_samples: 2,
      tps_output_tokens: 1100,
      tps_duration_ms: 11000,
      latency_samples: 3,
      average_latency_ms: 4000,
      total_latency_ms: 12000,
    };
    const data = {
      apis: {
        first: {
          performance: first,
          models: { example: { performance: first, total_requests: 1 } },
        },
        second: {
          performance: second,
          models: { example: { performance: second, total_requests: 2 } },
        },
      },
      models: { example: { performance } },
    };
    expect(getApiStats(data, {}).map((key) => key.performance?.tps)).toEqual([90, 200]);
    expect(getApiStats(data, {})[1].models.example.performance?.tps).toBe(200);
    expect(getModelStats(data, {})[0]).toMatchObject({
      model: 'example',
      performance,
      averageLatencyMs: 4000,
      totalLatencyMs: 12000,
      latencySampleCount: 3,
    });
    expect(
      getModelStats({ apis: { old: { models: { example: { details: [legacy] } } } } }, {})[0]
    ).toMatchObject({
      averageLatencyMs: 10000,
      totalLatencyMs: 10000,
      latencySampleCount: 1,
    });
  });
});
