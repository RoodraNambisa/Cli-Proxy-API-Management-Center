import { credentialChanged, withSelectionHint } from '../credentialChange';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { deleteCredentialEntries } from '@/features/providerCredentials/operations';
import { authFilesApi, type AuthFileDependencyAction } from '@/services/api';
import type { AuthFileItem } from '@/types';
import { getTypeLabel, hasAuthFileStatusMessage } from '../constants';
import { matchesAuthFileRecovery } from '../linkedFilters';
import { deleteAllResult, type DeletedBatch } from './confirmedDeletion';
import type { AuthFilesFeedback } from './useAuthFilesFeedback';
import type { AuthFileWrites } from './useAuthFilesList';
import { isBatchSelectableAuthFile, uniqueFileNames } from './useAuthFilesSelection';

export type AuthFileDependencyDeleteState = {
  targets?: AuthFileItem[];
  apiCount?: number;
  retainedCount?: number;
  unselectedDependents?: number;
  open: boolean;
  names: string[];
  sourceCount: number;
  dependentCount: number;
  dependentNames: string[];
  submitting: boolean;
};

export type DeleteAllOptions = {
  filteredResult?: boolean;
  filter: string;
  recoveryState: string;
  problemOnly: boolean;
  enabledOnly: boolean;
  disabledOnly: boolean;
  onResetFilterToAll: () => void;
  onResetRecoveryState: () => void;
  onResetProblemOnly: () => void;
  onResetEnabledOnly: () => void;
  onResetDisabledOnly: () => void;
};

type DeleteResult = Awaited<ReturnType<typeof deleteCredentialEntries>>;
type DeleteFeedback = Pick<AuthFilesFeedback, 'showNotification' | 't'>;
type DeleteTargets = {
  operationByName: ReadonlyMap<string, AuthFileItem>;
  resolveFilteredFiles?: () => Promise<AuthFileItem[]>;
  isCurrentQuery: () => boolean;
  canReadBack: () => boolean;
  finishDeletion: (batch?: DeletedBatch) => Promise<void>;
};

function closedDialog(): AuthFileDependencyDeleteState {
  return {
    open: false,
    names: [],
    sourceCount: 0,
    dependentCount: 0,
    dependentNames: [],
    submitting: false,
  };
}

const readDependentCount = (file: AuthFileItem): number => {
  const value = file.dependent_count;
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
};

function dependencyDeleteDetails(names: string[], targets: AuthFileItem[]) {
  const nameSet = new Set(names);
  const selected = targets.filter((file) => nameSet.has(file.name));
  const sources = selected.filter(
    (file) =>
      !file.config_ref &&
      String(file.provider ?? file.type ?? '')
        .trim()
        .toLowerCase() === 'codex' &&
      readDependentCount(file) > 0
  );
  // The server also cascades when every dependent was explicitly selected.
  let retainedCount = 0;
  let unselectedDependents = 0;
  for (const source of sources) {
    const children = new Set(Array.isArray(source.dependent_names) ? source.dependent_names : []);
    let remaining = readDependentCount(source);
    for (const child of children) {
      if (nameSet.has(String(child).trim())) remaining--;
    }
    if (remaining > 0) {
      retainedCount++;
      unselectedDependents += remaining;
    }
  }
  return {
    apiCount: selected.filter((file) => file.config_ref).length,
    retainedCount,
    unselectedDependents,
    sourceCount: sources.length,
    dependentCount: sources.reduce((total, file) => total + readDependentCount(file), 0),
    dependentNames: Array.from(
      new Set(
        sources.flatMap((file) =>
          Array.isArray(file.dependent_names)
            ? file.dependent_names.map((name) => String(name).trim()).filter(Boolean)
            : []
        )
      )
    ).sort(),
  };
}

