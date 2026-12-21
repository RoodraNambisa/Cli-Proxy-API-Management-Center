import { create } from 'zustand';
import { historyStorageApi } from '@/services/api';
import type { StartupStatusSnapshot } from '@/types';
import { onConnectionChange } from './connectionLifecycle';

type StartupSupport = 'unknown' | 'supported' | 'unsupported';

interface StartupStatusState {
  connectionKey: string;
  snapshot: StartupStatusSnapshot | null;
  support: StartupSupport;
  loading: boolean;
  error: string;
  load: (connectionKey: string) => Promise<void>;
  reset: (expectedKey?: string) => void;
}

const getErrorStatus = (error: unknown): number | undefined =>
  error && typeof error === 'object' && typeof (error as { status?: unknown }).status === 'number'
    ? (error as { status: number }).status
    : undefined;

interface StartupRead {
  key: string;
  controller: AbortController;
  promise: Promise<void>;
}

const emptyStatus = {
  connectionKey: '',
  snapshot: null,
  support: 'unknown',
  loading: false,
  error: '',
} as const;

export const startupMutationsBlocked = (snapshot: StartupStatusSnapshot | null): boolean =>
  snapshot !== null &&
  (snapshot.status === 'initializing' || snapshot.status === 'failed' || !snapshot.ready);

export const useStartupStatusStore = create<StartupStatusState>((set, get) => {
  let inFlight: StartupRead | undefined;

  function load(connectionKey: string) {
    const previous = inFlight;
    if (previous?.key === connectionKey) return previous.promise;
    const controller = new AbortController();
    const finish = (result: Pick<StartupStatusState, 'snapshot' | 'support' | 'error'>) => {
      if (inFlight?.controller !== controller) return;
      inFlight = undefined;
      set({ ...result, loading: false });
    };
    const promise = historyStorageApi.getStartupStatus(controller.signal).then(
      (snapshot) => finish({ snapshot, support: 'supported', error: '' }),
      (error: unknown) => {
        if (getErrorStatus(error) === 404) {
          finish({ snapshot: null, support: 'unsupported', error: '' });
          return;
        }
        finish({
          snapshot: null,
          support: 'unknown',
          error: error instanceof Error ? error.message : 'startup',
        });
      }
    );
    // Subscribers may load or reset synchronously during either notification.
    inFlight = { key: connectionKey, controller, promise };
    set({
      ...(get().connectionKey !== connectionKey ? emptyStatus : {}),
      connectionKey,
      loading: true,
      error: '',
    });
    previous?.controller.abort();
    return promise;
  }

  function reset(expectedKey?: string) {
    if (expectedKey !== undefined && expectedKey !== get().connectionKey) return;
    const previous = inFlight;
    inFlight = undefined;
    set(emptyStatus);
    previous?.controller.abort();
  }

  return { ...emptyStatus, load, reset };
});

onConnectionChange(() => useStartupStatusStore.getState().reset());
