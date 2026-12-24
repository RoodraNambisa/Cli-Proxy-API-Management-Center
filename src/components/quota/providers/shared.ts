import { assertNotAborted } from '@/services/api/requestSignal';
import { apiCallApi } from '@/services/api';
import type {
  AntigravityQuotaState,
  ClaudeQuotaState,
  CodexQuotaState,
  GoogleUltraQuotaState,
  KimiQuotaState,
  XaiQuotaState,
  AuthFileItem,
} from '@/types';
import type { TFunction } from 'i18next';
import type { QuotaRenderHelpers } from '../renderTypes';
import type { ReactNode } from 'react';

type QuotaUpdater<T> = T | ((prev: T) => T);

type QuotaType = 'antigravity' | 'claude' | 'codex' | 'google-ultra' | 'kimi' | 'xai';

export const QUOTA_PROGRESS_HIGH_THRESHOLD = 70;

export const QUOTA_PROGRESS_MEDIUM_THRESHOLD = 30;

export const requestQuota = async (
  signal: AbortSignal | undefined,
  payload: Parameters<typeof apiCallApi.request>[0],
  options?: Parameters<typeof apiCallApi.request>[1]
) => {
  assertNotAborted(signal);
  const result = await apiCallApi.request(payload, signal ? { ...options, signal } : options);
  assertNotAborted(signal);
  return result;
};

export interface QuotaStore {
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

export interface QuotaConfig<TState, TData, TResetData = unknown> {
  type: QuotaType;
  i18nPrefix: string;
  cardIdleMessageKey?: string;
  filterFn: (file: AuthFileItem) => boolean;
  fetchQuota: (file: AuthFileItem, t: TFunction, signal?: AbortSignal) => Promise<TData>;
  fetchResetCredits?: (
    file: AuthFileItem,
    t: TFunction,
    signal?: AbortSignal
  ) => Promise<TResetData>;
  resetQuota?: (
    file: AuthFileItem,
    t: TFunction,
    creditId: string,
    signal?: AbortSignal
  ) => Promise<TData>;
  storeSelector: (state: QuotaStore) => Record<string, TState>;
  storeSetter: keyof QuotaStore;
  buildLoadingState: () => TState;
  buildSuccessState: (data: TData, previous?: TState) => TState;
  buildResetCreditsSuccessState?: (data: TResetData, previous?: TState) => TState;
  getResetCreditsRefreshError?: (data: TResetData) => string;
  buildErrorState: (message: string, status?: number) => TState;
  cardClassName: string;
  controlsClassName: string;
  controlClassName: string;
  gridClassName: string;
  renderQuotaItems: (quota: TState, t: TFunction, helpers: QuotaRenderHelpers) => ReactNode;
}
