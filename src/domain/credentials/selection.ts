import type { AuthFileItem } from '@/types/authFile';

export class CredentialSelectionChanged extends Error {}

// A selection is either entirely legacy or conditional on every row.
// Keep the listed revisions even when the table changes between batches.
export function selectedRevisions(
  names: readonly string[],
  byName: ReadonlyMap<string, Pick<AuthFileItem, 'credential_revision'>>,
  changedMessage?: string
): Record<string, string> | undefined {
  let revisions: Record<string, string> | undefined;
  let legacy = false;
  for (const name of names) {
    const revision = byName.get(name)?.credential_revision;
    if (revision === undefined && !revisions) {
      legacy = true;
      continue;
    }
    if (legacy || typeof revision !== 'string' || !revision.trim()) {
      throw new CredentialSelectionChanged(changedMessage);
    }
    revisions ??= Object.create(null) as Record<string, string>;
    revisions[name] = revision;
  }
  return revisions;
}
