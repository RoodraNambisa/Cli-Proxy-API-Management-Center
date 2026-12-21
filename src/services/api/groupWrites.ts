import { assertNotAborted, withRequestSignal } from './requestSignal';

// A document rewrite waits for immediate updates in its own login. A stale
// network request may finish later without holding up another editor.
class PendingWrites {
  private active = 0;
  private readonly readers = new Set<() => void>();

  async run<T>(start: () => Promise<T>): Promise<T> {
    this.active++;
    try {
      return await start();
    } finally {
      if (--this.active === 0) {
        for (const ready of this.readers) ready();
        this.readers.clear();
      }
    }
  }

  async settle(signal: AbortSignal) {
    assertNotAborted(signal);
    while (this.active) {
      await new Promise<void>((resolve) => {
        const ready = () => {
          signal.removeEventListener('abort', ready);
          this.readers.delete(ready);
          resolve();
        };
        this.readers.add(ready);
        signal.addEventListener('abort', ready, { once: true });
      });
      assertNotAborted(signal);
    }
  }
}

const sessions = new WeakMap<AbortSignal, PendingWrites>();

export async function runGroupWrite<T>(owner: AbortSignal, start: () => Promise<T>) {
  assertNotAborted(owner);
  const edits = sessions.get(owner) ?? new PendingWrites();
  sessions.set(owner, edits);
  return edits.run(start);
}

export async function waitForGroupWrites(owner: AbortSignal, reader?: AbortSignal) {
  assertNotAborted(owner);
  assertNotAborted(reader);
  const pending = sessions.get(owner);
  if (!pending) return;
  await withRequestSignal(owner, reader, (signal) => pending.settle(signal));
}
