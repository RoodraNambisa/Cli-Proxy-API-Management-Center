import { useEffect, useRef, useState } from 'react';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import { browserRegionApi } from '@/services/api/browserRegion';
import type { BrowserRegionConfig, BrowserRegionPreview } from '@/domain/chatgptWeb/browserRegion';

type Params = {
  connection: ApiClientConnectionSnapshot;
  enabled: boolean;
  baseline: BrowserRegionConfig | null;
  readOnly: boolean;
  reportError: (error: unknown) => void;
  clearError: () => void;
};

export function useBrowserRegionPreview({
  connection,
  enabled,
  baseline,
  readOnly,
  reportError,
  clearError,
}: Params) {
  const [selection, setSelection] = useState({ connection, index: '' });
  const authIndex = selection.connection === connection ? selection.index : '';
  if (selection.connection !== connection) setSelection({ connection, index: '' });
  const [preview, setPreview] = useState<BrowserRegionPreview | null>(null);
  const [pollStopped, setPollStopped] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    setRefreshing(false);
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [enabled, connection, authIndex]);
  useEffect(() => {
    setPreview(null);
    setPollStopped(false);
    if (!enabled || !authIndex || refreshing) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let remaining = 60;
    const read = async () => {
      try {
        const value = await browserRegionApi.preview(connection, authIndex, abort.signal);
        if (abort.signal.aborted) return;
        setPreview(value);
        if (value.refresh_state === 'queued' || value.refresh_state === 'running') {
          if (--remaining > 0) timer = setTimeout(() => void read(), 1000);
          else setPollStopped(true);
        }
      } catch (err) {
        if (!abort.signal.aborted) reportError(err);
      }
    };
    void read();
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [authIndex, baseline, connection, enabled, refreshing, reportError]);

  const refresh = async () => {
    if (!enabled || readOnly || !authIndex || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setRefreshing(true);
    clearError();
    try {
      await browserRegionApi.refresh(connection, authIndex, request.signal);
    } catch (error) {
      if (!request.signal.aborted) reportError(error);
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setRefreshing(false);
      }
    }
  };
  return {
    preview: enabled ? preview : null,
    authIndex,
    refreshing,
    refresh,
    pollStopped,
    setAuthIndex: (index: string) => {
      if (authIndex === index) return;
      setSelection({ connection, index });
      setPreview(null);
      clearError();
    },
  };
}
