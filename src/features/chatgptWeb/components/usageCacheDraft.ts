import type { ImageUsageMode, ImageUsageModelProfiles } from '@/domain/chatgptWeb/imageUsageProfiles';
import type {
  ChatGptWebImageUsageQuality,
  ChatGptWebUsageConfig,
  ChatGptWebUsageSnapshot,
} from '@/types';

export type ImageUsageProfilesDraft = {
  mode: ImageUsageMode;
  overrides: ImageUsageModelProfiles;
  models: string[];
  legacyModel: string;
  dirty: boolean;
  onChange: (patch: {
    chatgptWebImageUsageProfile?: ImageUsageMode;
    chatgptWebImageUsageModelProfiles?: ImageUsageModelProfiles;
  }) => void;
};

export type UsageDraft = {
  estimate: boolean;
  cacheEnabled: boolean;
  thresholdMB: string;
  maxDiskMB: string;
  resourceGuardEnabled: boolean;
  minAvailableDiskMB: string;
  maxFilesystemUsedPercent: string;
  orphanRetentionMinutes: string;
  path: string;
  autoQuality: ChatGptWebImageUsageQuality;
  fallbackEnabled: boolean;
  fallbackInputTextTokens: string;
  fallbackInputImageTokens: string;
  fallbackOutputTextTokens: string;
  fallbackOutputImageTokens: string;
};

type FeatureSupport = 'unknown' | 'supported' | 'unsupported';

export type UsageCacheSupport = {
  resourceGuard: FeatureSupport;
  orphanCleanup: FeatureSupport;
  fallbackUsage: FeatureSupport;
};

export const UNKNOWN_SUPPORT: UsageCacheSupport = {
  resourceGuard: 'unknown',
  orphanCleanup: 'unknown',
  fallbackUsage: 'unknown',
};

export const MAX_USAGE_CACHE_MEGABYTES = 8_796_093_022_207;
export const MAX_ORPHAN_RETENTION_MINUTES = 10_080;

export const DEFAULT_DRAFT: UsageDraft = {
  estimate: true,
  cacheEnabled: false,
  thresholdMB: '1',
  maxDiskMB: '1024',
  resourceGuardEnabled: true,
  minAvailableDiskMB: '1024',
  maxFilesystemUsedPercent: '95',
  orphanRetentionMinutes: '0',
  path: '',
  autoQuality: 'medium',
  fallbackEnabled: false,
  fallbackInputTextTokens: '0',
  fallbackInputImageTokens: '0',
  fallbackOutputTextTokens: '0',
  fallbackOutputImageTokens: '2000',
};

export const toDraft = (snapshot: ChatGptWebUsageSnapshot): UsageDraft => {
  const fallback = snapshot['image-usage']['fallback-usage'];
  return {
    estimate: snapshot['estimate-token-usage'],
    cacheEnabled: snapshot['usage-cache'].enabled,
    thresholdMB: String(snapshot['usage-cache']['disk-threshold-mb']),
    maxDiskMB: String(snapshot['usage-cache']['max-disk-size-mb']),
    resourceGuardEnabled: snapshot['usage-cache']['resource-guard-enabled'] ?? true,
    minAvailableDiskMB: String(snapshot['usage-cache']['min-available-disk-mb'] ?? 1024),
    maxFilesystemUsedPercent: String(snapshot['usage-cache']['max-filesystem-used-percent'] ?? 95),
    orphanRetentionMinutes: String(snapshot['usage-cache']['orphan-retention-minutes'] ?? 0),
    path: snapshot['usage-cache'].path,
    autoQuality: snapshot['image-usage']['auto-output-quality'],
    fallbackEnabled: fallback?.enabled ?? false,
    fallbackInputTextTokens: String(fallback?.['input-text-tokens'] ?? 0),
    fallbackInputImageTokens: String(fallback?.['input-image-tokens'] ?? 0),
    fallbackOutputTextTokens: String(fallback?.['output-text-tokens'] ?? 0),
    fallbackOutputImageTokens: String(fallback?.['output-image-tokens'] ?? 2000),
  };
};

const hasResourceGuardSupport = (snapshot: ChatGptWebUsageSnapshot): boolean =>
  snapshot['usage-cache']['resource-guard-enabled'] !== undefined &&
  snapshot['usage-cache']['min-available-disk-mb'] !== undefined &&
  snapshot['usage-cache']['max-filesystem-used-percent'] !== undefined;

const hasOrphanCleanupSupport = (snapshot: ChatGptWebUsageSnapshot): boolean =>
  snapshot['usage-cache']['orphan-retention-minutes'] !== undefined &&
  snapshot.stats.orphan_directory_count !== undefined;

const hasFallbackUsageSupport = (snapshot: ChatGptWebUsageSnapshot): boolean =>
  snapshot['image-usage']['fallback-usage'] !== undefined;

