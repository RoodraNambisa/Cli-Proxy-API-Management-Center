import { credentialChanged, withSelectionHint } from '../credentialChange';
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { setCredentialStatus } from '@/features/providerCredentials/operations';
import type { AuthFileItem } from '@/types';
import { mapWithConcurrency } from '@/utils/concurrency';
import { credentialIdentity } from '@/utils/credentialIdentity';
import { isRetainedCodexAuthFile, writableStatusTarget } from './useAuthFilesSelection';
import type { AuthFileWrites } from './useAuthFilesList';
import type { AuthFilesFeedback } from './useAuthFilesFeedback';

const BATCH_STATUS_CONCURRENCY = 4;
type StatusQueue = Map<string, AuthFileItem>;
type StatusResult = Awaited<ReturnType<typeof setCredentialStatus>>;

export function useAuthFilesStatusQueue(includeConfig?: boolean) {
  const queuedStatus = useRef<StatusQueue | null>(null);

  const reconcile = useCallback(
    (files: AuthFileItem[]) => {
      const queued = queuedStatus.current;
      if (!queued?.size) return;
      for (const file of files) {
        const target = queued.get(file.name);
        if (
          target &&
          (!writableStatusTarget(file, includeConfig) ||
            credentialIdentity(target) !== credentialIdentity(file))
        ) {
          queued.delete(file.name);
        }
      }
    },
    [includeConfig]
  );

  const forget = useCallback((deleted?: ReadonlySet<string>) => {
    const queued = queuedStatus.current;
    if (!queued?.size) return;
    if (deleted) {
      for (const name of deleted) queued.delete(name);
    } else {
      // The delete-all endpoint only removes file-backed credentials.
      for (const [name, file] of queued) {
        if (!file.config_ref) queued.delete(name);
      }
    }
  }, []);

  return { queuedStatus, reconcile, forget };
}

function planBatch(
  uniqueNames: string[],
  operationByName: ReadonlyMap<string, AuthFileItem>,
  includeConfig?: boolean
) {
  let retainedSkipped = 0;
  let blocked = 0;
  const queued = new Map<string, AuthFileItem>();
  for (const name of uniqueNames) {
    const file = operationByName.get(name);
    if (file && isRetainedCodexAuthFile(file)) retainedSkipped++;
    else if (!writableStatusTarget(file, includeConfig)) blocked++;
    else queued.set(name, file);
  }

  return { queued, retainedSkipped, blocked };
}

function summarizeBatch(
  results: PromiseSettledResult<StatusResult | undefined>[],
  targetNameList: string[],
  optimistic: ReadonlyMap<string, AuthFileItem>
) {
  let successCount = 0;
  let failCount = 0;
  let skipped = 0;
  let changed = false;
  const confirmedDisabled = new Map<string, boolean>();

  results.forEach((result, index) => {
    const name = targetNameList[index];
    if (result.status === 'fulfilled' && result.value) {
      successCount++;
      if (optimistic.has(name)) confirmedDisabled.set(name, result.value.disabled);
    } else {
      if (result.status === 'rejected') {
        failCount++;
        changed ||= credentialChanged(result.reason);
      } else skipped++;
    }
  });

  return { successCount, failCount, skipped, changed, confirmedDisabled };
}

function notifyBatch(
  { successCount, failCount, skipped, changed }: ReturnType<typeof summarizeBatch>,
  retainedSkipped: number,
  { showNotification, t }: Pick<AuthFilesFeedback, 'showNotification' | 't'>
) {
  if (skipped > 0)
    showNotification(t('credential_desk.status_skipped', { count: skipped }), 'warning');
  if (failCount === 0 && successCount > 0) {
    showNotification(t('auth_files.batch_status_success', { count: successCount }), 'success');
  } else if (failCount > 0) {
    showNotification(
      withSelectionHint(
        t,
        t('auth_files.batch_status_partial', { success: successCount, failed: failCount }),
        changed
      ),
      'warning'
    );
  }

  if (retainedSkipped > 0) {
    showNotification(
      t('auth_files.retained_codex_batch_status_skipped', { count: retainedSkipped }),
      'warning'
    );
  }
}

type StatusTargets = {
  files: AuthFileItem[];
  operationByName: ReadonlyMap<string, AuthFileItem>;
  includeConfig?: boolean;
  removeSelected: (names: string[]) => void;
};

