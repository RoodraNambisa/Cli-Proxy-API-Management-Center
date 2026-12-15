import type { TFunction } from 'i18next';
import {
  credentialHints,
  shortCredentialId,
} from '@/features/authFiles/components/credentialLabels';
import { credentialText, displayNames, type Displays } from '@/features/credentialNames/names';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import type { Binding } from './types';

export const bindingsEndpoint = '/routing/session-bindings';

export type BindingPage = {
  enabled?: boolean;
  items: Binding[];
  names?: Displays;
  total: number;
  page?: number;
};

export type BindingQuery = {
  scope: string;
  search: string;
  page: number;
  legacy: boolean;
};

export async function fetchBindings(
  connection: ApiClientConnectionSnapshot,
  { scope, search, page, legacy }: BindingQuery,
  size: number,
  signal: AbortSignal
): Promise<BindingPage> {
  // An index-only server cannot intersect two different exact indexes.
  if (legacy && scope && search && search !== scope) return { items: [], total: 0 };
  const auth_index = scope || (legacy && search) || undefined;
  const result = await apiClient.getAtConnection<BindingPage>(connection, bindingsEndpoint, {
    params: { page, page_size: size, auth_index, ...(!legacy && search ? { search } : {}) },
    signal,
  });
  if (
    (result.page !== undefined && result.page !== page && page <= Math.ceil(result.total / size)) ||
    !Array.isArray(result.items) ||
    result.items.some((item) => auth_index && item.auth_index !== auth_index)
  ) {
    throw new Error('Invalid session binding page');
  }
  return result;
}

// Only the revision is public. Never use a label to recover the action target.
export function bindingNumber(t: TFunction, handle: string, kind: Binding['kind'] = 'session') {
  const match = /^.+\.(session|history)\.([a-f\d]+)$/i.exec(handle);
  const history = match ? match[1].toLowerCase() === 'history' : kind === 'history';
  if (match) {
    const id = BigInt('0x' + match[2]).toString(10);
    return t(history ? 'route_board.history_number' : 'route_board.binding', { id });
  }
  return t(history ? 'route_board.history' : 'route_policy.session');
}

export function bindingNames(data: BindingPage) {
  const names = displayNames(data.names);
  // Repeated sessions on the same account share a hint, even without a directory.
  const unknown = [...new Set(data.items.map((item) => item.auth_index))]
    .filter((id) => !names.has(id))
    .map((id) => ({ id, label: shortCredentialId(id) }));
  const hints = credentialHints(unknown);
  unknown.forEach(({ id, label }, i) => names.set(id, hints[i] || label));
  return (index: string) => credentialText(index, names);
}
