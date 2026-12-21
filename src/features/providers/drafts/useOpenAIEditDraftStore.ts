import { draftState, updateDraft, type DraftState } from './draftState';
import { create } from 'zustand';
import type { OpenAIFormState } from '@/components/providers/types';
import type { ModelInputModality, OpenAIProviderConfig } from '@/types/provider';
import type { DraftSource } from '@/features/providers/editorDraft';
import { buildApiKeyEntry } from '@/components/providers/utils';

export type OpenAITestStatus = 'idle' | 'loading' | 'success' | 'error';

export type KeyTestStatus = {
  status: OpenAITestStatus;
  message: string;
};

export type OpenAIEditBaseline = {
  name: string;
  requestRetry: number | null;
  requestScopedErrors: string;
  tiers?: string;
  priority: number | null;
  prefix: string;
  baseUrl: string;
  headers: Array<{ key: string; value: string }>;
  apiKeyEntries: Array<{
    tiers?: string;
    apiKey: string;
    credentialId?: string;
    weight: number | null;
    proxyUrl: string;
    headers: Array<{ key: string; value: string }>;
  }>;
  models: Array<{
    name: string;
    alias: string;
    displayName?: string;
    maxContextLength?: number;
    inputModalities?: ModelInputModality[];
  }>;
  testModel: string;
};

export type OpenAIEditDraft = {
  source?: DraftSource<OpenAIProviderConfig>;
  initialized: boolean;
  baseline: OpenAIEditBaseline | null;
  form: OpenAIFormState;
  testModel: string;
  testStatus: OpenAITestStatus;
  testMessage: string;
  keyTestStatuses: KeyTestStatus[];
};

export const buildEmptyForm = (): OpenAIFormState => ({
  name: '',
  priority: undefined,
  prefix: '',
  baseUrl: '',
  headers: [],
  apiKeyEntries: [buildApiKeyEntry()],
  modelEntries: [{ name: '', alias: '' }],
  testModel: undefined,
});

const buildEmptyDraft = (): OpenAIEditDraft => ({
  initialized: false,
  baseline: null,
  form: buildEmptyForm(),
  testModel: '',
  testStatus: 'idle',
  testMessage: '',
  keyTestStatuses: [],
});

type OpenAIEditDraftState = DraftState<OpenAIEditDraft> & {
  setDraftKeyTestStatus: (key: string, index: number, status: KeyTestStatus) => void;
  resetDraftKeyTestStatuses: (key: string, count: number) => void;
};

export const useOpenAIEditDraftStore = create<OpenAIEditDraftState>((set) => ({
  ...draftState(set, buildEmptyDraft),
  setDraftKeyTestStatus(key, index, status) {
    set(
      updateDraft<OpenAIEditDraft>(key, (draft) => {
        const keyTestStatuses = [...draft.keyTestStatuses];
        keyTestStatuses[index] = status;
        return { ...draft, keyTestStatuses };
      })
    );
  },
  resetDraftKeyTestStatuses(key, count) {
    set(
      updateDraft<OpenAIEditDraft>(key, (draft) => ({
        ...draft,
        keyTestStatuses: Array.from({ length: count }, () => ({ status: 'idle', message: '' })),
      }))
    );
  },
}));
