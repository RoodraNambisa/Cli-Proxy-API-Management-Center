import type { TFunction } from 'i18next';
import type {
  UsageApiCost,
  UsageCostCoverage,
  UsageCostSeriesItem,
  UsageCostsResponse,
  UsageMediaStatus,
} from '@/types';
import { mediaStatus } from './media';
import { formatCost, readUsdAmount } from './trend';

export type CostStatus = 'unpriced' | UsageMediaStatus | 'partial-estimated';
export type DetailCost = { amount: number | null; status?: CostStatus };

// Auxiliary rows and image attempts contribute tokens without a primary request.
// Older reports may include priced counts only, or just the amount.
function coveredCost(
  item: UsageApiCost | UsageCostSeriesItem,
  { incomplete = false, requireCoverage = false } = {}
): DetailCost {
  const amount = readUsdAmount(item.cost);
  const coverage = item.coverage;
  const requests = coverage?.total_requests ?? item.requests ?? 0;
  const tokens = coverage?.total_tokens ?? item.total_tokens ?? item.tokens?.total_tokens ?? 0;
  // A model can have a rate even when the server could not calculate any amount.
  const calculatedRequests = coverage?.calculated_requests ?? coverage?.priced_requests;
  const calculatedTokens = coverage?.calculated_tokens ?? coverage?.priced_tokens;
  const requestEvidence = coverage?.calculation_request_coverage ?? calculatedRequests;
  const tokenEvidence = coverage?.calculation_token_coverage ?? calculatedTokens;
  const calculated = (requestEvidence ?? 0) > 0 || (tokenEvidence ?? 0) > 0;
  const partial =
    incomplete ||
    (coverage?.calculation_request_coverage ?? 1) < 1 ||
    (coverage?.calculation_token_coverage ?? 1) < 1 ||
    (calculatedRequests != null && calculatedRequests < requests) ||
    (calculatedTokens != null && calculatedTokens < tokens);

  if (!calculated && (amount === 0 || amount === null)) {
    const priced = (coverage?.priced_requests ?? 0) > 0 || (coverage?.priced_tokens ?? 0) > 0;
    const missingPrice =
      (requests > 0 && coverage?.priced_requests === 0) ||
      (tokens > 0 && coverage?.priced_tokens === 0);
    if (!priced && missingPrice) return { amount: null, status: 'unpriced' };
    if (partial || requireCoverage) return { amount: null };
  }
  if (amount == null || amount < 0) return { amount: null };
  // A zero-token request may be covered while all billable tokens lack a breakdown.
  if (amount === 0 && tokens > 0 && tokenEvidence === 0) return { amount: null };
  if (coverage?.estimated) return { amount, status: partial ? 'partial-estimated' : 'estimated' };
  return partial ? { amount, status: 'partial' } : { amount };
}

export function hasMediaCostGap(costs: UsageCostsResponse) {
  return costs.by_model?.some(
    (item) => item.media_status === 'unknown' || item.media_status === 'partial'
  );
}

export function totalCost(costs: UsageCostsResponse | null): DetailCost {
  if (!costs) return { amount: null };
  const { total, total_tokens, tokens, coverage } = costs;
  return coveredCost(
    { cost: total, total_tokens, tokens, coverage },
    {
      incomplete: Boolean(
        hasMediaCostGap(costs) || costs.unpriced_models?.length || costs.uncalculated_models?.length
      ),
      requireCoverage: coverage?.calculated_requests != null || coverage?.calculated_tokens != null,
    }
  );
}

// Undefined is an idle interval. A null amount is a gap in an active interval.
export function bucketCost(
  item: UsageCostSeriesItem,
  fallback?: UsageCostCoverage
): DetailCost | undefined {
  const requests = item.requests ?? item.coverage?.total_requests;
  const tokens = item.total_tokens ?? item.tokens?.total_tokens ?? item.coverage?.total_tokens;
  const point = coveredCost(
    { ...item, coverage: item.coverage ?? fallback },
    { requireCoverage: true }
  );
  // Range-wide coverage cannot turn an idle interval into a calculated zero.
  const idle = requests === 0 && (tokens ?? 0) === 0;
  if (idle && (point.amount === null || (point.amount === 0 && !item.coverage))) return undefined;
  return point;
}

export function costBreakdown(costs: UsageCostsResponse | null) {
  const byApi = new Map<string, DetailCost>();
  const byModel = new Map<string, DetailCost>();
  for (const item of costs?.by_api ?? []) {
    if (item.api) byApi.set(item.api, coveredCost(item));
  }
  const incomplete = new Set(costs?.uncalculated_models?.map((item) => item.model));
  for (const item of costs?.by_model ?? []) {
    if (!item.model) continue;
    if (item.priced === false) {
      byModel.set(item.model, { amount: null, status: 'unpriced' });
      continue;
    }
    const media = item.media_status == null ? undefined : mediaStatus(item.media_status);
    if (media === 'unknown') {
      byModel.set(item.model, { amount: null, status: 'unknown' });
      continue;
    }
    const coverage = {
      estimated: item.estimated || media === 'estimated',
      calculated_requests: item.calculated_requests,
      calculated_tokens: item.calculated_tokens,
    };
    const cost = coveredCost(
      { ...item, coverage },
      { incomplete: media === 'partial' || incomplete.has(item.model) }
    );
    if (media && !cost.status) cost.status = media;
    byModel.set(item.model, cost);
  }
  for (const item of costs?.unpriced_models ?? []) {
    if (item.model) byModel.set(item.model, { amount: null, status: 'unpriced' });
  }
  return { byApi, byModel };
}

export function formatDetailCost(
  value: number | null,
  status: CostStatus | undefined,
  locale: string,
  t: TFunction
) {
  if (status === 'unpriced') return t('usage_workspace.unpriced');
  if (status === 'unknown') return t('usage_stats.media_billing.cost_unknown');
  if (value == null || !Number.isFinite(value)) return '—';
  let amount = formatCost(value, locale);
  if (status === 'reported') return amount + ' · ' + t('usage_stats.media_billing.cost_reported');
  if (status === 'partial' || status === 'partial-estimated') {
    amount = t('usage_workspace.partial_cost', { amount });
  }
  return status === 'estimated' || status === 'partial-estimated'
    ? t('usage_workspace.estimated_cost', { amount })
    : amount;
}