export function useAuthFilesStatus(
  { setFiles, loadFiles, isCurrentScope, canReportWrite }: AuthFileWrites,
  { t, showNotification, notifyFailure }: AuthFilesFeedback,
  { files, operationByName, includeConfig, removeSelected }: StatusTargets,
  queuedStatus: RefObject<StatusQueue | null>
) {
  const [statusUpdating, setStatusUpdating] = useState<Record<string, boolean>>({});
  const [batchStatusUpdating, setBatchStatusUpdating] = useState(false);
  const pendingStatus = useRef(new Set<string>());

  useLayoutEffect(() => {
    if (pendingStatus.current.size || queuedStatus.current) {
      pendingStatus.current = new Set();
      queuedStatus.current = null;
      setStatusUpdating({});
      setBatchStatusUpdating(false);
    }
  }, [isCurrentScope, queuedStatus]);

  const handleStatusToggle = useCallback(
    async (item: AuthFileItem, enabled: boolean) => {
      if (!isCurrentScope()) return;
      if (isRetainedCodexAuthFile(item)) {
        showNotification(t('auth_files.retained_codex_toggle_blocked'), 'warning');
        return;
      }
      const name = item.name;
      const pending = pendingStatus.current;
      if (!writableStatusTarget(item, includeConfig) || pending.has(name) || queuedStatus.current)
        return;
      pending.add(name);
      // Keep the row in place until the server has confirmed the change.
      // Under a local status filter an optimistic mutation would move the next
      // credential's switch directly under the pointer.
      setStatusUpdating((prev) => ({ ...prev, [name]: true }));
      try {
        const res = await setCredentialStatus(item, name, !enabled);
        await loadFiles({ background: true });
        if (!canReportWrite()) return;
        // Only fall back to the mutation result if the original object is still
        // present. Never overwrite a replacement or a more recent list snapshot.
        if (isCurrentScope())
          setFiles((prev) =>
            prev.includes(item)
              ? prev.map((file) => (file === item ? { ...file, disabled: res.disabled } : file))
              : prev
          );
        showNotification(
          t(
            res.disabled
              ? 'auth_files.status_disabled_success'
              : 'auth_files.status_enabled_success',
            { name: item.display_name || name }
          ),
          'success'
        );
      } catch (err: unknown) {
        if (canReportWrite()) notifyFailure('notification.update_failed', err);
      } finally {
        pending.delete(name);
        if (isCurrentScope())
          setStatusUpdating((prev) => {
            if (!prev[name]) return prev;
            const next = { ...prev };
            delete next[name];
            return next;
          });
      }
    },
    [
      canReportWrite,
      includeConfig,
      isCurrentScope,
      loadFiles,
      notifyFailure,
      queuedStatus,
      setFiles,
      showNotification,
      t,
    ]
  );

  const batchSetStatus = useCallback(
    async (names: string[], enabled: boolean) => {
      if (!isCurrentScope() || queuedStatus.current) return;
      const uniqueNames = Array.from(new Set(names));
      if (!uniqueNames.length || uniqueNames.some((name) => pendingStatus.current.has(name)))
        return;

      const { queued, retainedSkipped, blocked } = planBatch(
        uniqueNames,
        operationByName,
        includeConfig
      );
      if (blocked)
        showNotification(t('credential_desk.status_skipped', { count: blocked }), 'warning');
      const targetNameList = Array.from(queued.keys());
      if (targetNameList.length === 0) {
        if (retainedSkipped > 0) {
          showNotification(t('auth_files.retained_codex_batch_status_blocked'), 'warning');
        }
        return;
      }

      const nextDisabled = !enabled;

      queuedStatus.current = queued;
      setBatchStatusUpdating(true);
      setStatusUpdating((prev) => {
        const next = { ...prev };
        targetNameList.forEach((name) => {
          next[name] = true;
        });
        return next;
      });
      // "Select all" may include thousands of off-page credentials.
      // Only the current page needs optimistic objects for rendering.
      const optimistic = new Map<string, AuthFileItem>();
      for (const file of files) {
        if (queued.get(file.name) === file)
          optimistic.set(file.name, { ...file, disabled: nextDisabled });
      }
      setFiles((prev) =>
        prev.map((file) =>
          optimistic.has(file.name) && operationByName.get(file.name) === file
            ? optimistic.get(file.name)!
            : file
        )
      );

      try {
        const results = await mapWithConcurrency(
          targetNameList,
          BATCH_STATUS_CONCURRENCY,
          async (name) => {
            const target = queued.get(name);
            queued.delete(name);
            if (target && isCurrentScope()) return setCredentialStatus(target, name, nextDisabled);
          }
        );
        if (!canReportWrite()) return;
        const summary = summarizeBatch(results, targetNameList, optimistic);
        if (!isCurrentScope()) {
          notifyBatch(summary, retainedSkipped, { showNotification, t });
          if (summary.successCount) await loadFiles({ background: true });
          return;
        }
        const { confirmedDisabled } = summary;
        setFiles((prev) =>
          prev.map((file) => {
            if (file !== optimistic.get(file.name)) return file;
            const disabled = confirmedDisabled.get(file.name);
            if (disabled === undefined) return operationByName.get(file.name) ?? file;
            return disabled === file.disabled ? file : { ...file, disabled };
          })
        );

        notifyBatch(summary, retainedSkipped, { showNotification, t });
        removeSelected(uniqueNames);
        await loadFiles({ background: true });
      } finally {
        if (queuedStatus.current === queued && isCurrentScope()) {
          queuedStatus.current = null;
          setBatchStatusUpdating(false);
          setStatusUpdating((prev) => {
            const next = { ...prev };
            targetNameList.forEach((name) => {
              delete next[name];
            });
            return next;
          });
        }
      }
    },
    [
      canReportWrite,
      files,
      includeConfig,
      isCurrentScope,
      loadFiles,
      operationByName,
      queuedStatus,
      removeSelected,
      setFiles,
      showNotification,
      t,
    ]
  );

  return { statusUpdating, batchStatusUpdating, handleStatusToggle, batchSetStatus };
}
