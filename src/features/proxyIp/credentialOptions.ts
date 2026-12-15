import {
  credentialHints,
  readableName,
  shortCredentialId,
} from '@/features/authFiles/components/credentialLabels';
import type { ProxyBindingStatus } from '@/types';

type Credential = Pick<
  ProxyBindingStatus,
  'name' | 'auth_id' | 'auth_index' | 'provider' | 'pool' | 'entry'
>;

export function proxyCredentialLabels(items: Credential[], fallback: string, withPool = false) {
  const entries = items.map((item) => {
    const id = item.auth_index || item.auth_id;
    const name =
      readableName(item.name, item.auth_index) ||
      (/\.json$/i.test(item.auth_id) ? item.auth_id : '');
    const pool = withPool && item.pool ? [item.pool, item.entry].filter(Boolean).join(' / ') : '';
    const label =
      name || [item.provider || fallback, shortCredentialId(id)].filter(Boolean).join(' · ');
    return {
      label: [label, pool].filter(Boolean).join(' · '),
      description: item.provider,
      id,
    };
  });
  const hints = credentialHints(entries);
  return entries.map(({ label }, i) => [label, hints[i]].filter(Boolean).join(' · '));
}
