import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { apiClient } from '@/services/api/client';

// Reads (load, comparison, verification) replace earlier reads. A write keeps
// its own signal while it waits for the saved document to be read back.
export function useEditorRequests(key: string) {
  const [connection] = useState(() => apiClient.captureConnection());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const currentKey = useRef(key);
  const read = useRef<AbortController | null>(null);
  const write = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    currentKey.current = key;
    return () => {
      currentKey.current = '';
      read.current?.abort();
      write.current?.abort();
    };
  }, [key]);

  const requests = useMemo(
    () => ({
      connection,
      key,
      current(signal?: AbortSignal) {
        return currentKey.current === key && !signal?.aborted;
      },
      startRead() {
        read.current?.abort();
        read.current = new AbortController();
        return read.current.signal;
      },
      startWrite(mode: 'save' | 'key' = 'save') {
        // Immediate edits do not cancel one another. Sharing a signal lets
        // the next global save or unmount cancel all outstanding key edits.
        if (mode === 'save') write.current?.abort();
        if (!write.current || write.current.signal.aborted) write.current = new AbortController();
        return write.current.signal;
      },
      setLoading,
      setSaving,
    }),
    [connection, key]
  );
  return { requests, loading, saving };
}

export type EditorRequests = ReturnType<typeof useEditorRequests>['requests'];
