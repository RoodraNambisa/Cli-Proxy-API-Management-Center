/**
 * Quota cache that survives route switches.
 */

import { create } from 'zustand';
import { credentialIdentity as quotaIdentity } from '@/utils/credentialIdentity';
import { useAuthStore } from './useAuthStore';
import type {
  AntigravityQuotaState,
  AuthFileItem,
  ClaudeQuotaState,
  CodexQuotaState,
  GoogleUltraQuotaState,
  KimiQuotaState,
  XaiQuotaState,
} from '@/types';

type QuotaUpdater<T> = T | ((prev: T) => T);

export { quotaIdentity };

interface QuotaStoreState {
  generation: number;
  identities: ReadonlyMap<string, string>;
  reconcileFiles: (files: readonly AuthFileItem[]) => void;
  bindQuotaFiles: (files: readonly AuthFileItem[]) => (file: AuthFileItem) => boolean;
  antigravityQuota: Record<string, AntigravityQuotaState>;
  claudeQuota: Record<string, ClaudeQuotaState>;
  codexQuota: Record<string, CodexQuotaState>;
  googleUltraQuota: Record<string, GoogleUltraQuotaState>;
  kimiQuota: Record<string, KimiQuotaState>;
  xaiQuota: Record<string, XaiQuotaState>;
  setAntigravityQuota: (updater: QuotaUpdater<Record<string, AntigravityQuotaState>>) => void;
  setClaudeQuota: (updater: QuotaUpdater<Record<string, ClaudeQuotaState>>) => void;
  setCodexQuota: (updater: QuotaUpdater<Record<string, CodexQuotaState>>) => void;
  setGoogleUltraQuota: (updater: QuotaUpdater<Record<string, GoogleUltraQuotaState>>) => void;
  setKimiQuota: (updater: QuotaUpdater<Record<string, KimiQuotaState>>) => void;
  setXaiQuota: (updater: QuotaUpdater<Record<string, XaiQuotaState>>) => void;
  clearQuotaCache: () => void;
}

const resolveUpdater = <T>(updater: QuotaUpdater<T>, prev: T): T => {
  if (typeof updater === 'function') {
    return (updater as (value: T) => T)(prev);
  }
  return updater;
};

export const useQuotaStore = create<QuotaStoreState>((set, get) => {
  // A setter retained by an old request must never populate the next connection.
  const session = (generation: number): QuotaStoreState => {
    const update = (apply: (state: QuotaStoreState) => Partial<QuotaStoreState>) =>
      set((state) => (state.generation === generation ? apply(state) : state));

    // Only the complete quota catalog may evict credentials absent from a page.
    const reconcile = (files: readonly AuthFileItem[], partial: boolean) =>
      update((state) => {
        const incoming = new Map(files.map((file) => [file.name, quotaIdentity(file)]));
        const unchanged = (name: string) =>
          incoming.has(name) ? incoming.get(name) === state.identities.get(name) : partial;
        if (partial && [...incoming.keys()].every(unchanged)) return state;
        const keep = <T>(cache: Record<string, T>) =>
          Object.fromEntries(Object.entries(cache).filter(([name]) => unchanged(name)));
        return {
          identities: partial ? new Map([...state.identities, ...incoming]) : incoming,
          antigravityQuota: keep(state.antigravityQuota),
          claudeQuota: keep(state.claudeQuota),
          codexQuota: keep(state.codexQuota),
          googleUltraQuota: keep(state.googleUltraQuota),
          kimiQuota: keep(state.kimiQuota),
          xaiQuota: keep(state.xaiQuota),
        };
      });

    return {
      generation,
      identities: new Map(),
      antigravityQuota: {},
      claudeQuota: {},
      codexQuota: {},
      googleUltraQuota: {},
      kimiQuota: {},
      xaiQuota: {},
      setAntigravityQuota: (updater) =>
        update((state) => ({ antigravityQuota: resolveUpdater(updater, state.antigravityQuota) })),
      setClaudeQuota: (updater) =>
        update((state) => ({ claudeQuota: resolveUpdater(updater, state.claudeQuota) })),
      setCodexQuota: (updater) =>
        update((state) => ({ codexQuota: resolveUpdater(updater, state.codexQuota) })),
      setGoogleUltraQuota: (updater) =>
        update((state) => ({ googleUltraQuota: resolveUpdater(updater, state.googleUltraQuota) })),
      setKimiQuota: (updater) =>
        update((state) => ({ kimiQuota: resolveUpdater(updater, state.kimiQuota) })),
      setXaiQuota: (updater) =>
        update((state) => ({ xaiQuota: resolveUpdater(updater, state.xaiQuota) })),
      reconcileFiles: (files) => reconcile(files, false),
      bindQuotaFiles: (files) => {
        reconcile(files, true);
        return (file) => {
          const state = get();
          return (
            state.generation === generation &&
            state.identities.get(file.name) === quotaIdentity(file)
          );
        };
      },
      clearQuotaCache: () => set((state) => session(state.generation + 1)),
    };
  };
  return session(0);
});

useAuthStore.subscribe((state, previous) => {
  if (
    state.apiBase !== previous.apiBase ||
    state.managementAccessPath !== previous.managementAccessPath ||
    state.managementKey !== previous.managementKey ||
    state.connectionGeneration !== previous.connectionGeneration ||
    state.isAuthenticated !== previous.isAuthenticated ||
    state.connectionStatus !== previous.connectionStatus
  ) {
    useQuotaStore.getState().clearQuotaCache();
  }
});
