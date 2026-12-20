import { useCallback, useRef, useState, type ChangeEvent } from 'react';
import { authFilesApi } from '@/services/api';
import { apiClient } from '@/services/api/client';
import type { AuthFileItem } from '@/types';
import { MAX_AUTH_FILE_SIZE } from '@/utils/constants';
import { downloadBlob } from '@/utils/download';
import { formatFileSize } from '@/utils/format';
import type { AuthFilesFeedback } from './useAuthFilesFeedback';
import type { AuthFileWrites } from './useAuthFilesList';
import { uniqueFileNames } from './useAuthFilesSelection';

const getArchiveDownloadErrorMeta = (
  err: unknown
): { status?: number; message: string; unsupported: boolean } => {
  const status =
    typeof err === 'object' && err && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : undefined;
  const message = err instanceof Error ? err.message : '';
  const normalizedMessage = message.trim().toLowerCase();
  const unsupported = status === 405 || (status === 404 && normalizedMessage !== 'file not found');

  return { status, message, unsupported };
};

type TransferScope = Pick<AuthFileWrites, 'loadFiles' | 'isCurrentScope'> & {
  isCurrentConnection: () => boolean;
};

// Lock before React renders the busy state. Only the originating scope can release it.
function useTransferLock(isCurrent: () => boolean) {
  const [pending, setPending] = useState<{ isCurrent: () => boolean }>();
  const lock = useRef<typeof pending>(undefined);
  const begin = useCallback(() => {
    if (!isCurrent() || lock.current?.isCurrent === isCurrent) return;
    const request = { isCurrent };
    lock.current = request;
    setPending(request);
    return () => {
      if (lock.current !== request || !isCurrent()) return;
      lock.current = undefined;
      setPending(undefined);
    };
  }, [isCurrent]);
  return [pending?.isCurrent === isCurrent, begin] as const;
}

function useAuthFilesUpload(
  { loadFiles, isCurrentConnection }: TransferScope,
  { t, showNotification, notifyFailure }: AuthFilesFeedback
) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, beginUpload] = useTransferLock(isCurrentConnection);
  const handleUploadClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      if (!isCurrentConnection()) return;
      const fileList = event.target.files;
      if (!fileList || fileList.length === 0) return;

      const filesToUpload = Array.from(fileList);
      const validFiles: File[] = [];
      const invalidFiles: string[] = [];
      const oversizedFiles: string[] = [];

      filesToUpload.forEach((file) => {
        if (!file.name.endsWith('.json')) {
          invalidFiles.push(file.name);
          return;
        }
        if (file.size > MAX_AUTH_FILE_SIZE) {
          oversizedFiles.push(file.name);
          return;
        }
        validFiles.push(file);
      });

      if (invalidFiles.length > 0) {
        showNotification(t('auth_files.upload_error_json'), 'error');
      }
      if (oversizedFiles.length > 0) {
        showNotification(
          t('auth_files.upload_error_size', { maxSize: formatFileSize(MAX_AUTH_FILE_SIZE) }),
          'error'
        );
      }

      if (validFiles.length === 0) {
        event.target.value = '';
        return;
      }

      const release = beginUpload();
      if (!release) return;
      try {
        const result = await authFilesApi.uploadFiles(validFiles);
        if (!isCurrentConnection()) return;
        const successCount = result.uploaded;

        if (successCount > 0) {
          const suffix = validFiles.length > 1 ? ` (${successCount}/${validFiles.length})` : '';
          showNotification(
            `${t('auth_files.upload_success')}${suffix}`,
            result.failed.length ? 'warning' : 'success'
          );
          void loadFiles({ background: true });
        }

        if (result.failed.length > 0) {
          const details = result.failed.map((item) => `${item.name}: ${item.error}`).join('; ');
          showNotification(`${t('notification.upload_failed')}: ${details}`, 'error');
        }
      } catch (err: unknown) {
        if (isCurrentConnection()) notifyFailure('notification.upload_failed', err, 'Unknown error');
      } finally {
        release();
        if (isCurrentConnection()) event.target.value = '';
      }
    },
    [beginUpload, isCurrentConnection, loadFiles, notifyFailure, showNotification, t]
  );

  return { fileInputRef, uploading, handleUploadClick, handleFileChange };
}

