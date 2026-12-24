import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { credentialText, useCredentialNames } from '@/features/credentialNames/names';
import { validCredential } from '@/domain/requestCapture/settings';
import { useAuthStore } from '@/stores/useAuthStore';
import { normalizeAuthIndex } from '@/utils/usage';

const privateReference =
  /(?:^|:)(?:[srp]k[-_]|AIza|hf_|gh[pousr]_|bearer[._-]|eyJ[^.]*\.|(?:api[-_]?key|token|sha256):)|\.json$/i;

// A parsed field from an older file or usage record may contain a private value.
export function logCredentialIndex(value: unknown) {
  const id = normalizeAuthIndex(value);
  if (!id || !validCredential(id) || privateReference.test(id)) return;
  return id;
}

// LogsPage already binds deep links to a connection. Never apply a capture
// target to another tab or interpret a list as a single credential.
export function useLogCredentialLink(tab: 'files' | 'run') {
  const [params] = useSearchParams();
  const target = params.get('tab') || (params.get('request_id') ? 'files' : 'run');
  if (target !== tab && !(tab === 'files' && target === 'errors')) return '';
  const values = params.getAll('auth_index');
  const id = values.length === 1 ? logCredentialIndex(values[0]) : undefined;
  if (!id || /^[a-f0-9]{64}$/i.test(id) || id === useAuthStore.getState().managementKey) return '';
  return id;
}

// Keep the original IDs as keys. Display names and short suffixes never enter a query.
export function useLogCredentials(
  indexes: readonly (string | undefined | null)[],
  recordedIndex?: string,
  recordedName?: string
): ReadonlyMap<string, string> {
  const ids = useMemo(
    () => [...new Set(indexes.filter((index): index is string => !!index))],
    [indexes]
  );
  const missing = useMemo(
    () => (recordedName ? ids.filter((id) => id !== recordedIndex) : ids),
    [ids, recordedIndex, recordedName]
  );
  const names = useCredentialNames(missing);
  return useMemo(() => {
    const labels = new Map<string, string>();
    for (const id of ids) {
      const label = (id === recordedIndex && recordedName) || credentialText(id, names);
      labels.set(id, label);
    }
    // The directory disambiguates its own results. A recorded name may still
    // coincide with an entry that was looked up separately.
    if (recordedName && recordedIndex && [...names.values()].includes(recordedName)) {
      for (const [id, name] of labels) {
        if (name === recordedName) {
          labels.set(id, name + ' · ' + (id.length > 6 ? '…' + id.slice(-6) : id));
        }
      }
    }
    return labels;
  }, [ids, names, recordedIndex, recordedName]);
}
