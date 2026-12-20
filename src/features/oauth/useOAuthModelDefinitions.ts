import { useState, useEffect, useMemo } from 'react';
import type { useTranslation } from 'react-i18next';
import type { useNotificationStore } from '@/stores';
import { authFilesApi } from '@/services/api';

type AuthFileModelItem = { id: string; display_name?: string; type?: string; owned_by?: string };

export function useOAuthModelDefinitions(
  resolvedProviderKey: string,
  unsupported: boolean,
  t: ReturnType<typeof useTranslation>['t'],
  showNotification: ReturnType<typeof useNotificationStore.getState>['showNotification']
) {
  const request = useMemo(
    () => ({ key: unsupported ? '' : resolvedProviderKey, t, showNotification }),
    [resolvedProviderKey, unsupported, t, showNotification]
  );
  const [result, setResult] = useState<{
    request: typeof request;
    modelsList: AuthFileModelItem[];
    modelsError: 'unsupported' | null;
  } | null>(null);
  useEffect(() => {
    if (!request.key) return;
    let cancelled = false;
    authFilesApi
      .getModelDefinitions(request.key)
      .then((modelsList) => {
        if (!cancelled) setResult({ request, modelsList, modelsError: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const missing =
          typeof err === 'object' && err !== null && 'status' in err && err.status === 404;
        if (!missing) {
          const errorMessage = err instanceof Error ? err.message : '';
          request.showNotification(
            `${request.t('notification.load_failed')}: ${errorMessage}`,
            'error'
          );
        }
        setResult({ request, modelsList: [], modelsError: missing ? 'unsupported' : null });
      });
    return () => {
      cancelled = true;
    };
  }, [request]);
  if (result?.request === request)
    return { modelsList: result.modelsList, modelsError: result.modelsError, modelsLoading: false };
  return { modelsList: [], modelsError: null, modelsLoading: Boolean(request.key) };
}
