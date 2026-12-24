import type {
  ChatGptWebSentinelConfig,
  ChatGptWebSentinelConfigPatch,
  ChatGptWebSentinelSnapshot,
} from '@/types';
import { normalizeSentinelRemote, validSentinelRemote } from '../sentinelRemote';
import type { SentinelRemote } from '@/types/sentinelCompute';
import {
  toCompatibilityDraft,
  readCompatibilityDraft,
  type SentinelCompatibilityDraft,
} from '../sentinelCompatibility';

export type SentinelDraft = {
  mode: 'local' | 'remote';
  remote: SentinelRemote;
  compatibility: SentinelCompatibilityDraft;
  runtimeEnabled: boolean;
  workers: string;
  queueSize: string;
  cacheVersions: string;
};

export const DEFAULT_DRAFT: SentinelDraft = {
  mode: 'local',
  remote: normalizeSentinelRemote(),
  compatibility: toCompatibilityDraft(),
  runtimeEnabled: true,
  workers: '0',
  queueSize: '32',
  cacheVersions: '3',
};

export const toDraft = (snapshot: ChatGptWebSentinelSnapshot): SentinelDraft => ({
  mode: snapshot.mode ?? 'local',
  remote: normalizeSentinelRemote(snapshot.remote),
  compatibility: toCompatibilityDraft(snapshot['go-vm-compatibility']),
  runtimeEnabled: snapshot['sdk-runtime-enabled'],
  workers: String(snapshot['sdk-workers']),
  queueSize: String(snapshot['sdk-queue-size']),
  cacheVersions: String(snapshot['sdk-cache-versions']),
});

const parseInteger = (value: string, min: number, max?: number): number | null => {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= min && (max === undefined || parsed <= max)
    ? parsed
    : null;
};

export const readConfig = (
  draft: SentinelDraft
): { config: ChatGptWebSentinelConfig | null; errorKey: string | null } => {
  if (!validSentinelRemote(draft.mode, draft.remote))
    return { config: null, errorKey: 'sentinel_compute.invalid' };
  const compatibility = readCompatibilityDraft(draft.compatibility);
  if (!compatibility)
    return { config: null, errorKey: 'chatgpt_web.sentinel.compatibility.invalid' };
  const workers = parseInteger(draft.workers, 0);
  if (workers === null) {
    return { config: null, errorKey: 'chatgpt_web.sentinel.validation_workers' };
  }
  const queueSize = parseInteger(draft.queueSize, 0, 1024);
  if (queueSize === null) {
    return { config: null, errorKey: 'chatgpt_web.sentinel.validation_queue_size' };
  }
  const cacheVersions = parseInteger(draft.cacheVersions, 1, 5);
  if (cacheVersions === null) {
    return { config: null, errorKey: 'chatgpt_web.sentinel.validation_cache_versions' };
  }
  return {
    config: {
      mode: draft.mode,
      remote: draft.remote,
      'go-vm-compatibility': compatibility,
      'sdk-runtime-enabled': draft.runtimeEnabled,
      'sdk-workers': workers,
      'sdk-queue-size': queueSize,
      'sdk-cache-versions': cacheVersions,
    },
    errorKey: null,
  };
};

export const buildPatch = (
  current: ChatGptWebSentinelSnapshot,
  next: ChatGptWebSentinelConfig
): ChatGptWebSentinelConfigPatch => ({
  ...((current.mode ?? 'local') !== next.mode ? { mode: next.mode } : {}),
  ...(JSON.stringify(normalizeSentinelRemote(current.remote)) !== JSON.stringify(next.remote)
    ? { remote: next.remote }
    : {}),
  ...(JSON.stringify(
    readCompatibilityDraft(toCompatibilityDraft(current['go-vm-compatibility']))
  ) !== JSON.stringify(next['go-vm-compatibility'])
    ? { 'go-vm-compatibility': next['go-vm-compatibility'] }
    : {}),
  ...(current['sdk-runtime-enabled'] !== next['sdk-runtime-enabled']
    ? { 'sdk-runtime-enabled': next['sdk-runtime-enabled'] }
    : {}),
  ...(current['sdk-workers'] !== next['sdk-workers'] ? { 'sdk-workers': next['sdk-workers'] } : {}),
  ...(current['sdk-queue-size'] !== next['sdk-queue-size']
    ? { 'sdk-queue-size': next['sdk-queue-size'] }
    : {}),
  ...(current['sdk-cache-versions'] !== next['sdk-cache-versions']
    ? { 'sdk-cache-versions': next['sdk-cache-versions'] }
    : {}),
});
