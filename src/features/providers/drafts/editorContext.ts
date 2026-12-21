import type { Dispatch, SetStateAction } from 'react';
import type { OpenAIFormState, ProviderFormState } from '@/components/providers/types';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import type { ModelInfo } from '@/utils/models';
import type { KeyTestStatus } from './useOpenAIEditDraftStore';
import type { EditorDraft } from './draftState';

type TestStatus = EditorDraft['testStatus'];

type SharedEditor<Form> = {
  hasIndexParam: boolean;
  editIndex: number | null;
  invalidIndexParam: boolean;
  invalidIndex: boolean;
  disableControls: boolean;
  loading: boolean;
  saving: boolean;
  form: Form;
  setForm: Dispatch<SetStateAction<Form>>;
  testModel: string;
  setTestModel: Dispatch<SetStateAction<string>>;
  testStatus: TestStatus;
  setTestStatus: Dispatch<SetStateAction<TestStatus>>;
  testMessage: string;
  setTestMessage: Dispatch<SetStateAction<string>>;
  availableModels: string[];
  handleBack: () => void;
  handleSave: () => Promise<void>;
  mergeDiscoveredModels: (selectedModels: ModelInfo[]) => void;
};

export type ClaudeEditOutletContext = SharedEditor<ProviderFormState>;

export type OpenAIEditOutletContext = SharedEditor<OpenAIFormState> & {
  standaloneId?: string;
  connection: ApiClientConnectionSnapshot;
  loadFailure: string;
  retryLoad: () => void;
  saveError: string;
  keyTestStatuses: KeyTestStatus[];
  setDraftKeyTestStatus: (keyIndex: number, status: KeyTestStatus) => void;
  resetDraftKeyTestStatuses: (count: number) => void;
};