function notifyRetained(result: DeleteResult, { t, showNotification }: DeleteFeedback) {
  const dependentCount = result.retainedFiles.reduce(
    (total, retained) => total + retained.dependentCount,
    0
  );
  showNotification(
    t('auth_files.delete_retained_success', {
      retained: result.retained,
      dependents: dependentCount,
      deleted: result.deleted,
    }),
    'warning'
  );
}

function notifyFilteredDelete(
  result: DeleteResult,
  { typeLabel, resultOnly }: ReturnType<typeof deleteFilter>,
  { showNotification, t }: DeleteFeedback
) {
  const success = result.deleted;
  const failed = result.failed.length;
  if (!failed && result.retained > 0) {
    notifyRetained(result, { t, showNotification });
    return;
  }
  if (failed === 0 && resultOnly) {
    showNotification(t('auth_files.delete_filtered_result_success', { count: success }), 'success');
  } else if (failed === 0) {
    showNotification(
      t('auth_files.delete_filtered_success', { count: success, type: typeLabel }),
      'success'
    );
  } else {
    const partial = resultOnly
      ? t('auth_files.delete_filtered_result_partial', { success, failed })
      : t('auth_files.delete_filtered_partial', { success, failed, type: typeLabel });
    showNotification(
      withSelectionHint(t, partial, result.failed.some(credentialChanged)),
      'warning'
    );
  }
}

// A provider-only delete and a filtered-result delete have distinct confirmation and result messages.
function deleteFilter(options: DeleteAllOptions, t: AuthFilesFeedback['t']) {
  const { filter, recoveryState, problemOnly, enabledOnly, disabledOnly } = options;
  const isFiltered = filter !== 'all';
  const isRecoveryFiltered = recoveryState !== 'all';
  const resultOnly =
    enabledOnly ||
    disabledOnly ||
    problemOnly ||
    isRecoveryFiltered ||
    options.filteredResult === true;
  const typeLabel = isFiltered ? getTypeLabel(t, filter) : t('auth_files.filter_all');

  return {
    scoped: isFiltered || resultOnly,
    typeLabel,
    resultOnly,
    matches: (file: AuthFileItem, prefiltered: boolean) =>
      isBatchSelectableAuthFile(file) &&
      (!isFiltered || file.type === filter) &&
      matchesAuthFileRecovery(file, recoveryState, prefiltered) &&
      (!problemOnly || hasAuthFileStatusMessage(file)) &&
      (!enabledOnly || file.disabled !== true) &&
      (!disabledOnly || file.disabled === true),
    reset: () => {
      if (isFiltered) options.onResetFilterToAll();
      if (isRecoveryFiltered) options.onResetRecoveryState();
      if (problemOnly) options.onResetProblemOnly();
      if (enabledOnly) options.onResetEnabledOnly();
      if (disabledOnly) options.onResetDisabledOnly();
    },
  };
}

