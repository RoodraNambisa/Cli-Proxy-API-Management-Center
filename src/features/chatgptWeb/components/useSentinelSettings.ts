import { useCallback, useImperativeHandle, useMemo, type ForwardedRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { ConfigWriteVersion } from '@/services/api/configVersion';
import { chatGptWebApi } from '@/services/api';
import type { ChatGptWebSentinelConfigPatch, ChatGptWebSentinelSnapshot } from '@/types';
import { usePanelDraft, type PanelAdapter } from './usePanelDraft';
import { useChatGptWebPanelDisclosure, usePanelFeedback } from './useChatGptWebPanelDisclosure';
import {
  DEFAULT_DRAFT,
  buildPatch,
  readConfig,
  toDraft,
  type SentinelDraft,
} from './sentinelSettingsDraft';

export type ChatGptWebSentinelPanelHandle = {
  save: (version?: ConfigWriteVersion) => Promise<boolean>;
  reload: () => Promise<void>;
  reset: () => void;
  validate: () => boolean;
};

export type ChatGptWebSentinelPanelProps = {
  active?: boolean;
  connectionGenerationKey?: string;
  disabled?: boolean;
  embedded?: boolean;
  externalSaving?: boolean;
  focusTarget?: string;
  onDirtyChange?: (dirty: boolean) => void;
  onErrorCountChange?: (count: number) => void;
};

const settings: PanelAdapter<
  ChatGptWebSentinelSnapshot,
  SentinelDraft,
  ChatGptWebSentinelConfigPatch
> = {
  section: 'sentinel',
  initial: DEFAULT_DRAFT,
  project: toDraft,
  equal: (left, right) => left === right || JSON.stringify(left) === JSON.stringify(right),
  read: (connection, signal) => chatGptWebApi.getSentinel(connection, signal),
  write: (_, patch, ...version) => chatGptWebApi.patchSentinel(patch, ...version),
  afterWrite: (snapshot, patch) => ({ ...snapshot, ...patch }),
  // Remote endpoint settings belong only to the connection that supplied them.
  discardOnSwitch: true,
};
const standalone = { ...settings, notifySaved: true };

export function useSentinelSettings(
  {
    active = true,
    disabled = false,
    embedded = false,
    externalSaving = false,
    connectionGenerationKey,
    focusTarget,
    onDirtyChange,
    onErrorCountChange,
  }: ChatGptWebSentinelPanelProps,
  ref: ForwardedRef<ChatGptWebSentinelPanelHandle>
) {
  const { t } = useTranslation();
  const { expanded, setExpanded, onExpandedChange } = useChatGptWebPanelDisclosure(
    'sentinel',
    focusTarget
  );
  const {
    snapshot,
    draft,
    setDraft,
    loading,
    saving,
    loadError,
    dirty,
    save,
    reset,
    refresh,
    reload,
  } = usePanelDraft(embedded ? settings : standalone, {
    active,
    disabled,
    connectionGenerationKey,
  });
  const parsedDraft = useMemo(() => readConfig(draft), [draft]);
  const errorCount = (parsedDraft.errorKey ? 1 : 0) + (loadError ? 1 : 0);
  usePanelFeedback(dirty, errorCount, onDirtyChange, onErrorCountChange);

  const handleSave = useCallback(
    async (...version: [ConfigWriteVersion?]): Promise<boolean> => {
      if (!snapshot || !parsedDraft.config) return !dirty;
      const patch = buildPatch(snapshot, parsedDraft.config);
      if (Object.keys(patch).length === 0) {
        if (dirty) reset();
        return true;
      }
      return save(patch, ...version);
    },
    [snapshot, parsedDraft.config, dirty, reset, save]
  );

  useImperativeHandle(
    ref,
    () => ({
      save: handleSave,
      reload,
      reset,
      validate() {
        if (!parsedDraft.config) setExpanded(true);
        return parsedDraft.config !== null;
      },
    }),
    [handleSave, reload, reset, parsedDraft.config, setExpanded]
  );

  return {
    snapshot,
    t,
    draft,
    setDraft,
    parsedDraft,
    controlsDisabled: disabled || externalSaving || loading || saving || !snapshot,
    loadSnapshot: refresh,
    loading,
    disabled,
    externalSaving,
    saving,
    dirty,
    loadError,
    embedded,
    expanded,
    errorCount,
    handleExpandedChange: onExpandedChange,
    handleReset: reset,
    handleSave,
  };
}
