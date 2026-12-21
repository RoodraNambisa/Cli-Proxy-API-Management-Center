import type { ComponentProps } from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { updateModelEntry } from '@/components/ui/modelInputListUtils';
import i18n from '@/i18n';
import { modelsApi, providersApi } from '@/services/api';
import type { GeminiKeyConfig } from '@/types';
import type { ModelInfo } from '@/utils/models';
import { ModelDiscoveryDialog } from '@/features/providers/ModelDiscoveryFields';
import { useModelDiscovery } from '@/features/providers/useModelDiscovery';
import {
  geminiBaseline,
  geminiEditForm,
  mergeGeminiModels,
  prepareGeminiSubmission,
  useGeminiDirty,
} from './geminiEditForm';
import { persistGeminiSubmission } from '@/features/providers/geminiSubmission';

type TestDialogProps = Omit<
  ComponentProps<typeof ModelDiscoveryDialog>,
  'discovery' | 'provider'
> & {
  form: Parameters<typeof useModelDiscovery>[1];
  hidden?: boolean;
};

function DiscoveryHarness({ form, hidden, ...props }: TestDialogProps) {
  const picker = useModelDiscovery('gemini', form, props.open);
  return hidden ? null : <ModelDiscoveryDialog provider="gemini" {...props} discovery={picker} />;
}

it('restores an absent option and treats prefixed names and self aliases as the same draft', () => {
  const initial = {
    apiKey: '',
    priority: 2,
    models: [{ name: '/models/Alpha', extra: 'keep' }],
    excludedModels: ['a', 'b'],
    headers: { 'X-B': 'b', 'X-A': 'a' },
  };
  const form = geminiEditForm(initial);
  const baseline = geminiBaseline(form);
  const { result, rerender } = renderHook((next) => useGeminiDirty(next, baseline), {
    initialProps: form,
  });
  expect(form.modelEntries[0].name).toBe('Alpha');
  const edit = updateModelEntry(form.modelEntries[0], { isCompat: true });
  rerender({ ...form, modelEntries: [edit] });
  expect(result.current).toBe(true);
  const reverted = updateModelEntry(edit, {
    name: 'models/Alpha',
    alias: 'Alpha',
    isCompat: false,
  });
  const clean = {
    ...form,
    modelEntries: [reverted],
    headers: [...form.headers].reverse(),
    excludedText: 'a,b',
  };
  rerender(clean);
  expect(result.current).toBe(false);
  const prepared = prepareGeminiSubmission(clean, initial);
  expect(prepared).toMatchObject({ payload: { models: [{ name: 'Alpha', extra: 'keep' }] } });
  if ('payload' in prepared) expect(prepared.payload.models?.[0]).not.toHaveProperty('isCompat');
  expect(
    prepareGeminiSubmission({ ...form, modelEntries: [{ name: '/models/', alias: 'partial' }] })
  ).toEqual({ issue: 'notification.openai_model_name_required' });
});

it('adds case-sensitive names once and keeps existing aliases and unfinished rows in order', () => {
  const first = { name: 'models/Alpha', alias: 'original' };
  const partial = { name: '', alias: 'unfinished' };
  const merged = mergeGeminiModels(
    [first, partial, { name: '', alias: '' }],
    [{ name: 'Alpha' }, { name: '/models/alpha', alias: 'second' }, { name: 'models/alpha' }]
  );
  expect(merged.added).toBe(1);
  expect(merged.entries).toEqual([first, partial, { name: 'alpha', alias: 'second' }]);
  expect(merged.entries[0]).toBe(first);
  expect(merged.entries[1]).toBe(partial);
});

it.each([
  ['gemini', 'row', 0, 'updateGeminiKey'],
  ['gemini', undefined, 0, 'saveGeminiKeys'],
  ['interactions', undefined, 0, 'updateInteractionsKey'],
  ['interactions', undefined, null, 'saveInteractionsKeys'],
] as const)(
  'routes %s submissions through %s at index %s to %s',
  async (provider, credentialId, index, method) => {
    const writes = {
      updateGeminiKey: vi.spyOn(providersApi, 'updateGeminiKey').mockResolvedValue(undefined),
      saveGeminiKeys: vi.spyOn(providersApi, 'saveGeminiKeys').mockResolvedValue(undefined),
      updateInteractionsKey: vi
        .spyOn(providersApi, 'updateInteractionsKey')
        .mockResolvedValue(undefined),
      saveInteractionsKeys: vi
        .spyOn(providersApi, 'saveInteractionsKeys')
        .mockResolvedValue(undefined),
    };
    const existing: GeminiKeyConfig[] = [
      { apiKey: '', credentialId },
      { apiKey: '', prefix: 'keep' },
    ];
    const payload = { ...existing[0], priority: 0 };
    const request = {
      connection: { apiBase: 'https://example.invalid', managementKey: '', timeout: 1000 },
      signal: new AbortController().signal,
    };
    const next = await persistGeminiSubmission(provider, existing, index, payload, request);
    expect(Object.values(writes).reduce((count, write) => count + write.mock.calls.length, 0)).toBe(
      1
    );
    if (method.startsWith('update'))
      expect(writes[method]).toHaveBeenCalledWith(index, payload, request);
    else expect(writes[method]).toHaveBeenCalledWith(next, request);
    expect(next[1]).toBe(existing[1]);
    expect(next[index ?? 2]).toBe(payload);
    expect(existing[0]).not.toHaveProperty('priority');
  }
);

