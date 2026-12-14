import { useLayoutEffect, useState } from 'react';
import { statusOf } from './api';
import { issue } from './useCapture';
import type { Message } from './messages';

export type Invalidate = (status: number) => void;
type Read<T> = (signal: AbortSignal) => Promise<T>;

type Result<T> = { data?: T; error?: Message };

export function readCapture<T>(
  read: Read<T>,
  invalidate: Invalidate,
  receive: (result: Result<T>) => void
) {
  const controller = new AbortController();
  const { signal } = controller;
  void read(signal).then(
    (data) => {
      if (!signal.aborted) receive({ data });
    },
    (error: unknown) => {
      if (signal.aborted) return;
      const status = statusOf(error);
      if ([401, 403, 404, 409, 410].includes(status)) invalidate(status);
      else receive({ error: issue(status) });
    }
  );
  return () => controller.abort();
}

// The request identity is checked during render as well as on resolution, so a
// previous send or page is never displayed under the new heading.
export function useRead<T>(read: Read<T> | null, invalidate: Invalidate, revision = 0) {
  const [result, setResult] = useState<Result<T> & { read: Read<T>; revision: number }>();
  useLayoutEffect(() => {
    if (!read) return;
    return readCapture(read, invalidate, (value) => setResult({ read, revision, ...value }));
  }, [read, invalidate, revision]);
  return result?.read === read && result.revision === revision ? result : undefined;
}
