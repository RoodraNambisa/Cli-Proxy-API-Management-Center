import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { TFunction } from 'i18next';
import type { ModelEntry } from '@/components/ui/modelInputListUtils';
import { apiCallApi, getApiCallErrorMessage } from '@/services/api';
import type { ApiCallRequest } from '@/services/api/apiCall';
import { useNotificationStore } from '@/stores';
import type { HeaderEntry } from '@/utils/headers';

const timeout = 30_000;
type Status = 'idle' | 'loading' | 'success' | 'error';

export type ModelTestState = {
  availableModels: string[];
  testModel: string;
  setTestModel: (model: string) => void;
  testStatus: Status;
  setTestStatus: (status: Status) => void;
  testMessage: string;
  setTestMessage: (message: string) => void;
};

type TestConfig = {
  baseUrl?: string;
  apiKey?: string;
  headers: HeaderEntry[];
  modelEntries: ModelEntry[];
};

export function modelTestOptions(entries: readonly ModelEntry[]) {
  const seen = new Set<string>();
  const options: { value: string; label: string }[] = [];
  for (const entry of entries) {
    const name = entry.name.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const alias = entry.alias.trim();
    options.push({ value: name, label: alias && alias !== name ? `${name} (${alias})` : name });
  }
  return options;
}

type KeyRows = {
  count: number;
  reset: (count: number) => void;
};

export function useProviderConnectivity(
  {
    form,
    testModel,
    availableModels,
    setTestStatus,
    setTestMessage,
  }: ModelTestState & { form: TestConfig },
  rows?: KeyRows
) {
  const showNotification = useNotificationStore((state) => state.showNotification);
  const { apiKey, baseUrl, headers, modelEntries } = form;
  const options = useMemo(() => modelTestOptions(modelEntries), [modelEntries]);
  // OpenAI keeps per-row status. Only changes to common inputs reset every row.
  const signature = useMemo(
    () =>
      JSON.stringify([
        apiKey?.trim(),
        baseUrl?.trim() ?? '',
        testModel.trim(),
        headers.map(({ key, value }) => [key.trim(), value.trim()]),
        modelEntries.map(({ name, alias }) => [name.trim(), alias.trim()]),
      ]),
    [apiKey, baseUrl, headers, modelEntries, testModel]
  );
  const active = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const tests = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    tests.current = controller;
    return () => {
      tests.current = null;
      controller.abort();
    };
  }, [active, signature]);
  const previous = useRef(signature);
  const count = rows?.count;
  const reset = rows?.reset;
  useEffect(() => {
    if (previous.current === signature) return;
    previous.current = signature;
    if (count !== undefined) reset?.(count);
    setTestStatus('idle');
    setTestMessage('');
  }, [signature, reset, count, setTestStatus, setTestMessage]);

  const report = (message: string, type: 'success' | 'error' | 'warning') => {
    setTestStatus(type === 'success' ? 'success' : 'error');
    setTestMessage(message);
    showNotification(message, type);
  };
  return {
    options,
    getTestSignal: () => tests.current?.signal,
    modelName: testModel.trim() || availableModels[0] || '',
    report,
    showNotification,
  };
}

export async function checkModelResponse(payload: ApiCallRequest, signal?: AbortSignal) {
  const result = await apiCallApi.request(payload, signal ? { timeout, signal } : { timeout });
  if (signal?.aborted) return;
  if (result.statusCode < 200 || result.statusCode >= 300) {
    throw new Error(getApiCallErrorMessage(result));
  }
}

export function connectivityError(error: unknown, provider: 'claude' | 'openai', t: TFunction) {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (code === 'ECONNABORTED' || message.toLowerCase().includes('timeout')) {
    return t(`ai_providers.${provider}_test_timeout`, { seconds: timeout / 1000 });
  }
  return provider === 'claude'
    ? `${t('ai_providers.claude_test_failed')}: ${message || t('common.unknown_error')}`
    : message;
}
