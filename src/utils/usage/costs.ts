import type { TFunction } from 'i18next';
import type { UsageCostsResponse } from '@/types';
import { formatCost, readUsdAmount } from './trend';

export type CostStatus = 'unpriced' | 'partial';
type DetailCost = { amount: number | null; status?: CostStatus };

function detailCost(
  amount: number | null,
  requests?: number,
  calculated?: number,
  unpriced = false
): DetailCost {
  if (unpriced) return { amount: null, status: 'unpriced' };
  if (calculated === 0 && requests) return { amount: null };
  if (calculated != null && requests && calculated < requests) {
    return { amount, status: 'partial' };
  }
  return { amount };
}

export function costBreakdown(costs: UsageCostsResponse | null) {
  const byApi = new Map<string, DetailCost>();
  const byModel = new Map<string, DetailCost>();
  for (const item of costs?.by_api ?? []) {
    if (!item.api) continue;
    const coverage = item.coverage;
    const requests = coverage?.total_requests ?? item.requests;
    byApi.set(
      item.api,
      detailCost(
        readUsdAmount(item.cost),
        requests,
        coverage?.calculated_requests ?? coverage?.priced_requests,
        coverage?.priced_requests === 0 && Boolean(requests)
      )
    );
  }
  for (const item of costs?.by_model ?? []) {
    if (!item.model) continue;
    byModel.set(
      item.model,
      detailCost(
        readUsdAmount(item.cost),
        item.requests,
        item.calculated_requests,
        item.priced === false
      )
    );
  }
  for (const item of costs?.unpriced_models ?? []) {
    if (item.model) byModel.set(item.model, { amount: null, status: 'unpriced' });
  }
  for (const item of costs?.uncalculated_models ?? []) {
    if (!item.model) continue;
    const cost = byModel.get(item.model);
    if (cost && !cost.status)
      byModel.set(item.model, { amount: cost.amount || null, status: 'partial' });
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
  if (value == null || !Number.isFinite(value)) return '—';
  const amount = formatCost(value, locale);
  return status === 'partial' ? t('usage_workspace.partial_cost', { amount }) : amount;
}
