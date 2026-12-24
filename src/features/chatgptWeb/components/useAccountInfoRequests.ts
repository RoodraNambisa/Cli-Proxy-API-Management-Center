import { useCallback, useRef, useState } from 'react';
import { apiClient, chatGptWebApi } from '@/services/api';
import type { ConfigWriteVersion } from '@/services/api/configVersion';
import type { ChatGptWebAccountInfoSnapshot } from '@/types';
import { getChatGptWebErrorMessage } from '@/utils/chatgptWeb';
import type { AccountInfoConnection, ConnectionGeneration } from './useAccountInfoConnection';
import { useSnapshotStatus, type AccountInfoMessages } from './useAccountInfoMessages';
import type { useAccountInfoDraft } from './useAccountInfoDraft';

type Draft = ReturnType<typeof useAccountInfoDraft>;
type Snapshot = ChatGptWebAccountInfoSnapshot;

export function useAccountInfoSnapshot(
  connection: AccountInfoConnection,
  {
    readSnapshot,
    applySnapshot,
    editIdentity,
  }: Pick<Draft, 'readSnapshot' | 'applySnapshot' | 'editIdentity'>,
  syncRecords: (next: Snapshot) => void,
  messages: AccountInfoMessages
) {
  const { t, announce } = messages;
  const {
    unsupported,
    loadError,
    canLoad,
    resetStatus,
    synchronizeUnsupported,
    loaded,
    loadFailed,
    refreshFailed,
  } = useSnapshotStatus(connection, readSnapshot, messages);
  const { readConnection } = connection;
  const [loading, setLoading] = useState(false);
  const requestSequenceRef = useRef(0);
  const requestInFlightRef = useRef<{
    background: boolean;
    preserveDirty: boolean;
    generation: ConnectionGeneration;
    abortController: AbortController;
    promise: Promise<Snapshot | null>;
  } | null>(null);

  const abortSnapshotRequest = useCallback(() => {
    const inFlight = requestInFlightRef.current;
    if (!inFlight) return;
    requestInFlightRef.current = null;
    inFlight.abortController.abort();
  }, []);

  const cancelSnapshot = useCallback(() => {
    requestSequenceRef.current += 1;
    abortSnapshotRequest();
  }, [abortSnapshotRequest]);

  const stopSnapshot = useCallback(() => {
    cancelSnapshot();
    setLoading(false);
  }, [cancelSnapshot]);

  const commitSnapshot = useCallback(
    (next: Snapshot, generation: ConnectionGeneration, preserveDirty: boolean) => {
      if (readConnection().generation !== generation) return false;
      applySnapshot(next, generation, preserveDirty);
      syncRecords(next);
      return true;
    },
    [applySnapshot, readConnection, syncRecords]
  );

  const loadSnapshot = useCallback(
    async (
      options: {
        notify?: boolean;
        background?: boolean;
        retryUnsupported?: boolean;
        preserveDirty?: boolean;
      } = {}
    ): Promise<Snapshot | null> => {
      const background = options.background === true;
      const preserveDirty = options.preserveDirty ?? background;
      const edits = editIdentity();
      const { generation, mounted, disabled, active } = readConnection();
      if (!mounted || disabled) return null;
      if (!canLoad(generation.key, options.retryUnsupported)) return null;
      const captured = apiClient.captureConnection();
      // A foreground reload that discards edits must wait for a preserving read, then fetch again.
      while (requestInFlightRef.current) {
        const inFlight = requestInFlightRef.current;
        if (inFlight.generation !== generation) {
          abortSnapshotRequest();
          continue;
        }
        if (background || (!inFlight.background && inFlight.preserveDirty === preserveDirty)) {
          return inFlight.promise;
        }
        await inFlight.promise;
        const owner = readConnection();
        if (
          !owner.mounted ||
          owner.disabled ||
          owner.generation !== generation ||
          inFlight.abortController.signal.aborted ||
          (active && !owner.active)
        )
          return null;
      }

      const abortController = new AbortController();
      const request = (async (): Promise<Snapshot | null> => {
        const requestSequence = ++requestSequenceRef.current;
        const isCurrent = () =>
          readConnection().mounted &&
          requestSequence === requestSequenceRef.current &&
          generation === readConnection().generation;
        if (!background) {
          setLoading(true);
          announce(t('chatgpt_web.account_info.loading'));
        }
        try {
          const next = await chatGptWebApi.getAccountInfo(captured, abortController.signal);
          if (
            !isCurrent() ||
            !commitSnapshot(next, generation, preserveDirty || edits !== editIdentity())
          )
            return null;
          loaded(background);
          return next;
        } catch (error) {
          if (abortController.signal.aborted || !isCurrent()) return null;
          loadFailed(error, options.notify !== false);
          return null;
        } finally {
          if (isCurrent() && !background) setLoading(false);
        }
      })();

      requestInFlightRef.current = {
        background,
        preserveDirty,
        generation,
        abortController,
        promise: request,
      };
      try {
        return await request;
      } finally {
        if (requestInFlightRef.current?.promise === request) {
          requestInFlightRef.current = null;
        }
      }
    },
    [
      abortSnapshotRequest,
      announce,
      canLoad,
      commitSnapshot,
      editIdentity,
      readConnection,
      loadFailed,
      loaded,
      t,
    ]
  );

  const pendingSnapshot = useCallback((generation?: ConnectionGeneration) => {
    const request = requestInFlightRef.current;
    if (generation && request?.generation !== generation) return null;
    return request?.promise ?? null;
  }, []);

  return {
    loading,
    loadError,
    unsupported,
    loadSnapshot,
    resetStatus,
    synchronizeUnsupported,
    cancelSnapshot,
    stopSnapshot,
    pendingSnapshot,
    commitSnapshot,
    loaded,
    refreshFailed,
  };
}

