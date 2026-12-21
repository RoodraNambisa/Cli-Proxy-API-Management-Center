import type { AuthFileItem } from '@/types';
import { credentialChanged } from '../credentialChange';
import { useCallback, useState } from 'react';
import { authFilesApi } from '@/services/api';
import type { AuthFileWrites } from './useAuthFilesList';
import type { AuthFilesFeedback } from './useAuthFilesFeedback';
import { uniqueFileNames } from './useAuthFilesSelection';

const COOLDOWN_MISSING_PREVIEW_LIMIT = 5;

const formatMissingCooldownTargets = (missing: string[]): string => {
  const normalized = Array.from(new Set(missing.map((item) => item.trim()).filter(Boolean)));
  if (normalized.length <= COOLDOWN_MISSING_PREVIEW_LIMIT) {
    return normalized.join(', ');
  }
  return `${normalized.slice(0, COOLDOWN_MISSING_PREVIEW_LIMIT).join(', ')}...`;
};

export function useAuthFilesCooldowns(
  refresh: () => Promise<void>,
  deselectAll: () => void,
  { isCurrentScope, canReportWrite }: Pick<AuthFileWrites, 'isCurrentScope' | 'canReportWrite'>,
  { t, showConfirmation, showNotification }: AuthFilesFeedback,
  operationByName: ReadonlyMap<string, AuthFileItem>
) {
  const [clearingAllCooldowns, setClearingAllCooldowns] = useState(false);
  const [clearingSelectedCooldowns, setClearingSelectedCooldowns] = useState(false);

  const clearAllCooldowns = useCallback(() => {
    if (!isCurrentScope() || clearingAllCooldowns) return;

    showConfirmation({
      title: t('auth_files.clear_cooldowns_all_title'),
      message: t('auth_files.clear_cooldowns_all_confirm'),
      variant: 'primary',
      confirmText: t('auth_files.clear_cooldowns_all_button'),
      onConfirm: async () => {
        if (!isCurrentScope()) return;
        setClearingAllCooldowns(true);
        try {
          const result = await authFilesApi.clearAllCooldowns();
          if (!canReportWrite()) return;
          await refresh();
          if (!canReportWrite()) return;
          showNotification(
            t('auth_files.clear_cooldowns_all_success', {
              total: result.total,
              updated: result.updated,
            }),
            'success'
          );
        } catch (err: unknown) {
          if (!canReportWrite()) return;
          const message = err instanceof Error ? err.message : '';
          showNotification(t('auth_files.clear_cooldowns_failed', { message }), 'error');
        } finally {
          setClearingAllCooldowns(false);
        }
      },
    });
  }, [
    canReportWrite,
    clearingAllCooldowns,
    isCurrentScope,
    refresh,
    showConfirmation,
    showNotification,
    t,
  ]);

  const clearSelectedCooldowns = useCallback(
    (names: string[]) => {
      if (!isCurrentScope() || clearingSelectedCooldowns) return;

      const uniqueNames = uniqueFileNames(names);
      if (uniqueNames.length === 0) {
        showNotification(t('auth_files.clear_cooldowns_selected_empty'), 'info');
        return;
      }

      const items = uniqueNames.map((name) => ({
        name,
        credential_revision: operationByName.get(name)?.credential_revision,
      }));
      const versioned = items.some((item) => item.credential_revision !== undefined);
      if (
        versioned &&
        items.some(
          (item) =>
            item.credential_revision === undefined && !operationByName.get(item.name)?.config_ref
        )
      ) {
        showNotification(t('credential_desk.edit_changed'), 'warning');
        return;
      }
      showConfirmation({
        title: t('auth_files.clear_cooldowns_selected_title'),
        message: t('auth_files.clear_cooldowns_selected_confirm', { count: uniqueNames.length }),
        variant: 'primary',
        confirmText: t('auth_files.clear_cooldowns_selected_button'),
        onConfirm: async () => {
          if (!isCurrentScope()) return;
          setClearingSelectedCooldowns(true);
          try {
            const result = await authFilesApi.clearSelectedCooldowns(
              versioned ? { items } : { names: uniqueNames }
            );
            if (!canReportWrite()) return;
            await refresh();
            if (!canReportWrite()) return;
            if (result.missing.length > 0) {
              showNotification(
                t('auth_files.clear_cooldowns_selected_success_with_missing', {
                  matched: result.matched,
                  updated: result.updated,
                  missing: formatMissingCooldownTargets(result.missing),
                }),
                'warning'
              );
            } else {
              showNotification(
                t('auth_files.clear_cooldowns_selected_success', {
                  matched: result.matched,
                  updated: result.updated,
                }),
                'success'
              );
            }
            if (isCurrentScope()) deselectAll();
          } catch (err: unknown) {
            if (!canReportWrite()) return;
            if (credentialChanged(err)) {
              showNotification(t('credential_desk.edit_changed'), 'warning');
              return;
            }
            const message = err instanceof Error ? err.message : '';
            showNotification(t('auth_files.clear_cooldowns_failed', { message }), 'error');
          } finally {
            setClearingSelectedCooldowns(false);
          }
        },
      });
    },
    [
      canReportWrite,
      clearingSelectedCooldowns,
      operationByName,
      deselectAll,
      isCurrentScope,
      refresh,
      showConfirmation,
      showNotification,
      t,
    ]
  );

  return {
    clearingAllCooldowns,
    clearingSelectedCooldowns,
    clearAllCooldowns,
    clearSelectedCooldowns,
  };
}
