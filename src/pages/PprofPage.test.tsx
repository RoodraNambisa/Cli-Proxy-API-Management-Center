import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { useAuthStore, useNotificationStore } from '@/stores';
import { pprofApi, type PprofRuntimeConfig, type PprofProfileResult } from '@/services/api/pprof';
import { PprofPage } from './PprofPage';

const runtime: PprofRuntimeConfig = {
  enable: true,
  management: {
    profiles: ['goroutine'],
    formats: ['text', 'svg'],
    maxSeconds: 30,
    goToolAvailable: true,
    graphvizAvailable: true,
  },
};
const result: PprofProfileResult = {
  filename: 'profile.txt',
  profile: 'goroutine',
  format: 'text',
  contentType: 'text/plain',
  blob: new Blob(['example']),
};
const initial = useAuthStore.getState();
function pending<T>() {
  let finish!: (v: T) => void;
  const wait = new Promise<T>((resolve) => {
    finish = resolve;
  });
  return { wait, finish };
}
beforeEach(async () => {
  await i18n.changeLanguage('en');
  useAuthStore.setState({ connectionStatus: 'connected', isAuthenticated: true });
  vi.spyOn(pprofApi, 'getConfig').mockResolvedValue(runtime);
  useNotificationStore.getState().clearAll();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useAuthStore.setState(initial);
  useNotificationStore.getState().clearAll();
});
async function start() {
  const view = render(<PprofPage />);
  const button = await screen.findByRole('button', { name: i18n.t('pprof.collect') });
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
  fireEvent.click(button);
  return view;
}

it('does not publish a profile after the user left during text decoding', async () => {
  const text = pending<string>();
  const blob = new Blob(['example']);
  Object.defineProperty(blob, 'text', { value: () => text.wait });
  vi.spyOn(pprofApi, 'collectProfile').mockResolvedValue({ ...result, blob });
  const view = await start();
  await act(async () => {});
  view.unmount();
  await act(async () => {
    text.finish('late');
    await text.wait;
  });
  expect(useNotificationStore.getState().notifications).toEqual([]);
});

it('does not allocate a preview URL for a stale collection', async () => {
  const promise = pending<PprofProfileResult>();
  const create = vi.fn(() => 'blob:preview');
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create;
    }
  );
  const collect = vi.spyOn(pprofApi, 'collectProfile').mockReturnValue(promise.wait);
  const view = await start();
  view.unmount();
  expect(collect.mock.calls[0][3]?.aborted).toBe(true);
  await act(async () => {
    promise.finish({ ...result, format: 'svg' });
    await promise.wait;
  });
  expect(create).not.toHaveBeenCalled();
});

it('releases each mounted preview once after replacement or unmount', async () => {
  const create = vi.fn().mockReturnValueOnce('blob:one').mockReturnValueOnce('blob:two');
  const revoke = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    }
  );
  vi.spyOn(pprofApi, 'collectProfile').mockImplementation(async () => ({
    ...result,
    format: 'svg',
    blob: new Blob(['<svg/>']),
  }));
  const view = await start();
  await waitFor(() => expect(screen.getByRole('img').getAttribute('src')).toBe('blob:one'));
  fireEvent.click(screen.getByRole('button', { name: i18n.t('pprof.collect') }));
  await waitFor(() => expect(screen.getByRole('img').getAttribute('src')).toBe('blob:two'));
  expect(revoke.mock.calls).toEqual([['blob:one']]);
  view.unmount();
  expect(revoke.mock.calls).toEqual([['blob:one'], ['blob:two']]);
});
