import { useLayoutEffect, useMemo, useRef } from 'react';
import { managementSessionSignal } from '@/stores/connectionLifecycle';
import { useAuthStore } from '@/stores/useAuthStore';

type OperationScope = {
  session: AbortSignal;
  active?: AbortController;
};

// One owner per independent sequence of requests. A refresh can supersede a
// read. Submissions should use 'exclusive' to reject a second click.
export function useManagementRequest() {
  const session = useAuthStore(managementSessionSignal);
  const mounted = useRef<OperationScope | null>(null);
  useLayoutEffect(() => {
    const scope: OperationScope = { session };
    mounted.current = scope;
    const stop = () => scope.active?.abort();
    session.addEventListener('abort', stop, { once: true });
    return () => {
      mounted.current = null;
      session.removeEventListener('abort', stop);
      stop();
    };
  }, [session]);

  return useMemo(
    () => ({
      begin(mode: 'replace' | 'exclusive' = 'replace') {
        const owner = mounted.current;
        if (
          !owner ||
          owner.session !== session ||
          session.aborted ||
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
          !session.aborted;
        if (!current()) return;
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
        if (!owner || owner.session !== session) return;
        const active = owner.active;
        owner.active = undefined;
        active?.abort();
      },
    }),
    [session]
  );
}
