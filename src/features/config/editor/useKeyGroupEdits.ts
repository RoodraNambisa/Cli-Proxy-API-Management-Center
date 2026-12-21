import { assertNotAborted } from '@/services/api/requestSignal';
import { useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import { createGroupUpdates } from '@/services/api/apiKeys';
import { requireYamlDocumentSupport } from '@/services/api/configFile';
import { isConfigConflict } from '@/services/api/configVersion';
import { useConfigStore } from '@/stores';
import { KeyUpdateInterrupted } from '@/components/config/KeyGroupSession';
import { updateKeyGroup } from '@/features/config/keyGroupSession';
import type { EditorDraft, EditorForm } from './useEditorDraft';
import type { EditorRequests } from './useEditorRequests';
import type { ConfigSnapshots } from './useConfigSnapshots';

export function useKeyGroupEdits(
  requests: EditorRequests,
  enabled: boolean,
  {
    activeTab,
    saved,
    hasSourceDraft,
    baseStream: { multiple },
    verifyDocumentTail,
  }: Pick<
    EditorDraft,
    'activeTab' | 'saved' | 'hasSourceDraft' | 'baseStream' | 'verifyDocumentTail'
  >,
  {
    baselineValues,
    visualDirty,
    visualDirtyFields,
    storageDefaults,
  }: Pick<EditorForm, 'baselineValues' | 'visualDirty' | 'visualDirtyFields' | 'storageDefaults'>,
  {
    revision,
    accept,
    reportConflict,
    versionConflict,
  }: Pick<ConfigSnapshots, 'revision' | 'accept' | 'reportConflict' | 'versionConflict'>,
  t: TFunction
) {
  const [pending, setPending] = useState(0);
  const [keyRevision, setKeyRevision] = useState(0);
  const updates = useMemo(
    () =>
      createGroupUpdates(async (patch) => {
        if (!enabled || !requests.current() || versionConflict)
          throw new Error(t('config_management.version_conflict'));
        if (hasSourceDraft || activeTab !== 'visual')
          throw new Error(t('key_workspace.source_first'));
        const signal = requests.startWrite('key');
        requests.setSaving(true);
        try {
          if (multiple) await requireYamlDocumentSupport(requests.connection, signal);
          const next = await updateKeyGroup(
            patch,
            requests.connection,
            { yaml: saved, tag: revision.current?.tag },
            signal,
            {
              baseline: baselineValues,
              edited: visualDirtyFields,
              storageDefaults,
            }
          );
          assertNotAborted(signal);
          if (!requests.current()) throw new KeyUpdateInterrupted();
          if (!next) {
            // The server accepted the edit, but the subsequent read did not
            // prove that this is still the current revision. Don't replay it.
            reportConflict();
            throw new KeyUpdateInterrupted();
          }
          verifyDocumentTail(saved, next.yaml);
          accept(next, visualDirty);
          useConfigStore.getState().clearCache('api-keys');
        } catch (err) {
          if (!requests.current(signal)) throw new KeyUpdateInterrupted();
          if (!isConfigConflict(err)) throw err;
          reportConflict();
          throw new KeyUpdateInterrupted();
        } finally {
          if (requests.current(signal)) requests.setSaving(false);
        }
      }),
    [
      enabled,
      requests,
      versionConflict,
      t,
      hasSourceDraft,
      activeTab,
      multiple,
      saved,
      revision,
      baselineValues,
      visualDirtyFields,
      storageDefaults,
      reportConflict,
      verifyDocumentTail,
      accept,
      visualDirty,
    ]
  );
  const session = useMemo(
    () => ({ updates, pending, setPending, revision: keyRevision, conflict: versionConflict }),
    [updates, pending, keyRevision, versionConflict]
  );
  function discard() {
    setPending(0);
    setKeyRevision((value) => value + 1);
  }
  return { session, discard };
}
