import { useMemo } from 'react';
import type { UsageAuthSummary } from '@/types';
import { normalizeAuthIndex } from '@/utils/usage';
import { parseTimestampMs } from '@/utils/timestamp';

export interface AuthFileUsageSummary {
  cost?: UsageAuthSummary['cost'];
  requestCount: number;
  successCount: number;
  failureCount: number;
  totalTokens: number;
  modelCount: number;
  latestTimestampMs: number | null;
}

// Auxiliary usage may incur a charge without adding a primary request.
export function hasCredentialUsage(summary?: AuthFileUsageSummary): summary is AuthFileUsageSummary {
  return !!summary && (summary.requestCount > 0 || summary.totalTokens > 0 || !!summary.cost);
}

export function credentialSuccessRate(summary?: AuthFileUsageSummary) {
  if (!summary?.requestCount) return '—';
  const rate = Math.round((1000 * summary.successCount) / summary.requestCount) / 10;
  if (rate === 100 && summary.successCount < summary.requestCount) return '>99.9%';
  if (rate === 0 && summary.successCount > 0) return '<0.1%';
  return rate + '%';
}

const createSummary = (): AuthFileUsageSummary => ({
  requestCount: 0,
  successCount: 0,
  failureCount: 0,
  totalTokens: 0,
  modelCount: 0,
  latestTimestampMs: null,
});

const toNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const getLatestTimestampMs = (auth: UsageAuthSummary): number | null => {
  const raw =
    typeof auth.last_used_at === 'string'
      ? auth.last_used_at
      : typeof auth.lastUsedAt === 'string'
        ? auth.lastUsedAt
        : '';
  if (!raw) return null;
  const parsed = parseTimestampMs(raw);
  return Number.isNaN(parsed) ? null : parsed;
};

export function useAuthFilesUsageSummary(usageAuths: UsageAuthSummary[], showCost: boolean) {
  return useMemo(() => {
    const cache = new Map<string, AuthFileUsageSummary>();

    usageAuths.forEach((auth) => {
      const authIndexKey = normalizeAuthIndex(auth.auth_index ?? auth.authIndex);
      if (!authIndexKey) return;

      const summary = createSummary();
      if (showCost && auth.cost) summary.cost = auth.cost;
      summary.requestCount = Math.max(toNumber(auth.total_requests), 0);
      summary.successCount = Math.max(toNumber(auth.success_count), 0);
      summary.failureCount = Math.max(toNumber(auth.failure_count), 0);
      summary.totalTokens = Math.max(
        toNumber(auth.total_tokens),
        toNumber(auth.tokens?.total_tokens),
        0
      );
      summary.modelCount = Math.max(toNumber(auth.model_count ?? auth.modelCount), 0);
      summary.latestTimestampMs = getLatestTimestampMs(auth);

      cache.set(authIndexKey, summary);
    });

    return cache;
  }, [usageAuths, showCost]);
}