export const detectSupport = (snapshot: ChatGptWebUsageSnapshot): UsageCacheSupport => ({
  resourceGuard: hasResourceGuardSupport(snapshot) ? 'supported' : 'unsupported',
  orphanCleanup: hasOrphanCleanupSupport(snapshot) ? 'supported' : 'unsupported',
  fallbackUsage: hasFallbackUsageSupport(snapshot) ? 'supported' : 'unsupported',
});

export const parsePositiveInteger = (value: string): number | null => {
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
};

export const parseNonNegativeInteger = (value: string): number | null => {
  const normalized = value.trim();
  if (normalized === '') return null;
  const parsed = Number(normalized);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
};

export const readConfig = (
  draft: UsageDraft,
  support: UsageCacheSupport
): { config: ChatGptWebUsageConfig | null; errorKey: string | null } => {
  const resourceGuardSupported = support.resourceGuard === 'supported';
  const orphanCleanupSupported = support.orphanCleanup === 'supported';
  const fallbackUsageSupported = support.fallbackUsage === 'supported';
  const thresholdMB = parsePositiveInteger(draft.thresholdMB);
  if (thresholdMB === null || thresholdMB > MAX_USAGE_CACHE_MEGABYTES) {
    return { config: null, errorKey: 'chatgpt_web.usage_cache.validation_threshold' };
  }
  const maxDiskMB = parsePositiveInteger(draft.maxDiskMB);
  if (maxDiskMB === null || maxDiskMB > MAX_USAGE_CACHE_MEGABYTES) {
    return { config: null, errorKey: 'chatgpt_web.usage_cache.validation_max_disk' };
  }
  if (thresholdMB > maxDiskMB) {
    return { config: null, errorKey: 'chatgpt_web.usage_cache.validation_order' };
  }
  const minAvailableDiskMB = parseNonNegativeInteger(draft.minAvailableDiskMB);
  if (
    resourceGuardSupported &&
    (minAvailableDiskMB === null || minAvailableDiskMB > MAX_USAGE_CACHE_MEGABYTES)
  ) {
    return { config: null, errorKey: 'chatgpt_web.usage_cache.validation_min_available' };
  }
  const maxFilesystemUsedPercent = parsePositiveInteger(draft.maxFilesystemUsedPercent);
  if (
    resourceGuardSupported &&
    (maxFilesystemUsedPercent === null || maxFilesystemUsedPercent > 100)
  ) {
    return { config: null, errorKey: 'chatgpt_web.usage_cache.validation_max_used' };
  }
  const orphanRetentionMinutes = parseNonNegativeInteger(draft.orphanRetentionMinutes);
  if (
    orphanCleanupSupported &&
    (orphanRetentionMinutes === null || orphanRetentionMinutes > MAX_ORPHAN_RETENTION_MINUTES)
  ) {
    return { config: null, errorKey: 'chatgpt_web.usage_cache.validation_orphan_retention' };
  }
  const fallbackValues = [
    draft.fallbackInputTextTokens,
    draft.fallbackInputImageTokens,
    draft.fallbackOutputTextTokens,
    draft.fallbackOutputImageTokens,
  ].map(parseNonNegativeInteger);
  if (fallbackUsageSupported && fallbackValues.some((value) => value === null)) {
    return { config: null, errorKey: 'chatgpt_web.usage_cache.validation_fallback_tokens' };
  }
  const usageCache: ChatGptWebUsageConfig['usage-cache'] = {
    enabled: draft.cacheEnabled,
    'disk-threshold-mb': thresholdMB,
    'max-disk-size-mb': maxDiskMB,
    path: draft.path.trim(),
  };
  if (resourceGuardSupported) {
    usageCache['resource-guard-enabled'] = draft.resourceGuardEnabled;
    usageCache['min-available-disk-mb'] = minAvailableDiskMB ?? 0;
    usageCache['max-filesystem-used-percent'] = maxFilesystemUsedPercent ?? 95;
  }
  if (orphanCleanupSupported) {
    usageCache['orphan-retention-minutes'] = orphanRetentionMinutes ?? 0;
  }
  const imageUsage: ChatGptWebUsageConfig['image-usage'] = {
    'auto-output-quality': draft.autoQuality,
  };
  if (fallbackUsageSupported) {
    imageUsage['fallback-usage'] = {
      enabled: draft.fallbackEnabled,
      'input-text-tokens': fallbackValues[0] ?? 0,
      'input-image-tokens': fallbackValues[1] ?? 0,
      'output-text-tokens': fallbackValues[2] ?? 0,
      'output-image-tokens': fallbackValues[3] ?? 0,
    };
  }
  return {
    config: {
      'estimate-token-usage': draft.estimate,
      'usage-cache': usageCache,
      'image-usage': imageUsage,
    },
    errorKey: null,
  };
};
