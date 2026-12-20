import { assertNotAborted } from '@/services/api/requestSignal';
import { create } from 'zustand';
import { modelsApi } from '@/services/api/models';
import { CACHE_EXPIRY_MS } from '@/utils/constants';
import type { ModelInfo } from '@/utils/models';
import { useAuthStore } from './useAuthStore';
import { onConnectionChange } from './connectionLifecycle';

interface ModelsCache {
  data: ModelInfo[];
  timestamp: number;
  apiBase: string;
}

interface ModelsState {
  models: ModelInfo[];
  loading: boolean;
  error: string | null;
  cache: ModelsCache | null;

  fetchAvailableModels: (forceRefresh?: boolean, signal?: AbortSignal) => Promise<ModelInfo[]>;
  fetchModels: (
    apiBase: string,
    apiKey?: string,
    forceRefresh?: boolean,
    signal?: AbortSignal
  ) => Promise<ModelInfo[]>;
  clearCache: () => void;
  isCacheValid: (apiBase: string, apiKey?: string) => boolean;
}

// A public /v1/models read must never match the management directory, even with no key.
const directory = Symbol('available-models');
type Access = string | typeof directory;

export function captureModelConnection() {
  const { apiBase, managementAccessPath, connectionGeneration, managementKey, connectionStatus } =
    useAuthStore.getState();
  const current = () => {
    const auth = useAuthStore.getState();
    return (
      !auth.serverIdMismatch &&
      apiBase === auth.apiBase &&
      connectionStatus === auth.connectionStatus &&
      managementAccessPath === auth.managementAccessPath &&
      connectionGeneration === auth.connectionGeneration &&
      managementKey === auth.managementKey
    );
  };
  return { apiBase, current };
}

interface PendingRead {
  controller: AbortController;
  promise: Promise<ModelInfo[]>;
  readers: number;
}

export const useModelsStore = create<ModelsState>((set, get) => {
  // Keep the credentials used for comparison out of observable state and error messages.
  let matches: ((base: string, access: Access) => boolean) | undefined;
  let pending: PendingRead | undefined;

  const clearCache = () => {
    pending?.controller.abort();
    pending = undefined;
    matches = undefined;
    set({ cache: null, models: [], error: null, loading: false });
  };

  const join = (read: PendingRead, signal?: AbortSignal) => {
    read.readers++;
    if (!signal) return read.promise;
    return new Promise<ModelInfo[]>((resolve, reject) => {
      const cancel = () => {
        reject(signal.reason);
        if (--read.readers === 0 && pending === read) clearCache();
      };
      signal.addEventListener('abort', cancel, { once: true });
      read.promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
    });
  };

  const valid = (apiBase: string, access: Access) => {
    const { cache } = get();
    return Boolean(
      cache && matches?.(apiBase, access) && Date.now() - cache.timestamp < CACHE_EXPIRY_MS
    );
  };

  const load = async (apiBase: string, access: Access, force = false, signal?: AbortSignal) => {
    assertNotAborted(signal);
    if (!force) {
      if (pending && matches?.(apiBase, access)) return join(pending, signal);
      const { cache } = get();
      if (cache && valid(apiBase, access)) return cache.data;
    }

    pending?.controller.abort();
    const controller = new AbortController();
    const { current } = captureModelConnection();
    matches = (base, next) => apiBase === base && access === next && current();
    set({ loading: true, error: null, models: [], cache: null });

    const request = async () => {
      try {
        const list = await (access === directory
          ? modelsApi.fetchAvailableModels(controller.signal)
          : modelsApi.fetchModels(apiBase, access || undefined, {}, controller.signal));
        assertNotAborted(controller.signal);
        if (!current()) throw new Error('Connection changed');
        set({
          models: list,
          loading: false,
          // In-flight readers may share an empty answer. The next visit
          // should see newly enabled credentials immediately.
          cache: list.length ? { data: list, timestamp: Date.now(), apiBase } : null,
        });
        return list;
      } catch (error) {
        if (!controller.signal.aborted) set({ error: 'Failed to fetch models', loading: false });
        throw error;
      } finally {
        if (pending?.controller === controller) pending = undefined;
      }
    };
    pending = { controller, promise: request(), readers: 0 };
    return join(pending, signal);
  };

  return {
    models: [],
    loading: false,
    error: null,
    cache: null,
    fetchAvailableModels: (force, signal) =>
      load(useAuthStore.getState().apiBase, directory, force, signal),
    fetchModels: (apiBase, apiKey, force, signal) =>
      load(apiBase, apiKey?.trim() || '', force, signal),
    isCacheValid: (apiBase, apiKey) => valid(apiBase, apiKey?.trim() || ''),
    clearCache,
  };
});

onConnectionChange(() => useModelsStore.getState().clearCache());
