import type { ConfigYamlEncoding } from '@/services/api/configFile';
import type { ConfigWriteVersion } from '@/services/api/configVersion';
import type { readConfigDocument } from '../document/snapshot';
import { parseConfigHead, parseConfigStream, requirePersistedConfig } from '@/configuration/yaml/stream';

export type DocumentSnapshot = Awaited<ReturnType<typeof readConfigDocument>>;
export type LoadedRevision = { key: string; tag?: string; encoding: ConfigYamlEncoding };
export type PendingReadback = {
  expected: string;
  previous?: string;
  version?: ConfigWriteVersion;
  restartFields?: string[];
  commercialModeChanged?: boolean;
};

export class ConfigChanged extends Error {
  readonly status = 412;
  constructor() {
    super('config_changed');
  }
}

type VerifyTail = (expected: string, latest: string) => void;

export function verifySavedDocument(
  { version, expected, previous }: PendingReadback,
  latest: DocumentSnapshot,
  verifyTail: VerifyTail
) {
  if (latest.yaml !== expected) {
    // A proxy may serve a sign-in page with HTTP 200. Check the document
    // before accepting even a response with the expected version.
    requirePersistedConfig(parseConfigHead(latest.yaml).doc);
    verifyTail(expected, latest.yaml);
  }
  // The server can normalize the head. Returning the exact old content
  // cannot confirm a changed draft.
  if (
    (version && !version.matchesSnapshot(latest.tag)) ||
    (previous !== undefined && previous !== expected && latest.yaml === previous)
  ) {
    throw new ConfigChanged();
  }
}

export function verifyLegacyPanelBase(
  current: DocumentSnapshot,
  expected: string,
  encoding: ConfigYamlEncoding,
  previousWrite: boolean,
  verifyTail: VerifyTail
) {
  if (
    current.tag ||
    (current.encoding ?? 'utf-8') !== encoding ||
    (!previousWrite && current.yaml !== expected)
  ) {
    throw new ConfigChanged();
  }
  if (previousWrite && current.yaml !== expected) {
    verifyTail(expected, current.yaml);
    parseConfigStream(current.yaml);
  }
}
