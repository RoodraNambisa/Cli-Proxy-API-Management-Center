import { draftState, type DraftState } from './draftState';
import type { DraftSource } from '@/features/providers/editorDraft';
import type { ProviderKeyConfig } from '@/types';
import { create } from 'zustand';
import type { ProviderFormState } from '@/components/providers/types';

export type ClaudeTestStatus = 'idle' | 'loading' | 'success' | 'error';

export type ClaudeCloakBaseline = {
  mode: string;
  strictMode: boolean;
  sensitiveWords: string[] | null;
} | null;

export type ClaudeEditBaseline = {
  apiKey: string;
  priority: number | null;
  weight: number | null;
  requestRetry: number | null;
  requestScopedErrors: string;
  prefix: string;
  baseUrl: string;
  proxyUrl: string;
  headers: Array<{ key: string; value: string }>;
  models: Array<{ name: string; alias: string; displayName?: string; maxContextLength?: number }>;
  excludedModels: string[];
  cloak: ClaudeCloakBaseline;
};

type ClaudeEditDraft = {
  source?: DraftSource<ProviderKeyConfig>;
  initialized: boolean;
  baseline: ClaudeEditBaseline | null;
  form: ProviderFormState;
  testModel: string;
  testStatus: ClaudeTestStatus;
  testMessage: string;
};

export const buildEmptyForm = (): ProviderFormState => ({
  apiKey: '',
  priority: undefined,
  prefix: '',
  baseUrl: '',
  proxyUrl: '',
  headers: [],
  models: [],
  excludedModels: [],
  modelEntries: [{ name: '', alias: '' }],
  excludedText: '',
});

const buildEmptyDraft = (): ClaudeEditDraft => ({
  initialized: false,
  baseline: null,
  form: buildEmptyForm(),
  testModel: '',
  testStatus: 'idle',
  testMessage: '',
});

export const useClaudeEditDraftStore = create<DraftState<ClaudeEditDraft>>((set) =>
  draftState(set, buildEmptyDraft)
);
