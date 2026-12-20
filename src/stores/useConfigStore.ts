import { create } from 'zustand';
import type { Config } from '@/types';
import type { RawConfigSection } from '@/types/config';
import { configApi } from '@/services/api/config';
import { staleConnectionError } from '@/services/api/serverIdentity';
import { configSections, sectionValue, withSection } from './configSections';
import { CACHE_EXPIRY_MS } from '@/utils/constants';

interface ConfigCache {
  data: unknown;
  timestamp: number;
}

interface ConfigState {
  config: Config | null;
  cache: Map<string, ConfigCache>;
  loading: boolean;
  error: string | null;

  fetchConfig: {
    (section?: undefined, forceRefresh?: boolean): Promise<Config>;
    (section: RawConfigSection, forceRefresh?: boolean): Promise<unknown>;
  };
  updateConfigValue: (section: RawConfigSection, value: unknown) => void;
  clearCache: (section?: RawConfigSection) => void;
  isCacheValid: (section?: RawConfigSection) => boolean;
}

const fullKey = '__full__';
function snapshotCache(config: Config) {
  const cache = new Map<string, ConfigCache>();
  const timestamp = Date.now();
  cache.set(fullKey, { data: config, timestamp });
  for (const key of configSections) {
    const data = sectionValue(config, key);
    if (data !== undefined) cache.set(key, { data, timestamp });
  }
  return cache;
}

type Read = { controller: AbortController; promise: Promise<Config> };

export const useConfigStore = create<ConfigState>((set, get) => {
  let pending: Read | null = null;
  let session = 0;

  function invalidate(section?: RawConfigSection, update?: (config: Config | null) => Config) {
    // Retire reads before notifying any subscriber. A new caller may read
    // again synchronously and must not join the previous request.
    const previous = pending;
    pending = null;
    if (!section) session++;
    set((state) => {
      const cache = section ? new Map(state.cache) : new Map<string, ConfigCache>();
      if (section) {
        cache.delete(section);
        cache.delete(fullKey);
      }
      return {
        config: section ? (update ? update(state.config) : state.config) : null,
        cache,
        loading: false,
        error: null,
      };
    });
    previous?.controller.abort();
  }

  function readConfig() {
    if (pending) return pending.promise;
    const controller = new AbortController();
    const generation = session;
    const current = () => pending?.controller === controller;
    const newer = () => {
      const config = get().config;
      if (session !== generation || !config) throw staleConnectionError();
      return config;
    };
    // Every caller awaits the guarded result, including section readers that
    // joined the same GET. Never forward a retired response to its caller.
    const promise = configApi.getConfig(controller.signal).then(
      (data) => {
        if (!current()) return newer();
        pending = null;
        set({ config: data, cache: snapshotCache(data), loading: false, error: null });
        return newer();
      },
      (err: unknown) => {
        if (!current()) return newer();
        pending = null;
        const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
        set({ error: message || 'Failed to fetch config', loading: false });
        throw err;
      }
    );
    pending = { controller, promise };
    set({ loading: true, error: null });
    return promise;
  }

  async function fetchConfig(section?: undefined, forceRefresh?: boolean): Promise<Config>;
  async function fetchConfig(section: RawConfigSection, forceRefresh?: boolean): Promise<unknown>;
  async function fetchConfig(section?: RawConfigSection, forceRefresh = false) {
    const { cache, isCacheValid } = get();
    if (!forceRefresh) {
      if (isCacheValid(section)) return cache.get(section ?? fullKey)?.data;
      // A missing key in a valid full snapshot is authoritative.
      if (section && isCacheValid()) return undefined;
    }
    const generation = session;
    const data = await readConfig();
    if (session !== generation) throw staleConnectionError();
    return section ? sectionValue(data, section) : data;
  }

  return {
    config: null,
    cache: new Map(),
    loading: false,
    error: null,
    fetchConfig,
    updateConfigValue: (section, value) =>
      invalidate(section, (config) => withSection(config, section, value)),
    clearCache: (section) => invalidate(section),
    isCacheValid: (section) => {
      const cached = get().cache.get(section ?? fullKey);
      return !!cached && Date.now() - cached.timestamp < CACHE_EXPIRY_MS;
    },
  };
});
