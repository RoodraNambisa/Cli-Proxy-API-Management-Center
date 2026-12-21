import type { AuthFileItem } from '@/types';
import { normalizeBatchDeleteResponse } from '@/services/api/authFiles/batch';
import type { AuthFileBatchDeleteResponse } from '@/services/api/authFiles/types';
import { credentialIdentity } from '@/utils/credentialIdentity';
import { isRuntimeOnlyAuthFile } from '../constants';

export type DeletedBatch = {
  names: string[];
  targets: readonly AuthFileItem[];
};

// Older servers returned only a success flag. Newer ones enumerate actual
// removals, including off-page files and automatically removed dependencies.
export function deleteAllResult(payload: unknown) {
  if (!payload || typeof payload !== 'object') return;
  const body = payload as AuthFileBatchDeleteResponse;
  const result = normalizeBatchDeleteResponse(body, [], 200);
  if (
    Array.isArray(body.files) ||
    body.deleted === 0 ||
    result.retained ||
    result.failed.length ||
    result.status === 'partial'
  )
    return result;
}

// The selection endpoint projects file rows to names and providers. Prefer
// the richer original descriptor for the same file when one is available.
function fileHasIdentity(file: AuthFileItem) {
  return Boolean(
    file.credential_uid ||
    file.credential_id ||
    file.auth_index ||
    file.authIndex ||
    file.email ||
    file.id ||
    file.fill_order?.record_id ||
    file.chatgpt_account_id ||
    file.account_id ||
    file.account ||
    file.modtime ||
    file.modified ||
    file.updated_at
  );
}

function sameTarget(row: AuthFileItem, target: AuthFileItem, original?: AuthFileItem) {
  if (row.config_ref || target.config_ref) {
    // Paginated rows have extra IDs not included in selection results.
    const a = row.config_ref;
    const b = target.config_ref;
    return !!a && !!b && a.id === b.id && a.revision === b.revision && a.kind === b.kind;
  }
  const provider = row.provider ?? row.type;
  const expected = target.provider ?? target.type;
  if (provider && expected && provider !== expected) return false;
  if (isRuntimeOnlyAuthFile(row)) return false;
  if (row === target) return true;
  if (target.credential_revision !== undefined)
    return row.credential_revision === target.credential_revision;
  const reference = fileHasIdentity(target) ? target : (original ?? target);
  if (reference.config_ref) return false;
  // With a name-only descriptor, match only the pre-write list. A fresh
  // response always takes precedence over this local fallback.
  if (!fileHasIdentity(reference)) return true;
  return credentialIdentity(row) === credentialIdentity(reference);
}

// Resolve against the submitted batch, which may contain more than one
// page, including rows which have never appeared in the local selection.
export function confirmedDeletion(
  batch: DeletedBatch | undefined,
  original: ReadonlyMap<string, AuthFileItem>
) {
  const confirmed = batch && new Set(batch.names);
  const targets = new Map<string, AuthFileItem>();
  if (batch && confirmed) {
    for (const file of batch.targets) {
      if (confirmed.has(file.name)) targets.set(file.name, file);
    }
  }
  return (row: AuthFileItem) => {
    if (confirmed && !confirmed.has(row.name)) return false;
    if (isRuntimeOnlyAuthFile(row)) return false;
    // Only an explicit channel target can remove a configuration entry.
    if ((row.config_ref || row.entry_kind === 'api') && !targets.get(row.name)?.config_ref)
      return false;
    const previous = original.get(row.name);
    const target = targets.get(row.name) ?? previous;
    // For server-side cascades the confirmed name can be the only evidence.
    // This predicate is applied to stale snapshots, never to a new list.
    return !target || sameTarget(row, target, previous);
  };
}
