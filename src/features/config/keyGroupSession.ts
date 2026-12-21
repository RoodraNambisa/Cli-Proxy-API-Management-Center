import { assertNotAborted } from '@/services/api/requestSignal';
import type { StorageDefaults } from '@/domain/config/observabilityDefaults';
import type { RunKeyGroupUpdate } from '@/services/api/apiKeys';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import { assertCurrentManagementConnection } from '@/services/api/connection';
import { readConfigDocument, overlapsVisualEdits } from './document/snapshot';
import type { VisualConfigValues } from '@/types/visualConfig';
import { ConfigWriteVersion } from '@/services/api/configVersion';

type Document = Awaited<ReturnType<typeof readConfigDocument>>;

// The key endpoint persists the same document as the global editor. Advance
// its baseline only to the exact revision returned by this particular PATCH.
export async function updateKeyGroup(
  patch: Parameters<RunKeyGroupUpdate>[0],
  connection: ApiClientConnectionSnapshot,
  current: Document,
  signal: AbortSignal,
  form: { baseline: VisualConfigValues; edited: string[]; storageDefaults?: StorageDefaults }
) {
  assertNotAborted(signal);
  assertCurrentManagementConnection(connection);
  const version = current.tag ? new ConfigWriteVersion(connection, current.tag, signal) : undefined;
  if (!version) {
    const before = await readConfigDocument(connection, signal);
    if (before.tag || before.yaml !== current.yaml) {
      throw Object.assign(new Error('Configuration changed'), { status: 412 });
    }
  }
  assertNotAborted(signal);
  assertCurrentManagementConnection(connection);
  await patch({ connection, signal, version });
  assertNotAborted(signal);
  // A missing/mismatched validator or a failed read after the write is not
  // a failed PATCH. Never invite an automatic replay of a completed change.
  try {
    const next = await readConfigDocument(connection, signal);
    if (version ? !version.matchesSnapshot(next.tag) : next.tag !== undefined) return;
    if (
      !version &&
      overlapsVisualEdits(next.yaml, form.baseline, form.edited, form.storageDefaults)
    )
      return;
    return next;
  } catch {
    assertNotAborted(signal);
    return;
  }
}
