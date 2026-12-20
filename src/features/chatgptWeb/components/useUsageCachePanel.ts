import { useMemo } from 'react';
import { chatGptWebApi } from '@/services/api';
import type { ConfigWriteVersion } from '@/services/api/configVersion';
import type { ChatGptWebUsageConfig, ChatGptWebUsageSnapshot } from '@/types';
import { usePanelDraft, type PanelAdapter } from './usePanelDraft';
import type { ImageUsageProfilesDraft } from './ChatGptWebImageUsageProfiles';
import {
  DEFAULT_DRAFT,
  UNKNOWN_SUPPORT,
  detectSupport,
  readConfig,
  toDraft,
  type UsageDraft,
} from './usageCacheDraft';

const POLL_INTERVAL_MS = 5000;

const usagePanel: PanelAdapter<ChatGptWebUsageSnapshot, UsageDraft, ChatGptWebUsageConfig> = {
  section: 'usage_cache',
  initial: DEFAULT_DRAFT,
  project: toDraft,
  read: (connection, signal) => chatGptWebApi.getUsageCache(connection, signal),
  write: (_, config, ...version) => chatGptWebApi.patchUsageCache(config, ...version),
  afterWrite: (snapshot, config) => ({
    ...config,
    'image-output-estimator': snapshot['image-output-estimator'],
    'image-usage': { ...snapshot['image-usage'], ...config['image-usage'] },
    stats: snapshot.stats,
    filesystem: snapshot.filesystem,
  }),
};
type UsageCachePanelOptions = {
  active: boolean;
  disabled: boolean;
  connectionGenerationKey: string;
  expanded: boolean;
  imageProfiles?: ImageUsageProfilesDraft;
};

export function useUsageCachePanel({
  active,
  disabled,
  connectionGenerationKey,
  expanded,
  imageProfiles,
}: UsageCachePanelOptions) {
  const {
    snapshot,
    draft,
    setDraft,
    loading,
    saving,
    loadError,
    connectionConflict,
    serverConfigConflict,
    dirty,
    reload,
    save,
    reset,
    refresh,
  } = usePanelDraft(usagePanel, {
    active,
    disabled,
    connectionGenerationKey,
    pollMs: expanded ? POLL_INTERVAL_MS : undefined,
  });
  const support = useMemo(() => (snapshot ? detectSupport(snapshot) : UNKNOWN_SUPPORT), [snapshot]);
  const parsedDraft = useMemo(() => readConfig(draft, support), [draft, support]);
  const handleReset = () => {
    if (!snapshot) return;
    reset();
    if (imageProfiles && snapshot['image-usage']['estimation-profile'])
      imageProfiles.onChange({
        chatgptWebImageUsageProfile: snapshot['image-usage']['estimation-profile'],
        chatgptWebImageUsageModelProfiles: snapshot['image-usage']['model-profiles'] ?? {},
      });
  };
  const errorCount =
    (parsedDraft.errorKey ? 1 : 0) +
    (loadError ? 1 : 0) +
    (connectionConflict ? 1 : 0) +
    (serverConfigConflict ? 1 : 0);

  return {
    snapshot,
    draft,
    setDraft,
    support,
    loading,
    saving,
    loadError,
    errorKey: parsedDraft.errorKey,
    errorCount,
    dirty,
    connectionConflict,
    serverConfigConflict,
    currentSnapshot: snapshot,
    valid: parsedDraft.config !== null && !connectionConflict && !serverConfigConflict,
    reload,
    save: (...version: [ConfigWriteVersion?]) => save(parsedDraft.config, ...version),
    reset: handleReset,
    refresh,
  };
}
