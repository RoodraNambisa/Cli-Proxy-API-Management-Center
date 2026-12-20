import { useState, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNotificationStore, useUsageStatsStore } from '@/stores';
import { usageApi } from '@/services/api/usage';
import { downloadBlob } from '@/utils/download';
import { useUsageAction } from './useUsageAction';
import { errorMessage } from './useUsageRequest';
export function useUsageHistoryActions(loadUsage: () => Promise<void>, clearSummary: () => void) {
  const { t } = useTranslation();

  const beginAction = useUsageAction();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);

  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleExport = async () => {
    const action = beginAction();
    if (!action) return;
    setExporting(true);
    try {
      const data = await usageApi.exportUsage(action.request);
      if (!action.current()) return;
      const exportedAt =
        typeof data?.exported_at === 'string' ? new Date(data.exported_at) : new Date();
      const safeTimestamp = Number.isNaN(exportedAt.getTime())
        ? new Date().toISOString()
        : exportedAt.toISOString();
      const filename = `usage-export-${safeTimestamp.replace(/[:.]/g, '-')}.json`;
      downloadBlob({
        filename,
        blob: new Blob([JSON.stringify(data ?? {}, null, 2)], { type: 'application/json' }),
      });
      showNotification(t('usage_stats.export_success'), 'success');
    } catch (error: unknown) {
      if (!action.current()) return;
      const message = errorMessage(error);
      showNotification(
        `${t('notification.download_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
    } finally {
      setExporting(false);
    }
  };

  const handleImport = () => importInputRef.current?.click();

  const handleImportChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const action = beginAction();
    if (!action) return;
    setImporting(true);
    try {
      let payload: unknown;
      try {
        const text = await file.text();
        if (!action.current()) return;
        payload = JSON.parse(text);
      } catch {
        if (!action.current()) return;
        showNotification(t('usage_stats.import_invalid'), 'error');
        return;
      }
      if (!action.current()) return;
      const result = await usageApi.importUsage(payload, action.request);
      if (!action.current()) return;
      useUsageStatsStore.getState().invalidateUsageAuths();
      showNotification(
        t('usage_stats.import_success', {
          added: result?.added ?? 0,
          skipped: result?.skipped ?? 0,
          total: result?.total_requests ?? 0,
          failed: result?.failed_requests ?? 0,
        }),
        'success'
      );
      await loadUsage();
    } catch (error: unknown) {
      if (!action.current()) return;
      const message = errorMessage(error);
      showNotification(
        `${t('notification.upload_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
    } finally {
      setImporting(false);
    }
  };

  const handleClearUsage = useCallback(() => {
    const action = beginAction();
    if (!action) return;
    showConfirmation({
      title: t('usage_stats.clear_confirm_title'),
      message: t('usage_workspace.clear_confirm'),
      variant: 'danger',
      confirmText: t('usage_stats.clear_confirm_button'),
      onConfirm: async () => {
        if (!action.current()) return;
        setClearing(true);
        try {
          const result = await usageApi.clearUsage(action.request);
          if (!action.current()) return;
          useUsageStatsStore.getState().invalidateUsageAuths();
          clearSummary();
          await loadUsage();
          if (!action.current()) return;
          showNotification(
            t('usage_stats.clear_success', {
              total: result?.total_requests_before ?? 0,
              failed: result?.failed_requests_before ?? result?.failure_count_before ?? 0,
              tokens: result?.total_tokens_before ?? 0,
            }),
            'success'
          );
        } catch (error: unknown) {
          if (!action.current()) return;
          const message = errorMessage(error);
          showNotification(
            `${t('usage_stats.clear_failed')}${message ? `: ${message}` : ''}`,
            'error'
          );
        } finally {
          setClearing(false);
        }
      },
    });
  }, [beginAction, clearSummary, loadUsage, showConfirmation, showNotification, t]);

  return {
    handleExport,
    handleImport,
    handleImportChange,
    handleClearUsage,
    importInputRef,
    exporting,
    importing,
    clearing,
  };
}
