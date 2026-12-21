import { useState, type ReactNode } from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { beforeAll, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { apiCallApi } from '@/services/api';
import type { ApiCallResult } from '@/services/api/apiCall';
import { useNotificationStore } from '@/stores';
import type { ClaudeEditOutletContext } from '@/features/providers/drafts/editorContext';
import { AiProvidersClaudeEditPage } from '@/pages/AiProvidersClaudeEditPage';
import type { OpenAIEditOutletContext } from '@/features/providers/drafts/editorContext';
import { AiProvidersOpenAIEditPage } from '@/pages/AiProvidersOpenAIEditPage';
import { modelTestOptions, useProviderConnectivity } from './useProviderConnectivity';

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

const success: ApiCallResult = { statusCode: 200, header: {}, body: null, bodyText: '' };
const button = (name: string) => screen.getByRole('button', { name: i18n.t(name) });
const base = {
  headers: [{ key: 'X-Example', value: 'first' }],
  modelEntries: [
    { name: 'first', alias: 'local' },
    { name: 'first', alias: 'second' },
    { name: 'next', alias: '' },
  ],
  baseUrl: 'https://fixture.invalid',
  prefix: '',
};

function commonEditor() {
  return {
    hasIndexParam: true,
    editIndex: 0,
    invalidIndexParam: false,
    invalidIndex: false,
    disableControls: false,
    loading: false,
    saving: false,
    availableModels: ['first', 'next'],
    testModel: '',
    testStatus: 'idle' as const,
    testMessage: '',
    setTestModel: vi.fn(),
    setTestStatus: vi.fn(),
    setTestMessage: vi.fn(),
    setForm: vi.fn(),
    handleBack: vi.fn(),
    handleSave: vi.fn(),
    mergeDiscoveredModels: vi.fn(),
  };
}

function openAIEditor() {
  return {
    ...commonEditor(),
    form: {
      ...base,
      name: 'fixture',
      apiKeyEntries: [{ apiKey: 'fixture-a' }, { apiKey: ' ' }, { apiKey: 'fixture-b' }],
    },
    connection: { apiBase: 'fixture', managementKey: '', timeout: 1000 },
    saveError: '',
    loadFailure: '',
    retryLoad: vi.fn(),
    keyTestStatuses: [],
    setDraftKeyTestStatus: vi.fn(),
    resetDraftKeyTestStatuses: vi.fn(),
  } satisfies OpenAIEditOutletContext;
}

function withEditor(editor: OpenAIEditOutletContext | ClaudeEditOutletContext, page: ReactNode) {
  return (
    <MemoryRouter>
      <Routes>
        <Route element={<Outlet context={editor} />}>
          <Route index element={page} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

it('deduplicates upstream options by first occurrence and only resets shared results for relevant changes', () => {
  const editor = openAIEditor();
  expect(modelTestOptions([...base.modelEntries, { name: ' ', alias: 'pending' }])).toEqual([
    { value: 'first', label: 'first (local)' },
    { value: 'next', label: 'next' },
  ]);
  const rows = { reset: editor.resetDraftKeyTestStatuses, count: 3 };
  const { rerender } = renderHook((state) => useProviderConnectivity(state, rows), {
    initialProps: editor,
  });
  rerender({
    ...editor,
    form: { ...editor.form, prefix: 'irrelevant', baseUrl: ' https://fixture.invalid ' },
  });
  expect(rows.reset).not.toHaveBeenCalled();
  rerender({
    ...editor,
    form: { ...editor.form, headers: [{ key: 'X-Example', value: 'second' }] },
  });
  expect(rows.reset).toHaveBeenCalledExactlyOnceWith(3);
  expect(editor.setTestStatus).toHaveBeenCalledWith('idle');
  expect(editor.setTestMessage).toHaveBeenCalledWith('');
});

it('reports a mixed OpenAI batch without testing empty rows or shifting result indexes', async () => {
  const editor = openAIEditor();
  const notify = vi
    .spyOn(useNotificationStore.getState(), 'showNotification')
    .mockImplementation(() => {});
  const call = vi
    .spyOn(apiCallApi, 'request')
    .mockResolvedValueOnce(success)
    .mockRejectedValueOnce({ code: 'ECONNABORTED' });
  render(withEditor(editor, <AiProvidersOpenAIEditPage />));
  fireEvent.click(button('ai_providers.openai_test_all_action'));
  await waitFor(() =>
    expect(notify).toHaveBeenCalledWith(
      i18n.t('ai_providers.openai_test_all_partial', { success: 1, failed: 1 }),
      'warning'
    )
  );
  expect(call).toHaveBeenCalledTimes(2);
  const [payload, options] = call.mock.calls[0];
  expect(options?.timeout).toBe(30_000);
  expect(payload.url).toBe('https://fixture.invalid/chat/completions');
  expect(JSON.parse(payload.data ?? '{}')).toMatchObject({
    model: 'first',
    stream: false,
    max_tokens: 5,
  });
  expect(editor.setDraftKeyTestStatus).toHaveBeenCalledWith(0, { status: 'success', message: '' });
  expect(editor.setDraftKeyTestStatus).toHaveBeenCalledWith(2, {
    status: 'error',
    message: i18n.t('ai_providers.openai_test_timeout', { seconds: 30 }),
  });
  expect(editor.setDraftKeyTestStatus.mock.calls.map(([i]) => i)).not.toContain(1);
  expect(editor.setTestStatus).toHaveBeenLastCalledWith('error');
});

it('cancels the OpenAI batch on unmount without publishing late row or aggregate results', async () => {
  const editor = openAIEditor();
  let finish!: (result: ApiCallResult) => void;
  const pending = new Promise<ApiCallResult>((resolve) => {
    finish = resolve;
  });
  const call = vi.spyOn(apiCallApi, 'request').mockReturnValue(pending);
  const notify = vi
    .spyOn(useNotificationStore.getState(), 'showNotification')
    .mockImplementation(() => {});
  const { unmount } = render(withEditor(editor, <AiProvidersOpenAIEditPage />));
  fireEvent.click(button('ai_providers.openai_test_all_action'));
  expect(call).toHaveBeenCalledTimes(2);
  expect(button('common.save').hasAttribute('disabled')).toBe(true);
  unmount();
  for (const [, config] of call.mock.calls) expect(config?.signal?.aborted).toBe(true);
  await act(async () => finish(success));
  expect(editor.setDraftKeyTestStatus).toHaveBeenCalledTimes(2);
  expect(editor.setTestStatus).toHaveBeenCalledExactlyOnceWith('loading');
  expect(notify).not.toHaveBeenCalled();
});

it('keeps the Claude request format and error text separate from the batch format', async () => {
  const editor = { ...commonEditor(), form: { ...base, apiKey: 'fixture', excludedText: '' } };
  const notify = vi
    .spyOn(useNotificationStore.getState(), 'showNotification')
    .mockImplementation(() => {});
  const call = vi
    .spyOn(apiCallApi, 'request')
    .mockResolvedValue({ ...success, statusCode: 503, bodyText: 'unavailable' });
  render(withEditor(editor, <AiProvidersClaudeEditPage />));
  fireEvent.click(button('ai_providers.claude_test_action'));
  await waitFor(() =>
    expect(notify).toHaveBeenCalledWith(
      `${i18n.t('ai_providers.claude_test_failed')}: 503 unavailable`,
      'error'
    )
  );
  const [payload, options] = call.mock.calls[0];
  expect(payload.url).toBe('https://fixture.invalid/v1/messages');
  expect(JSON.parse(payload.data ?? '{}')).toEqual({
    messages: [{ role: 'user', content: 'Hi' }],
    model: 'first',
    max_tokens: 8,
  });
  expect(options?.timeout).toBe(30_000);
});

it('restores the previous Claude settings even if loading temporarily hid the section', () => {
  function Editor({ loading = false }: { loading?: boolean }) {
    const [form, setForm] = useState<ClaudeEditOutletContext['form']>({
      ...base,
      apiKey: '',
      excludedText: '',
      cloak: { mode: 'never', strictMode: true, sensitiveWords: ['one', 'two'] },
    });
    return withEditor({ ...commonEditor(), form, setForm, loading }, <AiProvidersClaudeEditPage />);
  }
  const { rerender } = render(<Editor />);
  const toggle = () => screen.getByLabelText(i18n.t('ai_providers.claude_cloak_toggle_aria'));
  const words = () =>
    screen.queryByPlaceholderText(i18n.t('ai_providers.claude_cloak_sensitive_words_placeholder'));
  fireEvent.change(words()!, { target: { value: 'edited,word' } });
  fireEvent.click(toggle());
  expect(words()).toBeNull();
  rerender(<Editor loading />);
  rerender(<Editor />);
  fireEvent.click(toggle());
  expect((words() as HTMLTextAreaElement).value).toBe('edited\nword');
  const strict = screen.getByLabelText(i18n.t('ai_providers.claude_cloak_strict_label'));
  expect((strict as HTMLInputElement).checked).toBe(true);
});

it('clears only the edited OpenAI row, then resets all row statuses when the list grows', () => {
  const editor = openAIEditor();
  render(withEditor(editor, <AiProvidersOpenAIEditPage />));
  fireEvent.change(screen.getByLabelText(`${i18n.t('common.proxy_url')} 2`), {
    target: { value: 'https://pool.invalid' },
  });
  expect(editor.setDraftKeyTestStatus).toHaveBeenCalledExactlyOnceWith(1, {
    status: 'idle',
    message: '',
  });
  expect(editor.resetDraftKeyTestStatuses).not.toHaveBeenCalled();
  expect(editor.setTestStatus).toHaveBeenCalledWith('idle');
  expect(editor.setTestMessage).toHaveBeenCalledWith('');
  fireEvent.click(button('ai_providers.openai_keys_add_btn'));
  expect(editor.resetDraftKeyTestStatuses).toHaveBeenCalledExactlyOnceWith(4);
  expect(editor.setDraftKeyTestStatus).toHaveBeenCalledTimes(1);
});

it('cancels an unmounted Claude probe without publishing a stale result', async () => {
  const editor = { ...commonEditor(), form: { ...base, apiKey: 'fixture', excludedText: '' } };
  const notify = vi
    .spyOn(useNotificationStore.getState(), 'showNotification')
    .mockImplementation(() => {});
  let finish!: (result: ApiCallResult) => void;
  const call = vi.spyOn(apiCallApi, 'request').mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const { unmount } = render(withEditor(editor, <AiProvidersClaudeEditPage />));
  fireEvent.click(button('ai_providers.claude_test_action'));
  unmount();
  await act(async () => finish(success));
  expect(call.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(editor.setTestStatus).toHaveBeenCalledExactlyOnceWith('loading');
  expect(notify).not.toHaveBeenCalled();
});
