import type { AuthFileItem } from '@/types';
import { credentialIdentity } from '@/utils/credentialIdentity';

// Selection rows contain fewer fields than full pages. An opaque server
// revision takes precedence over the local fallback used with older servers.
export function selectionIdentity(file: AuthFileItem) {
  if (file.config_ref) {
    const { id, kind, revision } = file.config_ref;
    return JSON.stringify([kind, id, revision]);
  }
  if (file.credential_revision !== undefined) return 'file:' + file.credential_revision;
  return credentialIdentity(file);
}

export function captureTargets(files: AuthFileItem[]) {
  return new Map(files.map((file) => [file.name, selectionIdentity(file)]));
}

export function targetsMatch(
  expected: ReadonlyMap<string, string>,
  current: AuthFileItem[],
  names: string[]
) {
  if (current.length !== names.length) return false;
  return current.every((file) => expected.get(file.name) === selectionIdentity(file));
}

export function selectedTargets(names: string[], files: AuthFileItem[]) {
  const byName = new Map(files.map((file) => [file.name, file]));
  return names.flatMap((name) => byName.get(name) ?? []);
}

export function retryableSource(result: { status: string; error_category?: string }) {
  return (
    (result.status === 'failed' || result.status === 'canceled') &&
    !['source_changed', 'credential_changed', 'source_not_found'].includes(
      result.error_category ?? ''
    )
  );
}

export function unchangedNames(
  names: string[],
  approved?: ReadonlyMap<string, string>,
  files?: AuthFileItem[]
) {
  if (!approved || !files || !names.length) return names;
  return selectedTargets(names, files)
    .filter((file) => approved.get(file.name) === selectionIdentity(file))
    .map((file) => file.name);
}
