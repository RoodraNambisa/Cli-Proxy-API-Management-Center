import type { AuthFileItem } from '@/types';
import { resolveCodexPlanType } from '@/utils/quota';

const stringifySearchValue = (value: unknown): string => {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
};

export const matchesQuotaSearch = (
  file: AuthFileItem,
  normalizedSearch: string,
  sectionType: string
): boolean => {
  if (!normalizedSearch) return true;

  return [
    file.name,
    file.email,
    file.display_name,
    file.project_id,
    file.projectId,
    file.project,
    sectionType === 'xai' ? 'grok' : undefined,
    file.type,
    file.provider,
    sectionType,
    file.status,
    file.note,
    file.authIndex,
    file['auth_index'],
    file.statusMessage,
    file['status_message'],
    file.error,
    file['error_message'],
    file['last_error'],
    file.lastError,
    file.planType,
    file['plan_type'],
    resolveCodexPlanType(file),
  ].some((value) => stringifySearchValue(value).toLowerCase().includes(normalizedSearch));
};
