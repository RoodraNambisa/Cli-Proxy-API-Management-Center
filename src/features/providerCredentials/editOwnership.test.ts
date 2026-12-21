import { afterEach, expect, it, vi } from 'vitest';
import '@/i18n';
import { apiClient } from '@/services/api/client';
import { authFilesApi } from '@/services/api/authFiles';
import { credentialIdentity } from '@/utils/credentialIdentity';
import { setCredentialStatus, patchCredentialEntries, deleteCredentialEntries } from './operations';

afterEach(() => vi.restoreAllMocks());
const listed = { name: 'same.json', email: 'label@example.invalid', credential_revision: 'first' };
it('distinguishes snapshots even if name, account and index are reused', () => {
  const replacement = { ...listed, credential_revision: 'second' };
  expect(credentialIdentity(listed)).not.toBe(credentialIdentity(replacement));
  expect(credentialIdentity(listed)).toBe(credentialIdentity({ ...listed, disabled: true }));
});

it('conditions direct and batch changes on the listed credential', async () => {
  const send = vi.spyOn(apiClient, 'patch').mockResolvedValue({ status: 'ok' });
  const batch = vi.spyOn(apiClient, 'requestRaw').mockResolvedValue({
    status: 200,
    data: { status: 'ok', files: [listed.name], deleted: 1, updated: 1, matched: 1 },
  } as Awaited<ReturnType<typeof apiClient.requestRaw>>);
  await setCredentialStatus(listed, listed.name, true);
  expect(send.mock.calls[0][1]).toMatchObject({ credential_revision: 'first', disabled: true });
  await patchCredentialEntries([listed.name], [listed], { priority: 3 });
  await deleteCredentialEntries([listed.name], [listed]);
  for (const [request] of batch.mock.calls)
    expect(request.data).toMatchObject({ credential_revisions: { [listed.name]: 'first' } });
  expect(batch).toHaveBeenCalledTimes(2);
});

it('never downgrades a versioned selection when one target lacks a revision', async () => {
  const names = [listed.name, 'other.json'];
  const files = [listed, { name: 'other.json' }];
  const remove = vi.spyOn(authFilesApi, 'deleteFiles').mockRejectedValue(null);
  const patch = vi.spyOn(authFilesApi, 'patchFieldsBatch').mockRejectedValue(null);
  await expect(deleteCredentialEntries(names, files)).rejects.toThrow();
  await expect(patchCredentialEntries(names, files, { priority: 3 })).rejects.toThrow();
  expect(remove).not.toHaveBeenCalled();
  expect(patch).not.toHaveBeenCalled();
});

it('keeps the legacy body for a server without revisions', async () => {
  const send = vi.spyOn(apiClient, 'patch').mockResolvedValue({ status: 'ok' });
  await setCredentialStatus({ name: 'old.json' }, 'old.json', true);
  expect(send.mock.calls[0][1]).toEqual({ name: 'old.json', disabled: true });
});