type SnapshotRequests = ReturnType<typeof useAccountInfoSnapshot>;

export function useAccountInfoSave(
  { readConnection, generation }: AccountInfoConnection,
  {
    dirty,
    preparePatch,
    canSaveDraft,
    readSnapshot,
  }: Pick<Draft, 'dirty' | 'preparePatch' | 'canSaveDraft' | 'readSnapshot'>,
  {
    pendingSnapshot,
    commitSnapshot,
    loaded,
    refreshFailed,
  }: Pick<SnapshotRequests, 'pendingSnapshot' | 'commitSnapshot' | 'loaded' | 'refreshFailed'>,
  setExpanded: (expanded: boolean) => void,
  { t, showNotification }: Pick<AccountInfoMessages, 't' | 'showNotification'>
) {
  const saveRefreshAbortRef = useRef<AbortController | null>(null);
  const writer = useRef<ConnectionGeneration | null>(null);
  const [pendingOwner, setPendingOwner] = useState<ConnectionGeneration | null>(null);
  const isSaving = useCallback((owner: ConnectionGeneration) => writer.current === owner, []);

  const abortSaveRefresh = useCallback(() => {
    const abortController = saveRefreshAbortRef.current;
    if (!abortController) return;
    saveRefreshAbortRef.current = null;
    abortController.abort();
  }, []);

  const save = useCallback(
    async (...version: [ConfigWriteVersion?]): Promise<boolean> => {
      const live = readConnection();
      if (!live.mounted || live.generation !== generation || live.disabled || isSaving(generation))
        return false;
      if (!dirty) return true;
      const captured = apiClient.captureConnection();
      const patch = preparePatch(generation);
      if (!patch) {
        setExpanded(true);
        return false;
      }
      if (Object.keys(patch).length === 0) return true;

      writer.current = generation;
      setPendingOwner(generation);
      const canCommit = () =>
        readConnection().mounted &&
        !readConnection().disabled &&
        readConnection().generation === generation;
      const commitPatchedSnapshot = () => {
        if (!canCommit()) return false;
        const latest = readSnapshot(generation);
        if (!latest) return false;
        return commitSnapshot(
          {
            ...latest,
            config: { ...latest.config, ...patch },
          },
          generation,
          false
        );
      };

      try {
        const pending = pendingSnapshot(generation);
        if (pending) await pending;
        if (!canCommit() || !canSaveDraft(generation)) return false;
        await chatGptWebApi.patchAccountInfo(patch, captured, ...version);
        if (!canCommit()) return false;
        if (!readConnection().active) return commitPatchedSnapshot();

        // Only the read after the write is cancellable. A successful patch is still the baseline.
        abortSaveRefresh();
        const controller = new AbortController();
        saveRefreshAbortRef.current = controller;
        try {
          const refreshed = await chatGptWebApi.getAccountInfo(captured, controller.signal);
          if (!canCommit() || !commitSnapshot(refreshed, generation, false)) return false;
          loaded(false);
        } catch (error) {
          if (controller.signal.aborted) return commitPatchedSnapshot();
          if (!commitPatchedSnapshot()) return false;
          refreshFailed(error);
        } finally {
          if (saveRefreshAbortRef.current === controller) saveRefreshAbortRef.current = null;
        }
        return true;
      } catch (error) {
        if (!canCommit()) return false;
        showNotification(
          `${t('chatgpt_web.account_info.save_failed')}: ${getChatGptWebErrorMessage(error, t)}`,
          'error'
        );
        return false;
      } finally {
        // A previous server can finish after a second writer has taken the slot.
        if (isSaving(generation)) {
          writer.current = null;
          if (readConnection().mounted) setPendingOwner(null);
        }
      }
    },
    [
      abortSaveRefresh,
      canSaveDraft,
      isSaving,
      commitSnapshot,
      readConnection,
      dirty,
      loaded,
      pendingSnapshot,
      preparePatch,
      readSnapshot,
      refreshFailed,
      generation,
      setExpanded,
      showNotification,
      t,
    ]
  );

  return { save, saving: pendingOwner === generation, isSaving, abortSaveRefresh };
}
