export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const usageNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const getApisRecord = (usageData: unknown): Record<string, unknown> | null => {
  const usageRecord = isRecord(usageData) ? usageData : null;
  const apisRaw = usageRecord ? usageRecord.apis : null;
  return isRecord(apisRaw) ? apisRaw : null;
};

// Walk old nested Usage snapshots without flattening them first. Callers
// decide whether a timestamp is required for the calculation in question.
export function visitUsageRecords(
  apis: Record<string, unknown>,
  visit: (raw: Record<string, unknown>, model: string, endpoint: string) => void
) {
  for (const [endpoint, api] of Object.entries(apis)) {
    if (!isRecord(api) || !isRecord(api.models)) continue;
    for (const [model, group] of Object.entries(api.models)) {
      if (!isRecord(group) || !Array.isArray(group.details)) continue;
      for (const detail of group.details) {
        if (isRecord(detail)) visit(detail, model, endpoint);
      }
    }
  }
}
