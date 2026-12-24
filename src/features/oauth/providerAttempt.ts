import type { OAuthProvider } from '@/types/oauth';

const POLL_MS = 3000;

// Each row owns one login and its timers. Clearing a timer does not stop an
// already pending read, so both the timer and its signal belong to this attempt.
export class ProviderAttempt {
  readonly provider: OAuthProvider;
  state?: string;
  cancelling = false;
  settled = false;
  callback: 'idle' | 'submitting' | 'accepted' = 'idle';
  expiresAt?: number;
  private polling?: AbortController;
  private reset?: number;

  constructor(provider: OAuthProvider, readonly requireKnown = false) {
    this.provider = provider;
  }

  watch(read: (signal: AbortSignal) => Promise<void>, countdown: (remaining: number) => void) {
    this.pause();
    const controller = new AbortController();
    this.polling = controller;
    const { signal } = controller;
    let reading = false;
    const timer = window.setInterval(async () => {
      if (reading || signal.aborted) return;
      reading = true;
      try {
        await read(signal);
      } finally {
        reading = false;
      }
    }, POLL_MS);
    const deadline = this.expiresAt;
    let clock: number | undefined;
    signal.addEventListener(
      'abort',
      () => {
        window.clearInterval(timer);
        window.clearInterval(clock);
      },
      { once: true }
    );
    if (deadline !== undefined) {
      const tick = () => {
        if (!signal.aborted) countdown(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
      };
      clock = window.setInterval(tick, 1000);
      tick();
    }
  }

  pause() {
    this.polling?.abort();
    this.polling = undefined;
  }

  showSuccess(reset: () => void) {
    this.dispose();
    this.reset = window.setTimeout(reset, 5000);
  }

  dispose() {
    this.settled = true;
    this.pause();
    window.clearTimeout(this.reset);
    this.reset = undefined;
    this.state = undefined;
  }
}