async function downloadFile(name: string, isCurrentScope: () => boolean) {
  const response = await apiClient.getRaw(`/auth-files/download?name=${encodeURIComponent(name)}`, {
    responseType: 'blob',
  });
  if (isCurrentScope()) downloadBlob({ filename: name, blob: new Blob([response.data]) });
}

export function useAuthFilesTransfers(
  scope: TransferScope,
  feedback: AuthFilesFeedback,
  operationByName: ReadonlyMap<string, AuthFileItem>
) {
  const { isCurrentConnection, isCurrentScope } = scope;
  const { t, showNotification, notifyFailure } = feedback;
  const upload = useAuthFilesUpload(scope, feedback);
  const [archiveDownloadingSelected, beginSelected] = useTransferLock(isCurrentScope);
  const [archiveDownloadingAll, beginAll] = useTransferLock(isCurrentConnection);

  const handleDownload = useCallback(
    async (name: string) => {
      if (!isCurrentScope()) return;
      try {
        await downloadFile(name, isCurrentScope);
        if (isCurrentScope()) showNotification(t('auth_files.download_success'), 'success');
      } catch (err) {
        if (isCurrentScope()) notifyFailure('notification.download_failed', err);
      }
    },
    [isCurrentScope, notifyFailure, showNotification, t]
  );

  const batchDownload = useCallback(
    async (names: string[]) => {
      const downloadable = Array.from(new Set(names)).filter(
        (name) => !operationByName.get(name)?.config_ref
      );
      if (!downloadable.length) return;
      let successCount = 0;
      let failCount = 0;

      for (const name of downloadable) {
        if (!isCurrentScope()) return;
        try {
          await downloadFile(name, isCurrentScope);
          successCount++;
        } catch {
          failCount++;
        }
      }
      if (!isCurrentScope()) return;
      if (failCount === 0) {
        showNotification(
          t('auth_files.batch_download_success', { count: successCount }),
          'success'
        );
      } else {
        showNotification(
          t('auth_files.batch_download_partial', { success: successCount, failed: failCount }),
          'warning'
        );
      }
    },
    [isCurrentScope, operationByName, showNotification, t]
  );

  const downloadArchive = useCallback(
    async (names?: string[]) => {
      const isCurrent = names ? isCurrentScope : isCurrentConnection;
      const release = names ? beginSelected() : beginAll();
      if (!release) return;
      try {
        const { blob, filename } = names
          ? await authFilesApi.downloadArchiveByNames(names)
          : await authFilesApi.downloadArchiveAll();
        if (!isCurrent()) return;
        downloadBlob({ filename, blob });
        showNotification(
          names
            ? t('auth_files.archive_download_selected_success', { count: names.length })
            : t('auth_files.archive_download_all_success'),
          'success'
        );
      } catch (err) {
        if (!isCurrent()) return;
        const { message, unsupported } = getArchiveDownloadErrorMeta(err);
        if (unsupported) {
          showNotification(t('auth_files.archive_download_unsupported'), 'warning');
        } else {
          showNotification(`${t('notification.download_failed')}: ${message}`, 'error');
        }
      } finally {
        release();
      }
    },
    [beginAll, beginSelected, isCurrentConnection, isCurrentScope, showNotification, t]
  );

  const batchArchiveDownload = useCallback(
    async (names: string[]) => {
      const downloadable = uniqueFileNames(names).filter(
        (name) => !operationByName.get(name)?.config_ref
      );
      if (downloadable.length) await downloadArchive(downloadable);
    },
    [downloadArchive, operationByName]
  );

  const downloadAllArchive = useCallback(() => downloadArchive(), [downloadArchive]);

  return {
    ...upload,
    handleDownload,
    batchDownload,
    batchArchiveDownload,
    downloadAllArchive,
    archiveDownloadingAll,
    archiveDownloadingSelected,
  };
}
