import { useEffect, useMemo } from 'react';
import type { AuthFileItem } from '@/types';
import { isChatGptWebAccountInfoRefreshable, resolveCodexAuthModeSummary } from '../constants';
import { AuthFilesBatchSettingsModal } from '../components/AuthFilesBatchSettingsModal';
import { CodexAgentIdentityConversionModal } from '../components/CodexAgentIdentityConversionModal';
import { AuthFilesDependencyDeleteModal } from '../components/AuthFilesDependencyDeleteModal';
import type { UseAuthFilesDataResult } from '../hooks/useAuthFilesData';
import { useAuthFilesBatchSettings } from '../hooks/useAuthFilesBatchSettings';
import { useCodexAgentIdentityConversion } from '../hooks/useCodexAgentIdentityConversion';
import { useChatGptWebAccountInfoRefresh } from '../hooks/useChatGptWebAccountInfoRefresh';
import type { DeskSession } from './useDeskSession';

export function conversionTargets(selected: AuthFileItem[], visible: boolean) {
  const toAgentIdentity: string[] = [];
  const toOauth: string[] = [];
  if (visible) {
    for (const file of selected) {
      const summary = resolveCodexAuthModeSummary(file);
      if (summary?.canConvertToAgentIdentity) toAgentIdentity.push(file.name);
      if (summary?.canConvertToOauth) toOauth.push(file.name);
    }
  }
  return { toAgentIdentity, toOauth };
}

type BatchOptions = {
  data: Pick<
    UseAuthFilesDataResult,
    | 'deselectAll'
    | 'replaceSelection'
    | 'dependencyDelete'
    | 'closeDependencyDelete'
    | 'confirmDependencyDelete'
  >;
  operationFiles: AuthFileItem[];
  selected: AuthFileItem[];
  disableControls: boolean;
  identityVisible: boolean;
  reload: () => Promise<void>;
};

export function useDeskBatch({
  data: {
    deselectAll,
    replaceSelection,
    dependencyDelete,
    closeDependencyDelete,
    confirmDependencyDelete,
  },
  operationFiles,
  selected,
  disableControls,
  identityVisible,
  reload,
}: BatchOptions) {
  const settings = useAuthFilesBatchSettings({
    files: operationFiles,
    disableControls,
    loadFiles: reload,
    deselectAll,
    replaceSelection,
  });
  const identity = useCodexAgentIdentityConversion({
    files: operationFiles,
    loadFiles: reload,
    deselectAll,
    replaceSelection,
  });
  const {
    state: { open, starting },
    active,
    close,
  } = identity;
  const converting = active || starting;
  useEffect(() => {
    if (!identityVisible && open && !converting) close();
  }, [close, converting, open, identityVisible]);

  const targets = useMemo(
    () => conversionTargets(selected, identityVisible),
    [identityVisible, selected]
  );

  const dialogs = (
    <>
      <AuthFilesBatchSettingsModal
        disableControls={disableControls}
        state={settings.batchSettings}
        dirty={settings.batchSettingsDirty}
        conversionTask={settings.conversionTask}
        conversionRefreshing={settings.conversionRefreshing}
        conversionCanceling={settings.conversionCanceling}
        onClose={settings.closeBatchSettings}
        onSave={settings.saveBatchSettings}
        onChange={settings.handleBatchSettingsChange}
        onRefreshConversionTask={() => void settings.refreshConversionTask()}
        onCancelConversionTask={() => void settings.cancelConversionTask()}
      />

      {identityVisible ? (
        <CodexAgentIdentityConversionModal
          state={identity.state}
          active={identity.active}
          accessTokenCount={identity.accessTokenCount}
          onClose={identity.close}
          onAccessTokenTextChange={identity.setAccessTokenText}
          onStart={() => void identity.start()}
          onRefresh={() => void identity.refresh()}
          onCancel={() => void identity.cancel()}
        />
      ) : null}

      <AuthFilesDependencyDeleteModal
        state={dependencyDelete}
        onClose={closeDependencyDelete}
        onConfirm={confirmDependencyDelete}
      />
    </>
  );
  return {
    dialogs,
    identity,
    targets,
    converting,
    identityVisible,
    openSettings: settings.openBatchSettings,
    settingsSaving: settings.batchSettings.saving,
  };
}

export function useDeskAccountRefresh(
  {
    isCurrentLayer,
    connectionGenerationKey,
    disableControls,
  }: Pick<DeskSession, 'isCurrentLayer' | 'connectionGenerationKey' | 'disableControls'>,
  selected: AuthFileItem[],
  loading: boolean,
  reload: () => Promise<void>
) {
  const selectedNames = useMemo(
    () => selected.filter(isChatGptWebAccountInfoRefreshable).map((file) => file.name),
    [selected]
  );
  const account = useChatGptWebAccountInfoRefresh({
    active: isCurrentLayer && !loading,
    disabled: disableControls,
    connectionGenerationKey,
    selectedNames,
    selectedFiles: selected,
    reloadFiles: reload,
  });
  const refreshingNames = useMemo(
    () => new Set(account.manualRefreshingNames),
    [account.manualRefreshingNames]
  );
  return { account, refreshingNames, accountCount: selectedNames.length };
}

export type DeskBatch = ReturnType<typeof useDeskBatch>;
export type DeskAccountRefresh = ReturnType<typeof useDeskAccountRefresh>;
