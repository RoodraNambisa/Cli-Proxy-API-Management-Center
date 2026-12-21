import type { StorageDefaults } from '@/domain/config/observabilityDefaults';
import { createContext } from 'react';
import {
  apiKeysApi,
  type createGroupUpdates,
  type RunKeyGroupUpdate,
} from '@/services/api/apiKeys';
import { apiClient } from '@/services/api/client';
import { readConfigDocument, overlapsVisualEdits } from './document/snapshot';
import type { VisualConfigValues } from '@/types/visualConfig';
import { ConfigWriteVersion } from '@/services/api/configVersion';

// These failures have already been handled by the parent (one sticky
// conflict notice, or a connection change). Child rows skip a second alert.
export class KeyUpdateInterrupted extends Error {}

export const KeyGroupSession = createContext<{
  pending: number;
  setPending?: (count: number) => void;
  revision: number;
  conflict?: boolean;
  updates: ReturnType<typeof createGroupUpdates>;
}>({ pending: 0, revision: 0, updates: apiKeysApi });

type Document = Awaited<ReturnType<typeof readConfigDocument>>;

// The key endpoint persists the same document as the global editor. Advance
// its baseline only to the exact revision returned by this particular PATCH.
export async function updateKeyGroup(
  patch: Parameters<RunKeyGroupUpdate>[0],
  current: Document,
  signal: AbortSignal,
  form: { baseline: VisualConfigValues; edited: string[]; storageDefaults?: StorageDefaults }
) {
  const connection = apiClient.captureConnection();
  const version = current.tag ? new ConfigWriteVersion(connection, current.tag, signal) : undefined;
  if (!version) {
    const before = await readConfigDocument(connection, signal);
    if (before.tag || before.yaml !== current.yaml) {
      throw Object.assign(new Error('Configuration changed'), { status: 412 });
    }
  }
  signal.throwIfAborted();
  await patch({ connection, signal, version });
  signal.throwIfAborted();
  // A missing/mismatched validator or a failed read after the write is not
  // a failed PATCH. Never invite an automatic replay of a completed change.
  try {
    const next = await readConfigDocument(connection, signal);
    if (version ? !version.matchesSnapshot(next.tag) : next.tag !== undefined) return;
    if (!version && overlapsVisualEdits(next.yaml, form.baseline, form.edited, form.storageDefaults)) return;
    return next;
  } catch {
    signal.throwIfAborted();
    return;
  }
}
