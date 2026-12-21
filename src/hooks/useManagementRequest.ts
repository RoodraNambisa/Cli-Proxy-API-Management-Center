import { useLayoutEffect, useMemo, useRef } from 'react';
import { captureManagementSession } from '@/stores/connectionLifecycle';
import { useAuthStore } from '@/stores/useAuthStore';
import { managementConnectionKey } from '@/utils/managementConnectionKey';

type OperationScope = {
  key: string;
  current: () => boolean;
  active?: AbortController;
};

// One owner per independent sequence of requests. A refresh can supersede a
// read. Submissions should use 'exclusive' to reject a second click.
export function useManagementRequest() {
  const key = useAuthStore(managementConnectionKey);
  const status = useAuthStore((state) => state.connectionStatus);
  const mounted = useRef<OperationScope | null>(null);
  useLayoutEffect(() => {
    const { signal, current } = captureManagementSession();
    const scope: OperationScope = { key, current };
    mounted.current = scope;
    const stop = () => scope.active?.abort();
    signal.addEventListener('abort', stop, { once: true });
    return () => {
      mounted.current = null;
      signal.removeEventListener('abort', stop);
      stop();
    };
  }, [key, status]);

  return useMemo(
    () => ({
      begin(mode: 'replace' | 'exclusive' = 'replace') {
        const owner = mounted.current;
        if (
          !owner ||
          owner.key !== key ||
          !owner.current() ||
          (mode === 'exclusive' && owner.active)
        )
          return;
        const previous = owner.active;
        const operation = new AbortController();
        owner.active = operation;
        previous?.abort();
        const current = () =>
          owner.active === operation &&
          mounted.current === owner &&
          !operation.signal.aborted &&
          owner.current();
        return {
          signal: operation.signal,
          current,
          finish() {
            if (!current()) return false;
            owner.active = undefined;
            return true;
          },
        };
      },
      cancel() {
        const owner = mounted.current;
        if (!owner || owner.key !== key) return;
        const active = owner.active;
        owner.active = undefined;
        active?.abort();
      },
    }),
    [key]
  );
}