function useDeleteAll(
  {
    operationByName,
    resolveFilteredFiles,
    isCurrentQuery,
    canReadBack,
    finishDeletion,
  }: DeleteTargets,
  openDependencyDelete: (names: string[], targets: AuthFileItem[]) => boolean,
  { t, showNotification, showConfirmation, notifyFailure }: AuthFilesFeedback
) {
  const [deletingAll, setDeletingAll] = useState(false);
  useLayoutEffect(() => {
    setDeletingAll(false);
  }, [isCurrentQuery]);

  const handleDeleteAll = useCallback(
    async (options: DeleteAllOptions) => {
      if (!isCurrentQuery()) return;
      const filter = deleteFilter(options, t);
      let targets: AuthFileItem[] = [];
      if (filter.scoped) {
        let candidates: AuthFileItem[];
        if (resolveFilteredFiles) {
          setDeletingAll(true);
          try {
            candidates = await resolveFilteredFiles();
          } catch (err) {
            if (isCurrentQuery()) notifyFailure('notification.refresh_failed', err);
            return;
          } finally {
            if (isCurrentQuery()) setDeletingAll(false);
          }
          if (!isCurrentQuery()) return;
        } else {
          candidates = Array.from(operationByName.values());
        }
        targets = candidates.filter((file) => filter.matches(file, Boolean(resolveFilteredFiles)));
        if (
          openDependencyDelete(
            targets.map((file) => file.name),
            targets
          )
        )
          return;
      }

      const apiCount = targets.filter((file) => file.config_ref).length;
      const message = apiCount
        ? t('credential_desk.delete_matching', { count: targets.length, api: apiCount })
        : filter.resultOnly
          ? t('auth_files.delete_filtered_result_confirm')
          : filter.scoped
            ? t('auth_files.delete_filtered_confirm', { type: filter.typeLabel })
            : t('auth_files.delete_all_confirm');

      showConfirmation({
        title: t('auth_files.delete_all_title', { defaultValue: 'Delete All Files' }),
        message,
        variant: 'danger',
        confirmText: t('common.confirm'),
        onConfirm: async () => {
          if (!isCurrentQuery()) return;
          setDeletingAll(true);
          try {
            if (!filter.scoped) {
              const result = deleteAllResult(await authFilesApi.deleteAll());
              await finishDeletion(result ? { names: result.files, targets: [] } : undefined);
              if (!canReadBack()) return;
              if (result && (result.failed.length || result.status === 'partial')) {
                notifyFilteredDelete(result, filter, { t, showNotification });
              } else if (result?.retained) {
                notifyRetained(result, { t, showNotification });
              } else {
                showNotification(t('auth_files.delete_all_success'), 'success');
              }
              return;
            }
            if (!targets.length) {
              showNotification(
                filter.resultOnly
                  ? t('auth_files.delete_filtered_result_none')
                  : t('auth_files.delete_filtered_none', { type: filter.typeLabel }),
                'info'
              );
              return;
            }
            const result = await deleteCredentialEntries(
              targets.map((file) => file.name),
              targets
            );
            await finishDeletion({ names: result.files, targets });
            if (!canReadBack()) return;
            notifyFilteredDelete(result, filter, { t, showNotification });
            if (isCurrentQuery()) filter.reset();
          } catch (err) {
            if (canReadBack()) notifyFailure('notification.delete_failed', err);
          } finally {
            if (isCurrentQuery()) setDeletingAll(false);
          }
        },
      });
    },
    [
      canReadBack,
      finishDeletion,
      isCurrentQuery,
      notifyFailure,
      openDependencyDelete,
      operationByName,
      resolveFilteredFiles,
      showConfirmation,
      showNotification,
      t,
    ]
  );

  return { deletingAll, handleDeleteAll };
}

