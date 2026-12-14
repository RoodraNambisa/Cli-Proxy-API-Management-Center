// Some environments expose AbortController without AbortSignal.throwIfAborted.
export function assertNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
}

// A request belongs both to its caller and to the active login. Keep the
// listeners scoped to the operation on browsers without AbortSignal.any.
export async function withRequestSignal<T>(
  first: AbortSignal,
  second: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  if (!second || first === second) return run(first);
  if (typeof AbortSignal.any === 'function') return run(AbortSignal.any([first, second]));
  if (first.aborted) return run(first);
  if (second.aborted) return run(second);

  const controller = new AbortController();
  const abort = () => controller.abort(first.aborted ? first.reason : second.reason);
  first.addEventListener('abort', abort, { once: true });
  second.addEventListener('abort', abort, { once: true });
  try {
    return await run(controller.signal);
  } finally {
    first.removeEventListener('abort', abort);
    second.removeEventListener('abort', abort);
  }
}
