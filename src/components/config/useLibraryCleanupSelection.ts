import { useCallback, useEffect, useState } from 'react';
import { CredentialSelectionChanged, selectedRevisions } from '@/domain/credentials/selection';
import { authFilesApi } from '@/services/api/authFiles';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import {
  LIBRARY_PAGE_SIZE as PAGE_SIZE,
  type LibraryCleanupSelection,
} from '@/services/api/chatgptWebLibrary';
import type { AuthFileItem, AuthFilesResponse } from '@/types/authFile';

type Target = Pick<AuthFileItem, 'name' | 'credential_revision'>;
type Scope = 'selected' | 'all';
type Choice = {
  scope: Scope;
  picked: ReadonlyMap<string, Target>;
  revision?: string;
  confirmed: LibraryCleanupSelection | null;
  changed: boolean;
};

function emptyChoice(revision?: string): Choice {
  return { scope: 'selected', picked: new Map(), confirmed: null, changed: false, revision };
}

function pageTargets(response: AuthFilesResponse, page: number) {
  const entries = new Map<string, Target>();
  for (const file of response.files) {
    if (
      String(file.provider ?? file.type ?? '')
        .trim()
        .toLowerCase() !== 'chatgpt-web'
    )
      continue;
    const { name, credential_revision } = file;
    if (entries.has(name) && entries.get(name)?.credential_revision !== credential_revision) {
      throw new CredentialSelectionChanged();
    }
    entries.set(name, { name, credential_revision });
  }
  // Older servers can ignore both the provider filter and pagination.
  const rows = Array.from(entries.values());
  const paged = response.pagination?.enabled === true;
  const total = paged ? (response.total ?? rows.length) : rows.length;
  return {
    targets: paged ? rows : rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

// Freeze the actual request when the user confirms. A later poll cannot
// expand "all" or replace a credential selected on another page.
function confirm(choice: Choice): Choice {
  const { scope, picked, revision } = choice;
  if (scope === 'all') {
    return {
      ...choice,
      changed: false,
      confirmed: revision ? { all: true, selection_revision: revision } : { all: true },
    };
  }
  if (!picked.size) return choice;
  const names = Array.from(picked.keys());
  if (!revision) return { ...choice, changed: false, confirmed: { names } };
  try {
    const versions = selectedRevisions(names, picked);
    if (versions)
      return { ...choice, changed: false, confirmed: { names, credential_revisions: versions } };
  } catch (error) {
    if (!(error instanceof CredentialSelectionChanged)) throw error;
  }
  return { ...emptyChoice(revision), changed: true };
}

export function useLibraryCleanupSelection(
  connection: ApiClientConnectionSnapshot,
  enabled: boolean
) {
  const [choice, setChoice] = useState<Choice>(() => emptyChoice());
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [list, setList] = useState<ReturnType<typeof pageTargets> | null>(null);
  const [error, setError] = useState(false);

  const clear = useCallback((changed = false) => {
    setChoice((prev) => ({ ...emptyChoice(prev.revision), changed }));
    setPage(1);
    setError(false);
    setList(null);
    setRefresh((n) => n + 1);
  }, []);

  const observe = useCallback((revision: string | undefined, active: boolean) => {
    setChoice((prev) => {
      const invalidated =
        prev.confirmed !== null &&
        prev.revision !== revision &&
        ('all' in prev.confirmed || !prev.revision);
      if (!invalidated && prev.revision === revision && (!active || !prev.confirmed)) return prev;
      return {
        ...prev,
        revision,
        confirmed: invalidated || active ? null : prev.confirmed,
        changed: invalidated || prev.changed,
      };
    });
  }, []);

  useEffect(() => {
    if (!enabled || choice.scope !== 'selected') return;
    const abort = new AbortController();
    authFilesApi
      .listPaged({ provider: 'chatgpt-web', page, pageSize: PAGE_SIZE }, connection, abort.signal)
      .then((response) => {
        if (abort.signal.aborted) return;
        const next = pageTargets(response, page);
        if (page > next.pages) {
          setPage(next.pages);
          return;
        }
        setList(next);
        setChoice((prev) => {
          const changed = next.targets.some(
            (row) =>
              prev.picked.has(row.name) &&
              prev.picked.get(row.name)?.credential_revision !== row.credential_revision
          );
          return changed ? { ...emptyChoice(prev.revision), changed: true } : prev;
        });
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      });
    return () => abort.abort();
  }, [connection, enabled, page, refresh, choice.scope]);

  const toggle = (target: Target, checked: boolean) => {
    setChoice((prev) => {
      const picked = new Map(prev.picked);
      if (checked) picked.set(target.name, target);
      else picked.delete(target.name);
      return { ...prev, picked, confirmed: null, changed: false };
    });
  };

  const setTargetPage = (index: number) => {
    setList(null);
    setError(false);
    setPage(index);
  };

  const changeScope = (scope: Scope) => {
    setError(false);
    setList(null);
    setChoice((prev) => ({ ...prev, scope, confirmed: null, changed: false }));
  };

  const setConfirmed = (checked: boolean) =>
    setChoice((prev) => (checked ? confirm(prev) : { ...prev, confirmed: null }));

  return {
    ...choice,
    clear,
    observe,
    toggle,
    changeScope,
    setConfirmed,
    targets: list?.targets ?? [],
    targetPage: page,
    targetPages: list?.pages ?? 1,
    setTargetPage,
    targetsLoaded: list !== null,
    targetsError: error,
  };
}
