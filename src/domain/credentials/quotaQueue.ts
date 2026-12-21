export const QUOTA_CONCURRENCY = 4;

type Kind = 'usage' | 'credits' | 'reset';
type Pending = { controller: AbortController; identity: string };

// Owned by a single quota session. Reserve identity before queueing so
// replacement, removal or a reset can retire work before it is dispatched.
export class CredentialQuotaQueue {
  private readonly pending: Record<Kind, Map<string, Pending>> = {
    usage: new Map(),
    credits: new Map(),
    reset: new Map(),
  };
  private readonly waiting = new Set<() => void>();
  private running = 0;
  private closed = false;

  reconcile(identities: ReadonlyMap<string, string>) {
    for (const group of Object.values(this.pending)) {
      for (const [name, job] of group) {
        if (identities.get(name) !== job.identity) job.controller.abort();
      }
    }
  }

  close() {
    this.closed = true;
    for (const group of Object.values(this.pending)) {
      for (const job of group.values()) job.controller.abort();
    }
  }

  reserve(owner: Set<AbortController>, name: string, identity: string, kind: Kind) {
    if (this.closed || this.pending.reset.has(name)) return;
    if (kind === 'reset') {
      this.pending.usage.get(name)?.controller.abort();
      this.pending.credits.get(name)?.controller.abort();
    }
    const group = this.pending[kind];
    group.get(name)?.controller.abort();
    const controller = new AbortController();
    const { signal } = controller;
    group.set(name, { controller, identity });
    owner.add(controller);
    let cancel!: () => void;
    const cancelled = new Promise<undefined>((resolve) => {
      cancel = () => {
        finish();
        resolve(undefined);
      };
    });
    const finish = () => {
      signal.removeEventListener('abort', cancel);
      owner.delete(controller);
      if (group.get(name)?.controller === controller) group.delete(name);
    };
    signal.addEventListener('abort', cancel, { once: true });
    return {
      signal,
      // A slow transport keeps its slot in this session even after the UI
      // has stopped waiting for it.
      run: <T>(work: () => Promise<T>) =>
        Promise.race([this.withSlot(signal, work), cancelled]).finally(finish),
    };
  }

  private wait(signal: AbortSignal) {
    return new Promise<boolean>((resolve) => {
      const grant = () => {
        signal.removeEventListener('abort', cancel);
        this.waiting.delete(grant);
        resolve(true);
      };
      const cancel = () => {
        this.waiting.delete(grant);
        resolve(false);
      };
      this.waiting.add(grant);
      signal.addEventListener('abort', cancel, { once: true });
    });
  }

  private async withSlot<T>(signal: AbortSignal, work: () => Promise<T>) {
    if (signal.aborted || this.closed) return;
    if (this.running < QUOTA_CONCURRENCY) this.running++;
    else if (!(await this.wait(signal))) return;
    try {
      if (!signal.aborted && !this.closed) return await work();
    } finally {
      const next = this.waiting.values().next().value;
      if (next) next();
      else this.running--;
    }
  }
}
