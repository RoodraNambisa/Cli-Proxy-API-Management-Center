import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { updateModelEntry } from '@/components/ui/modelInputListUtils';
import { codexChanges } from '@/features/providers/editorChanges';
import { modelsApi } from '@/services/api';
import type { ProviderKeyConfig } from '@/types';
import type { ModelInfo } from '@/utils/models';
import {
  codexBaseline,
  codexEditForm,
  codexPayload,
  codexValidationIssue,
  mergeDiscoveredModels,
  useCodexFormChanges,
} from './codexEditForm';
import { useCodexModelDiscovery } from './useCodexModelDiscovery';

const original: ProviderKeyConfig = {
  apiKey: '',
  baseUrl: 'https://fixture.invalid',
  priority: 1,
  headers: { 'X-B': 'second', 'X-A': 'first' },
  excludedModels: ['one', 'two'],
  models: [
    { name: 'primary', future: { keep: true } },
    { name: 'explicit', thinking: {} },
  ],
  serviceTiers: { 'service-tier-policy': 'force-fast' },
  disableImageGeneration: false,
};

it('undoes implicit flags, retains explicit empty thinking and omits reverted model and header patches', () => {
  const form = codexEditForm('codex', original);
  const baseline = codexBaseline(form);
  const { result, rerender } = renderHook((draft) => useCodexFormChanges(draft, baseline), {
    initialProps: form,
  });
  const [implicit, explicit] = form.modelEntries;
  const edited = updateModelEntry(implicit, { isCompat: true });
  rerender({ ...form, modelEntries: [edited, explicit] });
  expect(result.current).toMatchObject({ isDirty: true, isModelsDirty: true });
  const reverted = updateModelEntry(edited, { isCompat: false, alias: ' primary ' });
  const reset = updateModelEntry(explicit, { thinking: undefined });
  rerender({ ...form, modelEntries: [reverted, reset] });
  expect(result.current.isModelsDirty).toBe(true);
  const clean = {
    ...form,
    headers: [...form.headers].reverse(),
    excludedText: 'one, two',
    priority: 1.9,
    modelEntries: [reverted, explicit, { name: '  ', alias: '' }],
  };
  rerender(clean);
  expect(result.current).toEqual({ isDirty: false, isHeadersDirty: false, isModelsDirty: false });
  const payload = codexPayload(
    'codex',
    original,
    { ...clean, prefix: ' changed ', serviceTiers: undefined, disableImageGeneration: null },
    { tierSupported: false, imageSupported: false }
  );
  expect(payload.models).toStrictEqual(original.models);
  expect(payload.serviceTiers).toBe(original.serviceTiers);
  expect(payload.disableImageGeneration).toBe(false);
  expect(
    codexChanges(original, payload, result.current.isModelsDirty, result.current.isHeadersDirty)
  ).toEqual({ values: { prefix: 'changed' } });
});

it('keeps configured aliases and incomplete rows when merging a catalog, without losing validation', () => {
  const first = { name: 'same', alias: 'first', future: 4 };
  const second = { name: 'same', alias: 'second' };
  const partial = { name: '', alias: 'unfinished' };
  const entries = [first, second, partial, { name: '', alias: '' }];
  const merged = mergeDiscoveredModels(entries, [
    { name: 'SAME' },
    { name: ' new ', alias: 'added' },
    { name: 'NEW' },
  ]);
  expect(merged.added).toBe(1);
  expect(merged.entries).toEqual([first, second, partial, { name: 'new', alias: 'added' }]);
  expect(merged.entries[0]).toBe(first);
  expect(merged.entries[1]).toBe(second);
  const form = { ...codexEditForm('codex'), modelEntries: merged.entries };
  expect(codexValidationIssue('codex', form)).toBe('notification.openai_model_name_required');
});

it('ignores a closed discovery request after reopening and prunes selections on refresh', async () => {
  let finish!: (value: ModelInfo[]) => void;
  const initial = new Promise<ModelInfo[]>((resolve) => {
    finish = resolve;
  });
  const list = vi
    .spyOn(modelsApi, 'fetchV1ModelsViaApiCall')
    .mockReturnValueOnce(initial)
    .mockResolvedValueOnce([
      { name: 'first', alias: 'find' },
      { name: 'second', description: 'Find me' },
      { name: 'third' },
    ])
    .mockResolvedValueOnce([{ name: 'first' }, { name: 'third' }]);
  const input = {
    ...codexEditForm('codex', original),
    headers: [{ key: 'X-Demo', value: 'fixture' }],
    apiKey: 'fixture',
  };
  const { result } = renderHook(useCodexModelDiscovery, { initialProps: input });
  act(() => result.current.show());
  expect(result.current.fetching).toBe(true);
  act(() => result.current.close());
  await act(async () => result.current.show());
  expect(list).toHaveBeenCalledTimes(2);
  await act(async () => finish([{ name: 'stale' }]));
  act(() => result.current.setSearch(' FiND '));
  expect(result.current.filtered.map((model) => model.name)).toEqual(['first', 'second']);
  act(() => result.current.selectVisible());
  expect(result.current.selected).toEqual(new Set(['first', 'second']));
  await act(async () => result.current.refresh());
  expect(result.current.selected).toEqual(new Set(['first']));
  act(() => result.current.close());
  expect(result.current.models.map((model) => model.name)).toEqual(['first', 'third']);
});

it('keeps discovery manual when the endpoint is set without a key or custom authorization', async () => {
  const list = vi
    .spyOn(modelsApi, 'fetchV1ModelsViaApiCall')
    .mockRejectedValue(new Error('fixture failure'));
  const { result } = renderHook(useCodexModelDiscovery, {
    initialProps: codexEditForm('codex', original),
  });
  act(() => result.current.show());
  expect(list).not.toHaveBeenCalled();
  await act(async () => result.current.refresh());
  expect(result.current.error).toBe('fixture failure');
  expect(result.current.fetching).toBe(false);
  expect(result.current.models).toEqual([]);
});

it('clears closed dialog suggestions when the configured provider changes', async () => {
  const list = vi
    .spyOn(modelsApi, 'fetchV1ModelsViaApiCall')
    .mockResolvedValue([{ name: 'old-model' }]);
  const input = { ...codexEditForm('codex', original), apiKey: 'old' };
  const { result, rerender } = renderHook(useCodexModelDiscovery, { initialProps: input });
  await act(async () => result.current.show());
  act(() => result.current.close());
  expect(result.current.models).toEqual([{ name: 'old-model' }]);
  rerender({ ...input, apiKey: 'other' });
  expect(result.current.models).toEqual([]);
  expect(list).toHaveBeenCalledOnce();
});
