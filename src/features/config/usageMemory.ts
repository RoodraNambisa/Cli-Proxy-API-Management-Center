export const usageMemoryMaxDetails = {
  field: 'usageStatisticsMemoryMaxDetails',
  id: 'config-usage-memory-max-details',
  labelKey: 'config_management.visual.sections.system.usage_statistics_memory_max_details',
  key: 'usage-statistics-memory-max-details',
  max: 2_147_483_647,
  defaultValue: 1_000_000,
  error: 'integer_range_0_2147483647',
} as const;

export const usageMemoryRetentionDays = {
  field: 'usageStatisticsMemoryRetentionDays',
  id: 'config-usage-memory-retention-days',
  labelKey: 'config_management.visual.sections.system.usage_statistics_memory_retention_days',
  key: 'usage-statistics-memory-retention-days',
  max: 36_500,
  defaultValue: 0,
  error: 'integer_range_0_36500',
} as const;

export const usageMemoryFields = [usageMemoryMaxDetails, usageMemoryRetentionDays] as const;

export function validUsageMemoryValue(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;
}

export function readUsageMemoryInput(value: unknown, defaultValue: number) {
  if (value === undefined || value === 0) return String(defaultValue);
  return typeof value === 'number' ? String(value) : '';
}

export function parseUsageMemoryInput(input: string, max: number) {
  const text = input.trim();
  const value = Number(text);
  return /^\d+$/.test(text) && validUsageMemoryValue(value, max) ? value : undefined;
}

export function supportsUsageMemoryRetention(raw?: Record<string, unknown>) {
  return raw?.['usage-memory-retention-supported'] === true;
}
