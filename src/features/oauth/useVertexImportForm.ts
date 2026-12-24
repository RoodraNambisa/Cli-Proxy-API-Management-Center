import { useState, useRef, type ChangeEvent } from 'react';
import { useOperationSlot } from '@/hooks/useOperationSlot';
import { vertexApi, type VertexImportResponse } from '@/services/api/vertex';
import {
  getErrorMessage,
  type Feedback,
  type VertexImportFields,
  type VertexImportResult,
} from './oauthFlow';
export function useVertexImportForm({ t, showNotification }: Feedback, signal: AbortSignal) {
  const requests = useOperationSlot(signal);
  const [vertexState, setVertexState] = useState<VertexImportFields & { file?: File }>({
    fileName: '',
    location: '',
    loading: false,
  });
  const vertexFileInputRef = useRef<HTMLInputElement | null>(null);
  const handleVertexFilePick = () => {
    vertexFileInputRef.current?.click();
  };

  const handleVertexFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.name.endsWith('.json')) {
      showNotification(t('vertex_import.file_required'), 'warning');
      event.target.value = '';
      return;
    }
    setVertexState((prev) => ({
      ...prev,
      file,
      fileName: file.name,
      error: undefined,
      result: undefined,
    }));
    event.target.value = '';
  };

  const handleVertexImport = async () => {
    if (!vertexState.file) {
      const message = t('vertex_import.file_required');
      setVertexState((prev) => ({ ...prev, error: message }));
      showNotification(message, 'warning');
      return;
    }
    const operation = requests.begin('exclusive');
    if (!operation) return;
    const location = vertexState.location.trim();
    setVertexState((prev) => ({ ...prev, loading: true, error: undefined, result: undefined }));
    try {
      const res: VertexImportResponse = await vertexApi.importCredential(
        vertexState.file,
        location || undefined,
        operation.signal
      );
      if (!operation.current()) return;
      const result: VertexImportResult = {
        projectId: res.project_id,
        email: res.email,
        location: res.location,
        authFile: res['auth-file'] ?? res.auth_file,
      };
      setVertexState((prev) => ({
        ...prev,
        file: undefined,
        fileName: '',
        loading: false,
        result,
      }));
      showNotification(t('vertex_import.success'), 'success');
    } catch (err: unknown) {
      if (!operation.current()) return;
      const message = getErrorMessage(err);
      setVertexState((prev) => ({
        ...prev,
        loading: false,
        error: message || t('notification.upload_failed'),
      }));
      const notification = message
        ? `${t('notification.upload_failed')}: ${message}`
        : t('notification.upload_failed');
      showNotification(notification, 'error');
    } finally {
      operation.finish();
    }
  };

  const handleLocationChange = (e: ChangeEvent<HTMLInputElement>) => {
    setVertexState((prev) => ({
      ...prev,
      location: e.target.value,
    }));
  };

  const { fileName, location, loading, error, result } = vertexState;
  return {
    vertexState: { fileName, location, loading, error, result },
    handleLocationChange,
    vertexFileInputRef,
    handleVertexFilePick,
    handleVertexFileChange,
    handleVertexImport,
  };
}
