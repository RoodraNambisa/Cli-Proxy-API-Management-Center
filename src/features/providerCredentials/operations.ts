import { assertCurrentManagementConnection } from '@/services/api/connection';
import type { AuthFileItem } from '@/types/authFile';
import { authFilesApi, type AuthFileDependencyAction } from '@/services/api/authFiles';
import type { AuthFileFieldsPatch } from '@/services/api/authFiles';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { apiClient } from '@/services/api/client';
import i18n from '@/i18n';
import { providerWriteNotice } from './submission';

function operationError(error: unknown) {
  const notice = providerWriteNotice(error);
  if (notice) return i18n.t(notice);
  return error instanceof Error ? error.message : String(error);
}

export async function setCredentialStatus(
  file: AuthFileItem | undefined,
  name: string,
  disabled: boolean
) {
  if (!file?.config_ref) {
    if (file?.credential_revision === undefined) return authFilesApi.setStatus(name, disabled);
    if (file.name !== name) throw new Error(i18n.t('codex_renewal.changed'));
    return authFilesApi.setStatus(name, disabled, file.credential_revision);
  }
  const { id, revision, kind, parent_id, parent_disabled } = file.config_ref;
  const ref = { id, revision, kind, values: {} };
  if (kind === 'openai' && parent_id && !disabled && parent_disabled === undefined) {
    // Older list responses only carry effective state. Check on demand and
    // keep the eventual write on the same connection and configuration revision.
    const connection = apiClient.captureConnection();
    const detail = await providerCredentialsApi.get(id, connection);
    if (!detail.parent || detail.parent_id !== parent_id || detail.revision !== revision)
      throw new Error(i18n.t('credential_desk.check_parent'));
    if (detail.parent.disabled === true) throw new Error(i18n.t('credential_desk.parent_disabled'));
    await providerCredentialsApi.save(ref, { disabled }, connection);
  } else {
    await providerCredentialsApi.save(ref, { disabled });
  }
  return { status: 'ok', disabled };
}

// Keep the original selection, including off-page rows. A partial set of
// revisions cannot safely be converted to an unconditional legacy request.
export function selectedRevisions(names: string[], byName: ReadonlyMap<string, AuthFileItem>) {
  const entries = names.map((name) => [name, byName.get(name)?.credential_revision] as const);
  if (entries.every(([, revision]) => revision === undefined)) return;
  const revisions = entries.flatMap(([name, revision]) =>
    typeof revision === 'string' && revision.trim() ? [[name, revision] as const] : []
  );
  if (revisions.length !== entries.length) throw new Error(i18n.t('codex_renewal.changed'));
  return Object.fromEntries(revisions);
}

export async function deleteCredentialEntries(
  names: string[],
  files: AuthFileItem[],
  action?: AuthFileDependencyAction
) {
  const connection = apiClient.captureConnection();
  const byName = new Map(files.map((file) => [file.name, file]));
  const apiNames = names.filter((name) => byName.get(name)?.config_ref);
  const fileNames = names.filter((name) => !byName.get(name)?.config_ref);
  const revisions = selectedRevisions(fileNames, byName);
  const result = revisions
    ? await authFilesApi.deleteFiles(fileNames, action, revisions)
    : action
      ? await authFilesApi.deleteFiles(fileNames, action)
      : await authFilesApi.deleteFiles(fileNames);
  for (const name of apiNames) {
    assertCurrentManagementConnection(connection);
    try {
      await providerCredentialsApi.remove(byName.get(name)!.config_ref!, connection);
      result.files.push(name);
      result.deleted++;
    } catch (error) {
      result.failed.push({ name, error: operationError(error) });
    }
  }
  assertCurrentManagementConnection(connection);
  return result;
}

export async function patchCredentialEntries(
  names: string[],
  files: AuthFileItem[],
  patch: AuthFileFieldsPatch
) {
  const connection = apiClient.captureConnection();
  const byName = new Map(files.map((file) => [file.name, file]));
  const fileNames = names.filter((name) => !byName.get(name)?.config_ref);
  const revisions = selectedRevisions(fileNames, byName);
  const result = revisions
    ? await authFilesApi.patchFieldsBatch(fileNames, patch, undefined, revisions)
    : fileNames.length
      ? await authFilesApi.patchFieldsBatch(fileNames, patch)
      : {
          status: 'ok',
          matched: 0,
          updated: 0,
          files: [] as string[],
          failed: [] as { name: string; error: string }[],
        };
  const mapping: Record<string, string> = {
    priority: 'priority',
    weight: 'weight',
    prefix: 'prefix',
    proxy_url: 'proxy-url',
    base_url: 'base-url',
    headers: 'headers',
    excluded_models: 'excluded-models',
    websockets: 'websockets',
    'disable-image-generation': 'disable-image-generation',
    request_scoped_errors: 'request-scoped-errors',
  };
  for (const name of names.filter((name) => byName.get(name)?.config_ref)) {
    assertCurrentManagementConnection(connection);
    const ref = byName.get(name)!.config_ref!;
    result.matched++;
    try {
      const unsupported = Object.keys(patch).filter((key) => !mapping[key]);
      if (unsupported.length)
        throw new Error(`Unsupported API credential fields: ${unsupported.join(', ')}`);
      const values = Object.fromEntries(
        Object.entries(patch).map(([key, value]) => [mapping[key], value])
      );
      await providerCredentialsApi.save(
        { id: ref.id, revision: ref.revision, kind: ref.kind, values: {} },
        values,
        connection
      );
      result.updated++;
      result.files.push(name);
    } catch (error) {
      result.failed.push({ name, error: operationError(error) });
    }
  }
  assertCurrentManagementConnection(connection);
  return result;
}
