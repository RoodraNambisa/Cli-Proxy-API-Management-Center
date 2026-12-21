import { credentialIdentity } from '@/utils/credentialIdentity';
import { useManagementRequest } from '@/hooks/useManagementRequest';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ProviderCredentialEditor } from '@/features/providerCredentials/ProviderCredentialEditor';
import type { AuthFileItem } from '@/types';
import { copyToClipboard } from '@/utils/clipboard';
import { AuthFileModelsModal } from '../components/AuthFileModelsModal';
import { AuthFilesPrefixProxyEditorModal } from '../components/AuthFilesPrefixProxyEditorModal';
import { CredentialTargetModal } from '../components/CredentialTargetModal';
import { FillOrderModal } from '../components/FillOrderModal';
import type { UseAuthFilesDataResult } from '../hooks/useAuthFilesData';
import { useAuthFilesModels } from '../hooks/useAuthFilesModels';
import { useAuthFilesPrefixProxyEditor } from '../hooks/useAuthFilesPrefixProxyEditor';
import type { DeskFeedback, DeskSession } from './useDeskSession';

type EditorOptions = {
  feedback: DeskFeedback;
  session: Pick<DeskSession, 'connectionGenerationKey' | 'disableControls'>;
  data: Pick<UseAuthFilesDataResult, 'files' | 'filesLoadedAtMs' | 'filesSnapshotOrder'>;
  workModes: boolean;
  excluded: Record<string, string[]>;
  reload: () => Promise<void>;
};

function useApiEditor() {
  const [apiEditor, setApiEditor] = useState<{ id?: string } | null>(null);
  const apiEditorTrigger = useRef<HTMLButtonElement | null>(null);

  const openApiEditor = (id?: string) => {
    const focused = document.activeElement;
    apiEditorTrigger.current = focused instanceof HTMLButtonElement ? focused : null;
    setApiEditor({ id });
  };

  // The API editor unmounts on close, before its modal can restore focus.
  useLayoutEffect(() => {
    if (apiEditor) return;
    apiEditorTrigger.current?.focus({ preventScroll: true });
    apiEditorTrigger.current = null;
  }, [apiEditor]);

  return { apiEditor, setApiEditor, openApiEditor };
}

export function useCredentialEditors({
  feedback: { t, showNotification },
  session: { connectionGenerationKey, disableControls },
  data: { files, filesLoadedAtMs, filesSnapshotOrder },
  excluded,
  workModes,
  reload,
}: EditorOptions) {
  const [targetCredential, setTargetCredential] = useState<AuthFileItem | null>(null);
  const [reorderFile, setReorderFile] = useState<AuthFileItem | null>(null);
  const { apiEditor, setApiEditor, openApiEditor } = useApiEditor();
  const [editorScope, setEditorScope] = useState(connectionGenerationKey);
  const models = useAuthFilesModels(files, connectionGenerationKey);
  const prefix = useAuthFilesPrefixProxyEditor({ disableControls, loadFiles: reload });

  // Never mount a dialog for the old file under a new connection's key.
  if (editorScope !== connectionGenerationKey) {
    setEditorScope(connectionGenerationKey);
    setApiEditor(null);
    setTargetCredential(null);
    setReorderFile(null);
  }

  const clipboard = useManagementRequest();
  const currentTarget =
    targetCredential && files.find((file) => file.name === targetCredential.name);
  const copyTextWithNotification = useCallback(
    async (text: string) => {
      const operation = clipboard.begin();
      if (!operation) return;
      const copied = await copyToClipboard(text).catch(() => false);
      if (!operation.finish()) return;
      showNotification(
        copied
          ? t('notification.link_copied', { defaultValue: 'Copied to clipboard' })
          : t('notification.copy_failed', { defaultValue: 'Copy failed' }),
        copied ? 'success' : 'error'
      );
    },
    [clipboard, showNotification, t]
  );

  const apiDialog = apiEditor && (
    <ProviderCredentialEditor
      workModesSupported={workModes}
      key={apiEditor.id ?? 'new'}
      id={apiEditor.id}
      onClose={() => setApiEditor(null)}
      onSaved={() => void reload()}
    />
  );
  const orderDialog = reorderFile && (
    <FillOrderModal
      key={reorderFile.fill_order?.record_id}
      file={reorderFile}
      onClose={() => setReorderFile(null)}
      onSaved={() => void reload()}
    />
  );
  const fileDialogs = (
    <>
      {targetCredential && (
        <CredentialTargetModal
          key={`${targetCredential.name}:${connectionGenerationKey}`}
          file={targetCredential}
          changedTarget={
            !currentTarget ||
            credentialIdentity(currentTarget) !== credentialIdentity(targetCredential)
          }
          onClose={() => setTargetCredential(null)}
          onSaved={reload}
        />
      )}

      <AuthFileModelsModal
        connectionGenerationKey={connectionGenerationKey}
        onRefreshGrok={models.refreshGrokModels}
        catalogInfo={models.modelsCatalogInfo}
        open={models.modelsModalOpen}
        fileName={models.modelsFileName}
        fileType={models.modelsFileType}
        loading={models.modelsLoading}
        error={models.modelsError}
        models={models.modelsList}
        loadedAtMs={models.modelsLoadedAtMs}
        snapshotOrder={models.modelsSnapshotOrder}
        fileLoadedAtMs={filesLoadedAtMs}
        fileSnapshotOrder={filesSnapshotOrder}
        file={models.modelsFile}
        excluded={excluded}
        onClose={models.closeModelsModal}
        onCopyText={copyTextWithNotification}
      />

      <AuthFilesPrefixProxyEditorModal
        disableControls={disableControls}
        editor={prefix.prefixProxyEditor}
        updatedText={prefix.prefixProxyUpdatedText}
        dirty={prefix.prefixProxyDirty}
        onClose={prefix.closePrefixProxyEditor}
        onCopyText={copyTextWithNotification}
        onSave={prefix.handlePrefixProxySave}
        onChange={prefix.handlePrefixProxyChange}
      />
    </>
  );

  return {
    apiDialog,
    orderDialog,
    fileDialogs,
    actions: {
      openApiEditor,
      openPrefixProxyEditor: prefix.openPrefixProxyEditor,
      showModels: models.showModels,
      onTargetCredential: setTargetCredential,
      onReorder: setReorderFile,
    },
  };
}

export type EditorActions = ReturnType<typeof useCredentialEditors>['actions'];