export function useAuthFilesDelete(
  { isCurrentScope, canReportWrite }: AuthFileWrites,
  targets: DeleteTargets,
  feedback: AuthFilesFeedback
) {
  const { t, showNotification, showConfirmation, notifyFailure } = feedback;
  const { operationByName, finishDeletion } = targets;
  const operationFiles = useMemo(() => Array.from(operationByName.values()), [operationByName]);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [dependencyDelete, setDependencyDelete] = useState(closedDialog);
  const submitting = useRef(false);

  useLayoutEffect(() => {
    submitting.current = false;
    setDeleting(null);
    setDependencyDelete((previous) => (previous.open ? closedDialog() : previous));
  }, [isCurrentScope]);

  const performDelete = useCallback(
    async (
      names: string[],
      action: AuthFileDependencyAction,
      targets = operationFiles
    ): Promise<boolean> => {
      if (!isCurrentScope()) return false;
      const uniqueNames = uniqueFileNames(names);
      if (uniqueNames.length === 0) return false;
      if (uniqueNames.length === 1) setDeleting(uniqueNames[0]);

      try {
        const result = await deleteCredentialEntries(uniqueNames, targets, action);
        await finishDeletion({ names: result.files, targets });

        if (!canReportWrite()) return false;
        if (result.failed.length > 0) {
          showNotification(
            withSelectionHint(
              t,
              t('auth_files.delete_dependency_partial', {
                deleted: result.deleted,
                retained: result.retained,
                failed: result.failed.length,
              }),
              result.failed.some(credentialChanged)
            ),
            'warning'
          );
        } else if (result.retained > 0) {
          notifyRetained(result, { t, showNotification });
        } else {
          showNotification(
            action === 'cascade'
              ? t('auth_files.delete_cascade_success', { count: result.deleted })
              : t('auth_files.delete_success'),
            'success'
          );
        }

        return isCurrentScope();
      } catch (err: unknown) {
        if (canReportWrite()) notifyFailure('notification.delete_failed', err);
        return false;
      } finally {
        if (uniqueNames.length === 1 && isCurrentScope()) setDeleting(null);
      }
    },
    [
      canReportWrite,
      finishDeletion,
      isCurrentScope,
      notifyFailure,
      operationFiles,
      showNotification,
      t,
    ]
  );

  const openDependencyDelete = useCallback(
    (names: string[], targets = operationFiles): boolean => {
      const uniqueNames = uniqueFileNames(names);
      const details = dependencyDeleteDetails(uniqueNames, targets);
      if (details.dependentCount === 0) return false;
      setDependencyDelete({
        open: true,
        names: uniqueNames,
        targets,
        ...details,
        submitting: false,
      });
      return true;
    },
    [operationFiles]
  );

  const closeDependencyDelete = useCallback(() => {
    if (!submitting.current) setDependencyDelete(closedDialog());
  }, []);

  const confirmDependencyDelete = useCallback(
    async (action: AuthFileDependencyAction) => {
      if (!isCurrentScope() || !dependencyDelete.open || submitting.current) return;
      submitting.current = true;
      setDependencyDelete((previous) => ({ ...previous, submitting: true }));
      const completed = await performDelete(
        dependencyDelete.names,
        action,
        dependencyDelete.targets
      );
      if (!isCurrentScope()) return;
      submitting.current = false;
      setDependencyDelete((previous) =>
        completed ? closedDialog() : { ...previous, submitting: false }
      );
    },
    [dependencyDelete, isCurrentScope, performDelete]
  );

  const handleDelete = useCallback(
    (name: string) => {
      if (openDependencyDelete([name])) return;
      showConfirmation({
        title: t('auth_files.delete_title', { defaultValue: 'Delete File' }),
        message: `${t('auth_files.delete_confirm')} "${operationByName.get(name)?.display_name || name}" ?`,
        variant: 'danger',
        confirmText: t('common.confirm'),
        onConfirm: async () => {
          await performDelete([name], 'retain');
        },
      });
    },
    [openDependencyDelete, performDelete, showConfirmation, t, operationByName]
  );

  const batchDelete = useCallback(
    (names: string[]) => {
      const uniqueNames = uniqueFileNames(names);
      if (uniqueNames.length === 0) return;
      if (openDependencyDelete(uniqueNames)) return;

      const apiCount = uniqueNames.filter((name) => operationByName.get(name)?.config_ref).length;
      showConfirmation({
        title: t('auth_files.batch_delete_title'),
        message: apiCount
          ? t('credential_desk.delete_selected', { count: uniqueNames.length, api: apiCount })
          : t('auth_files.batch_delete_confirm', { count: uniqueNames.length }),
        variant: 'danger',
        confirmText: t('common.confirm'),
        onConfirm: async () => {
          await performDelete(uniqueNames, 'retain');
        },
      });
    },
    [openDependencyDelete, operationByName, performDelete, showConfirmation, t]
  );

  const all = useDeleteAll(targets, openDependencyDelete, feedback);

  return {
    deleting,
    dependencyDelete,
    handleDelete,
    batchDelete,
    closeDependencyDelete,
    confirmDependencyDelete,
    ...all,
  };
}