it('isolates late catalog responses and applies matches in catalog order across searches', async () => {
  let finish!: (models: ModelInfo[]) => void;
  const pending = new Promise<ModelInfo[]>((resolve) => {
    finish = resolve;
  });
  const models = [
    { name: 'first', alias: 'FIND' },
    { name: 'second' },
    { name: 'third', description: 'find' },
  ];
  const list = vi
    .spyOn(modelsApi, 'fetchGeminiModelsViaApiCall')
    .mockReturnValueOnce(pending)
    .mockResolvedValueOnce(models);
  const t = i18n.getFixedT('en');
  const props = {
    open: true,
    t,
    disabled: false,
    onClose: vi.fn(),
    onApply: vi.fn(),
    form: { apiKey: 'fixture', headers: [], baseUrl: 'https://one.invalid' },
  };
  const { rerender } = render(<DiscoveryHarness {...props} />);
  expect(list).toHaveBeenCalledTimes(1);
  rerender(
    <DiscoveryHarness {...props} form={{ ...props.form, baseUrl: 'https://two.invalid' }} />
  );
  const second = await screen.findByRole('checkbox', { name: 'second' });
  await act(async () => finish([{ name: 'stale' }]));
  expect(list).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('checkbox', { name: 'stale' })).toBeNull();
  fireEvent.click(second);
  fireEvent.change(
    screen.getByPlaceholderText(t('ai_providers.gemini_models_search_placeholder')),
    { target: { value: ' find ' } }
  );
  fireEvent.click(
    screen.getByRole('button', { name: t('ai_providers.model_discovery_select_visible') })
  );
  fireEvent.click(
    screen.getByRole('button', { name: t('ai_providers.gemini_models_fetch_apply') })
  );
  expect(props.onApply).toHaveBeenCalledWith(models);
  expect(props.onClose).toHaveBeenCalledOnce();
});

it('uses manual refresh for an empty form and retains the existing diagnostic on a failed response', async () => {
  const list = vi
    .spyOn(modelsApi, 'fetchGeminiModelsViaApiCall')
    .mockRejectedValue(new Error('401'));
  const t = i18n.getFixedT('en');
  render(
    <DiscoveryHarness
      open
      form={geminiEditForm()}
      disabled={false}
      t={t}
      onClose={vi.fn()}
      onApply={vi.fn()}
    />
  );
  const refresh = await screen.findByRole('button', {
    name: t('ai_providers.gemini_models_fetch_refresh'),
  });
  expect(list).not.toHaveBeenCalled();
  fireEvent.click(refresh);
  await waitFor(() =>
    expect(
      screen.getByText(/401 \[diag: apiKeyField=no, customXGoogApiKey=no, customAuthorization=no\]/)
    ).toBeTruthy()
  );
  expect(list).toHaveBeenCalledTimes(1);
});

it('does not send the active discovery request again when only translations change', async () => {
  let finish!: (value: ModelInfo[]) => void;
  const response = new Promise<ModelInfo[]>((resolve) => {
    finish = resolve;
  });
  const list = vi.spyOn(modelsApi, 'fetchGeminiModelsViaApiCall').mockReturnValue(response);
  const props = {
    open: true,
    form: { apiKey: 'fixture', headers: [], baseUrl: 'https://models.invalid' },
    onClose: vi.fn(),
    onApply: vi.fn(),
    disabled: false,
  };
  const { rerender } = render(<DiscoveryHarness {...props} t={i18n.getFixedT('en')} />);
  rerender(<DiscoveryHarness {...props} hidden t={i18n.getFixedT('ru')} />);
  rerender(<DiscoveryHarness {...props} t={i18n.getFixedT('ru')} />);
  await act(async () => finish([{ name: 'latest' }]));
  expect(list).toHaveBeenCalledOnce();
  expect(await screen.findByRole('checkbox', { name: 'latest' })).toBeTruthy();
});
