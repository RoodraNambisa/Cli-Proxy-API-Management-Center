import serverDefaults from '@/contracts/server-defaults.json';
import { isAlias, isScalar, type Document } from 'yaml';
import { mergedYamlNode } from '@/utils/requestScopedErrorsYaml';

export const usageMemoryMaxDetails = {
  field: 'usageStatisticsMemoryMaxDetails',
  id: 'config-usage-memory-max-details',
  labelKey: 'config_management.visual.sections.system.usage_statistics_memory_max_details',
  key: 'usage-statistics-memory-max-details',
  max: 2_147_483_647,
  defaultValue: serverDefaults.usageMemory.maxDetails,
  error: 'integer_range_0_2147483647',
} as const;

export const usageMemoryRetentionDays = {
  field: 'usageStatisticsMemoryRetentionDays',
  id: 'config-usage-memory-retention-days',
  labelKey: 'config_management.visual.sections.system.usage_statistics_memory_retention_days',
  key: 'usage-statistics-memory-retention-days',
  max: 36_500,
  defaultValue: serverDefaults.usageMemory.retentionDays,
  error: 'integer_range_0_36500',
} as const;

export const usageMemoryFields = [usageMemoryMaxDetails, usageMemoryRetentionDays] as const;

export function validUsageMemoryValue(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;
}

// yaml.v3 accepts digit separators and legacy octal integers, but rejects
// floats such as 1.0 even when toJS() would produce an integer.
export function readUsageMemoryYaml(doc: Document, key: string): number | null | undefined {
  const field = mergedYamlNode(doc, [key]);
  if (field === undefined) return undefined;
  const node = isAlias(field) ? field.resolve(doc) : field;
  if (!isScalar(node)) return null;
  if (node.tag ? node.tag !== 'tag:yaml.org,2002:int' : node.type !== 'PLAIN') return null;
  const raw = node.source ?? '';
  if (!/^[+-]?\d/.test(raw)) return null;
  const digits = raw.replace(/^[+-]/, '').replace(/_/g, '');
  if (!/^(?:0|[1-9]\d*|0[0-7]+|0o[0-7]+|0b[01]+|0x[\da-f]+)$/i.test(digits)) return null;
  const value = /^0[0-7]+$/.test(digits) ? parseInt(digits, 8) : Number(digits);
  return raw.startsWith('-') ? -value : value;
}

export function readUsageMemoryInput(
  doc: Document,
  { key, defaultValue }: (typeof usageMemoryFields)[number]
) {
  const value = readUsageMemoryYaml(doc, key);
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
