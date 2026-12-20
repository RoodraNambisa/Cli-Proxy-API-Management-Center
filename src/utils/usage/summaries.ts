import type { UsagePerformance } from '@/types/usage';
import { isRecord, getApisRecord } from './records';
import { type CostPrices, findModelPrice, calculateCost } from './prices';
import type { ApiStats, UsageDetail, ModelStatsSummary } from './types';
import { maskUsageSensitiveValue } from './sources';
import {
  type LatencyAccumulator,
  createLatencyAccumulator,
  extractLatencyMs,
  addLatencySample,
  finalizeLatencyStats,
} from './latency';

const readPerformance = (summary: unknown): UsagePerformance | undefined =>
  isRecord(summary) && isRecord(summary.performance) ? summary.performance : undefined;

/**
 * 获取 API 统计数据
 */
export function getApiStats(usageData: unknown, modelPrices: CostPrices): ApiStats[] {
  const apis = getApisRecord(usageData);
  if (!apis) return [];
  const result: ApiStats[] = [];

  Object.entries(apis).forEach(([endpoint, apiData]) => {
    if (!isRecord(apiData)) return;
    const models: ApiStats['models'] = {};
    let derivedSuccessCount = 0;
    let derivedFailureCount = 0;
    let totalCost = 0;

    const modelsData = isRecord(apiData.models) ? apiData.models : {};
    Object.entries(modelsData).forEach(([modelName, modelData]) => {
      if (!isRecord(modelData)) return;
      const details = Array.isArray(modelData.details) ? modelData.details : [];
      const hasExplicitCounts =
        typeof modelData.success_count === 'number' || typeof modelData.failure_count === 'number';
      const hasOutcomeCounts = hasExplicitCounts || details.length > 0;

      let successCount = 0;
      let failureCount = 0;
      if (hasExplicitCounts) {
        successCount += Number(modelData.success_count) || 0;
        failureCount += Number(modelData.failure_count) || 0;
      }

      const price = findModelPrice(modelPrices, modelName);
      if (details.length > 0 && (!hasExplicitCounts || price)) {
        details.forEach((detail) => {
          const detailRecord = isRecord(detail) ? detail : null;
          if (!hasExplicitCounts) {
            if (detailRecord?.failed === true) {
              failureCount += 1;
            } else {
              successCount += 1;
            }
          }

          if (price && detailRecord) {
            totalCost += calculateCost(
              { ...(detailRecord as unknown as UsageDetail), __modelName: modelName },
              modelPrices
            );
          }
        });
      }

      models[modelName] = {
        performance: readPerformance(modelData),
        requests: Number(modelData.total_requests) || 0,
        successCount,
        failureCount,
        hasOutcomeCounts,
        tokens: Number(modelData.total_tokens) || 0,
      };
      derivedSuccessCount += successCount;
      derivedFailureCount += failureCount;
    });

    const hasApiExplicitCounts =
      typeof apiData.success_count === 'number' || typeof apiData.failure_count === 'number';
    const successCount = hasApiExplicitCounts
      ? Number(apiData.success_count) || 0
      : derivedSuccessCount;
    const failureCount = hasApiExplicitCounts
      ? Number(apiData.failure_count) || 0
      : derivedFailureCount;
    const hasOutcomeCounts =
      hasApiExplicitCounts || Object.values(models).some((model) => model.hasOutcomeCounts);

    result.push({
      endpoint: maskUsageSensitiveValue(endpoint) || endpoint,
      performance: readPerformance(apiData),
      totalRequests: Number(apiData.total_requests) || 0,
      successCount,
      failureCount,
      hasOutcomeCounts,
      totalTokens: Number(apiData.total_tokens) || 0,
      totalCost,
      models,
    });
  });

  return result;
}

/**
 * 获取模型统计数据
 */
export function getModelStats(usageData: unknown, modelPrices: CostPrices): ModelStatsSummary[] {
  const apis = getApisRecord(usageData);
  if (!apis) return [];

  const summaries = isRecord(usageData) && isRecord(usageData.models) ? usageData.models : {};
  const modelMap = new Map<
    string,
    {
      requests: number;
      successCount: number;
      failureCount: number;
      hasOutcomeCounts: boolean;
      tokens: number;
      cost: number;
      latency: LatencyAccumulator;
    }
  >();

  Object.values(apis).forEach((apiData) => {
    if (!isRecord(apiData)) return;
    const modelsRaw = apiData.models;
    const models = isRecord(modelsRaw) ? modelsRaw : null;
    if (!models) return;

    Object.entries(models).forEach(([modelName, modelData]) => {
      if (!isRecord(modelData)) return;
      const existing = modelMap.get(modelName) || {
        requests: 0,
        successCount: 0,
        failureCount: 0,
        hasOutcomeCounts: true,
        tokens: 0,
        cost: 0,
        latency: createLatencyAccumulator(),
      };
      existing.requests += Number(modelData.total_requests) || 0;
      existing.tokens += Number(modelData.total_tokens) || 0;

      const details = Array.isArray(modelData.details) ? modelData.details : [];

      const price = findModelPrice(modelPrices, modelName);

      const hasExplicitCounts =
        typeof modelData.success_count === 'number' || typeof modelData.failure_count === 'number';
      if (hasExplicitCounts) {
        existing.successCount += Number(modelData.success_count) || 0;
        existing.failureCount += Number(modelData.failure_count) || 0;
      }
      if (
        !hasExplicitCounts &&
        details.length === 0 &&
        (Number(modelData.total_requests) || 0) > 0
      ) {
        existing.hasOutcomeCounts = false;
      }

      if (details.length > 0) {
        details.forEach((detail) => {
          const detailRecord = isRecord(detail) ? detail : null;
          const latencyMs = extractLatencyMs(detailRecord);
          if (!hasExplicitCounts) {
            if (detailRecord?.failed === true) {
              existing.failureCount += 1;
            } else {
              existing.successCount += 1;
            }
          }

          addLatencySample(existing.latency, latencyMs);

          if (price && detailRecord) {
            existing.cost += calculateCost(
              { ...(detailRecord as unknown as UsageDetail), __modelName: modelName },
              modelPrices
            );
          }
        });
      }
      modelMap.set(modelName, existing);
    });
  });

  return Array.from(modelMap.entries())
    .map(([model, stats]) => {
      // Summary responses have no detail arrays. Legacy inline snapshots still do.
      const performance = readPerformance(summaries[model]);
      const latencyStats = finalizeLatencyStats(stats.latency);
      return {
        model,
        requests: stats.requests,
        successCount: stats.successCount,
        failureCount: stats.failureCount,
        hasOutcomeCounts: stats.hasOutcomeCounts,
        tokens: stats.tokens,
        cost: stats.cost,
        performance,
        averageLatencyMs: performance?.average_latency_ms ?? latencyStats.averageMs,
        totalLatencyMs: performance?.total_latency_ms ?? latencyStats.totalMs,
        latencySampleCount: performance?.latency_samples ?? latencyStats.sampleCount,
      };
    })
    .sort((a, b) => b.requests - a.requests);
}
