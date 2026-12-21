import { expect, test, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useEditorDraft } from './drafts/useEditorDraft';
import {
  buildEmptyForm,
  useClaudeEditDraftStore,
} from '@/features/providers/drafts/useClaudeEditDraftStore';
import { useOpenAIEditDraftStore } from '@/features/providers/drafts/useOpenAIEditDraftStore';

for (const [name, store] of [
  ['Claude', useClaudeEditDraftStore],
  ['OpenAI', useOpenAIEditDraftStore],
] as const) {
  test(name + ' shares a draft until the last editor exits and rejects late updates', () => {
    const key = name + ':connection-a:0';
    const actions = store.getState();
    actions.acquireDraft(key);
    actions.acquireDraft(key);
    actions.setDraftTestModel(key, 'example-model');
    actions.releaseDraft(key);
    expect(store.getState().drafts[key]?.testModel).toBe('example-model');
    actions.releaseDraft(key);
    const late = vi.fn(() => 'late');
    actions.setDraftTestMessage(key, late);
    actions.releaseDraft(key);
    expect(store.getState().refCounts[key]).toBeUndefined();
    expect(store.getState().drafts[key]).toBeUndefined();
    expect(late).not.toHaveBeenCalled();
    actions.acquireDraft(key);
    expect(store.getState().drafts[key]?.testMessage).toBe('');
    actions.releaseDraft(key);
  });
}

test('a stale editor cannot modify another layer or a reopened draft with the same key', () => {
  const mount = () =>
    renderHook(() => useEditorDraft(useClaudeEditDraftStore, 'claude:2', buildEmptyForm), {
      reactStrictMode: true,
    });
  const first = mount();
  const next = mount();
  const stale = first.result.current;
  act(() => stale.setTestMessage('before'));
  expect(next.result.current.testMessage).toBe('before');
  first.unmount();
  const late = vi.fn(() => 'late');
  act(() => stale.setTestMessage(late));
  expect(next.result.current.testMessage).toBe('before');
  next.unmount();
  const fresh = mount();
  act(() => stale.setTestMessage(late));
  expect(fresh.result.current.testMessage).toBe('');
  expect(late).not.toHaveBeenCalled();
  fresh.unmount();
  expect(useClaudeEditDraftStore.getState().drafts['claude:2']).toBeUndefined();
});
