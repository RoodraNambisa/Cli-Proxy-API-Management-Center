import { useLayoutEffect, useMemo, useRef } from 'react';

type OperationScope = {
  identity: object;
  active?: AbortController;
};

// One owner per independent sequence of requests. A refresh can supersede a
// read. Submissions should use 'exclusive' to reject a second click.
export function useOperationSlot(session: AbortSignal, resource?: string) {
  const identity = useMemo(() => ({ session, resource }), [session, resource]);
  const mounted = useRef<OperationScope | null>(null);
  useLayoutEffect(() => {
    const scope: OperationScope = { identity };
    mounted.current = scope;
    const stop = () => scope.active?.abort();
    session.addEventListener('abort', stop, { once: true });
    return () => {
      mounted.current = null;
      session.removeEventListener('abort', stop);
      stop();
    };
  }, [session, identity]);

  return useMemo(
    () => ({
      // Results can retain this identity without keeping the session or resource alive.
      identity: Symbol(),
      begin(mode: 'replace' | 'exclusive' = 'replace') {
        const owner = mounted.current;
        if (
          !owner ||
          owner.identity !== identity ||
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
        if (!owner || owner.identity !== identity) return;
        const active = owner.active;
        owner.active = undefined;
        active?.abort();
      },
    }),
    [session, identity]
  );
}
