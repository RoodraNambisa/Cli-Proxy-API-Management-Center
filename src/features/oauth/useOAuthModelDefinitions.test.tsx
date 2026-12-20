import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { afterEach, expect, test, vi } from 'vitest';
import { authFilesApi } from '@/services/api';
import { useOAuthModelDefinitions } from './useOAuthModelDefinitions';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('an older model catalog cannot replace the selected provider or survive disabling it', async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'en', resources: { en: { translation: {} } } });
  const t = i18n.getFixedT('en');
  const notify = vi.fn();
  let complete: (value: { id: string }[]) => void = () => {
    throw Error('not pending');
  };
  const request = vi
    .spyOn(authFilesApi, 'getModelDefinitions')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        })
    )
    .mockResolvedValueOnce([{ id: 'new' }]);
  const { result, rerender } = renderHook(
    ({ provider, disabled }) => useOAuthModelDefinitions(provider, disabled, t, notify),
    { initialProps: { provider: 'old', disabled: false } }
  );
  expect(result.current.modelsLoading).toBe(true);
  rerender({ provider: 'new', disabled: false });
  await waitFor(() => expect(result.current.modelsList).toEqual([{ id: 'new' }]));
  await act(async () => {
    complete([{ id: 'old' }]);
  });
  expect(result.current.modelsList).toEqual([{ id: 'new' }]);
  rerender({ provider: 'new', disabled: true });
  expect(result.current).toEqual({ modelsList: [], modelsError: null, modelsLoading: false });
  expect(request).toHaveBeenCalledTimes(2);
  expect(notify).not.toHaveBeenCalled();
});

test('switching languages keeps the active request and translates its eventual error', async () => {
  const i18n = createInstance();
  await i18n.init({
    lng: 'en',
    resources: {
      en: { translation: { notification: { load_failed: 'Failed' } } },
      ru: { translation: { notification: { load_failed: 'Ошибка' } } },
    },
  });
  const notify = vi.fn();
  let reject!: (reason: Error) => void;
  const pending = new Promise<never>((_, fail) => {
    reject = fail;
  });
  const load = vi.spyOn(authFilesApi, 'getModelDefinitions').mockReturnValue(pending);
  const { result, rerender } = renderHook(
    ({ t }: { t: Parameters<typeof useOAuthModelDefinitions>[2] }) =>
      useOAuthModelDefinitions('codex', false, t, notify),
    { initialProps: { t: i18n.getFixedT('en') } }
  );
  rerender({ t: i18n.getFixedT('ru') });
  await act(async () => reject(new Error('fixture')));
  expect(result.current.modelsLoading).toBe(false);
  expect(notify).toHaveBeenCalledWith('Ошибка: fixture', 'error');
  expect(load).toHaveBeenCalledTimes(1);
});
