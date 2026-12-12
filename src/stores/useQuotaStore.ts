/**
 * Quota cache that survives route switches.
 */

import { create } from 'zustand';
import { useAuthStore } from './useAuthStore';
import type {
  AntigravityQuotaState,
  AuthFileItem,
  ClaudeQuotaState,
  CodexQuotaState,
  KimiQuotaState,
  XaiQuotaState,
} from '@/types';

type QuotaUpdater<T> = T | ((prev: T) => T);

export const quotaIdentity = (file: AuthFileItem) =>
  JSON.stringify([
    file.name,
    file.provider ?? file.type,
    String(file.auth_index ?? file.authIndex ?? '').trim(),
    file.credential_id ?? file.id,
    file.chatgpt_account_id,
  ]);

interface QuotaStoreState {
  generation: number;
  identities: ReadonlyMap<string, string>;
  reconcileFiles: (files: AuthFileItem[]) => void;
  antigravityQuota: Record<string, AntigravityQuotaState>;
  claudeQuota: Record<string, ClaudeQuotaState>;
  codexQuota: Record<string, CodexQuotaState>;
  kimiQuota: Record<string, KimiQuotaState>;
  xaiQuota: Record<string, XaiQuotaState>;
  setAntigravityQuota: (updater: QuotaUpdater<Record<string, AntigravityQuotaState>>) => void;
  setClaudeQuota: (updater: QuotaUpdater<Record<string, ClaudeQuotaState>>) => void;
  setCodexQuota: (updater: QuotaUpdater<Record<string, CodexQuotaState>>) => void;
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

export const useQuotaStore = create<QuotaStoreState>((set) => {
  // A setter retained by an old request must never populate the next connection.
  const session = (generation: number): QuotaStoreState => {
    const update = (apply: (state: QuotaStoreState) => Partial<QuotaStoreState>) =>
      set((state) => (state.generation === generation ? apply(state) : state));

    return {
      generation,
      identities: new Map(),
      antigravityQuota: {},
      claudeQuota: {},
      codexQuota: {},
      kimiQuota: {},
      xaiQuota: {},
      setAntigravityQuota: (updater) =>
        update((state) => ({ antigravityQuota: resolveUpdater(updater, state.antigravityQuota) })),
      setClaudeQuota: (updater) =>
        update((state) => ({ claudeQuota: resolveUpdater(updater, state.claudeQuota) })),
      setCodexQuota: (updater) =>
        update((state) => ({ codexQuota: resolveUpdater(updater, state.codexQuota) })),
      setKimiQuota: (updater) =>
        update((state) => ({ kimiQuota: resolveUpdater(updater, state.kimiQuota) })),
      setXaiQuota: (updater) =>
        update((state) => ({ xaiQuota: resolveUpdater(updater, state.xaiQuota) })),
      reconcileFiles: (files) =>
        update((state) => {
          const identities = new Map(files.map((file) => [file.name, quotaIdentity(file)]));
          const keep = <T>(cache: Record<string, T>) =>
            Object.fromEntries(
              Object.entries(cache).filter(
                ([name]) =>
                  identities.has(name) && identities.get(name) === state.identities.get(name)
              )
            );
          return {
            identities,
            antigravityQuota: keep(state.antigravityQuota),
            claudeQuota: keep(state.claudeQuota),
            codexQuota: keep(state.codexQuota),
            kimiQuota: keep(state.kimiQuota),
            xaiQuota: keep(state.xaiQuota),
          };
        }),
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
