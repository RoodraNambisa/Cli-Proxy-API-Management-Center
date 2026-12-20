import type { AuthFileItem } from '@/types';
import { resolveCodexPlanType } from '@/utils/quota';
import { getAuthFileStatusMessage, normalizeProviderKey, parsePriorityValue } from './constants';
import type { AuthFilesSortMode } from './uiState';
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

// Search ordered literal fragments on one line. A single wildcard must
// neither cross fields nor cause the matcher to revisit earlier choices.
export function credentialSearch(value: string) {
  const needle = value.trim().toLowerCase();
  if (!needle) return undefined;
  const parts = needle.split('*').filter(Boolean);
  if (!parts.length) return () => true;
  if (parts.length === 1) return (text: string) => text.toLowerCase().includes(parts[0]);
  const matchesLine = (line: string) => {
    let from = 0;
    for (const part of parts) {
      const index = line.indexOf(part, from);
      if (index === -1) return false;
      from = index + part.length;
    }
    return true;
  };
  return (text: string) =>
    text
      .toLowerCase()
      .split(/[\n\r\u2028\u2029]/)
      .some(matchesLine);
}

export function matchesCredential(item: AuthFileItem, matches: (text: string) => boolean) {
  return [
    item.name,
    item.auth_index ?? item.authIndex,
    item.display_name,
    item.config_ref?.parent_name,
    item.email,
    item.type,
    item.provider,
    resolveCodexPlanType(item),
    item.status,
    item.note,
    item.error,
    item['error_message'],
    item['last_error'],
    item.lastError,
    item.account_info_recovery_state,
    item.account_info_recovery_stop_reason,
    item.account_info_last_failure,
    getAuthFileStatusMessage(item),
  ].some((value) => matches(stringifySearchValue(value)));
}

const byPriority = (a: AuthFileItem, b: AuthFileItem) =>
  (parsePriorityValue(b.priority) ?? 0) - (parsePriorityValue(a.priority) ?? 0);

function byName(a: AuthFileItem, b: AuthFileItem) {
  return a.name.localeCompare(b.name);
}

// Match the server's ordering of unsigned ranks without rounding to a Number.
// Old servers may omit the rank. A missing or malformed position sorts last.
function position(file: AuthFileItem) {
  const rank = String(file.fill_order?.position ?? '');
  return /^\d+$/.test(rank) ? rank.replace(/^0+/, '') : '';
}

export function sortedCredentials(filtered: readonly AuthFileItem[], sortMode: AuthFilesSortMode) {
  const copy = [...filtered];
  if (sortMode === 'default') {
    copy.sort((a, b) => {
      const providerA = normalizeProviderKey(String(a.provider ?? a.type ?? 'unknown'));
      const providerB = normalizeProviderKey(String(b.provider ?? b.type ?? 'unknown'));
      const providerCompare = providerA.localeCompare(providerB);
      if (providerCompare !== 0) return providerCompare;
      return byName(a, b);
    });
  } else if (sortMode === 'az') {
    copy.sort(byName);
  } else if (sortMode === 'fill-order') {
    copy.sort((a, b) => {
      const priority = byPriority(a, b);
      if (priority) return priority;
      const left = position(a),
        right = position(b);
      if (left === right) return byName(a, b);
      if (!left) return 1;
      if (!right) return -1;
      return left.length - right.length || (left < right ? -1 : 1);
    });
  } else if (sortMode === 'priority') {
    copy.sort((a, b) => byPriority(a, b) || byName(a, b));
  }
  return copy;
}
