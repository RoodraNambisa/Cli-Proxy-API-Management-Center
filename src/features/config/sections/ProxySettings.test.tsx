import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { useAuthStore } from '@/stores/useAuthStore';
import { configApi, type ProxyUrlCheckResult } from '@/services/api/config';
import i18n from '@/i18n';
import { ProxySettings } from './ProxySettings';

vi.mock('@/features/proxyIp/ProxyRegionFields', () => ({ GlobalProxyRegionEditor: () => null }));
const initial = useAuthStore.getState();
const saved = 'http://saved.invalid';
const draft = 'http://draft.invalid';
function result(ip: string): ProxyUrlCheckResult {
  return {
    ok: true,
    mode: 'proxy',
    ip,
    proxyUrl: '',
    loc: '',
    http: '',
    tls: '',
    colo: '',
    elapsedMs: 1,
    error: '',
    message: '',
  };
}
function settings(url: string, baseline = saved) {
  return (
    <MemoryRouter>
      <ProxySettings
        values={{ ...DEFAULT_VISUAL_VALUES, proxyUrl: url }}
        baselineValues={{ ...DEFAULT_VISUAL_VALUES, proxyUrl: baseline }}
        disabled={false}
        dirtyFields={url === baseline ? [] : ['proxyUrl']}
        onChange={vi.fn()}
        navigate={vi.fn()}
        focusTarget="config-proxy-url"
        networkSupported={false}
      />
    </MemoryRouter>
  );
}
function start() {
  fireEvent.click(
    screen.getByRole('button', {
      name: i18n.t('config_management.visual.sections.network.proxy_check'),
    })
  );
}
function pending() {
  let resolve!: (r: ProxyUrlCheckResult) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<ProxyUrlCheckResult>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}
beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  useAuthStore.setState(initial);
});
test('a saved-route reply cannot replace a later draft check', async () => {
  const earlier = pending();
  const first = vi.spyOn(configApi, 'checkSavedProxyUrl').mockReturnValue(earlier.promise);
  const next = vi.spyOn(configApi, 'checkProxyUrl').mockResolvedValue(result('203.0.113.31'));
  const page = render(settings(saved));
  start();
  expect(first).toHaveBeenCalledOnce();
  page.rerender(settings(draft));
  await act(async () => start());
  expect(next).toHaveBeenCalledOnce();
  expect(next.mock.calls[0][0]).toBe(draft);
  expect(first.mock.calls[0][0]?.aborted).toBe(true);
  await act(async () => earlier.resolve(result('203.0.113.30')));
  expect(screen.queryByText(/203\.0\.113\.30/)).toBeNull();
  expect(screen.getByText(/203\.0\.113\.31/)).toBeTruthy();
});

test('a late failure cannot attach to the same address after saving and switching back', async () => {
  const earlier = pending();
  vi.spyOn(configApi, 'checkProxyUrl').mockReturnValue(earlier.promise);
  const page = render(settings(draft));
  start();
  page.rerender(settings(draft, draft));
  page.rerender(settings(draft));
  await act(async () => earlier.reject(new Error('stale check failure')));
  expect(screen.queryByText('stale check failure')).toBeNull();
});

test('changing management sessions and unmounting both abort the current check', () => {
  const check = vi.spyOn(configApi, 'checkSavedProxyUrl').mockReturnValue(pending().promise);
  const page = render(settings(saved));
  start();
  act(() => useAuthStore.setState({ connectionGeneration: initial.connectionGeneration + 1 }));
  expect(check.mock.calls[0][0]?.aborted).toBe(true);
  start();
  page.unmount();
  expect(check.mock.calls[1][0]?.aborted).toBe(true);
});
