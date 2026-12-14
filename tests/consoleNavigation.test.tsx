import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { createHashRouter, createMemoryRouter, RouterProvider } from 'react-router-dom';
import cn from '@/i18n/locales/zh-CN.json';
import { navigationItems } from '@/components/layout/navigation';
import { ConsoleHeader } from '@/components/layout/ConsoleHeader';
import { ConsoleSearch } from '@/features/config/ConsoleSearch';
import { ConfigDraftGuard } from '@/features/config/ConfigDraftGuard';
import { SearchHost, queryForSetting, searchRouting } from '@/features/config/searchNavigation';
import { useConfigStore, useNotificationStore, useAuthStore } from '@/stores';
import { apiClient } from '@/services/api/client';
import { hasPendingEdits } from '@/hooks/useUnsavedChangesGuard';
import { installManualNavigation } from '@/router/manualHash';
import { useSettingsCapabilities } from '@/features/config/useSettingsCapabilities';

const i18n = createInstance();
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: cn } } });
const t = i18n.t.bind(i18n);
const routing = {
  'priority-overrides': [
    { priority: -5, 'service-tier-policy': 'force-fast', codex: { unrelated: 'private-fixture' } },
    { priority: 0, 'service-tier-policy': 'force-standard' },
  ],
};
const routes = navigationItems({}, t);
const host = { host: null, routes };
const initialConfig = useConfigStore.getState().config;
const originalLogout = useAuthStore.getState().logout;
const reset = () => useNotificationStore.getState().hideConfirmation();
function prompt() {
  return useNotificationStore.getState().confirmation.options;
}
beforeEach(() => {
  useConfigStore.setState({ config: { raw: { routing, 'service-tier-policy-supported': true } } });
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  reset();
  useAuthStore.setState({ logout: originalLogout });
  useConfigStore.setState({ config: initialConfig });
});

it('keeps direct links and the quick finder inside the advertised console role', () => {
  expect(navigationItems({ runtimeRole: 'sentinel-solver' }, t).map((r) => r.path)).toEqual([
    '/sentinel-solver',
  ]);
  expect(routes.some((r) => r.path === '/logs')).toBe(true);
  expect(navigationItems({ loggingToFile: true }, t).some((r) => r.path === '/logs')).toBe(true);
  expect(JSON.stringify(searchRouting(routing))).not.toContain('private-fixture');
  const search = queryForSetting(
    { pageId: 'global-network', targetId: 'config-service-tier-policy' },
    new URLSearchParams('priority=-5&credential=old&field=queue&other=keep')
  );
  expect(Object.fromEntries(search)).toEqual({
    section: 'config-service-tier-policy',
    other: 'keep',
  });
});
function showSearch(withChannels = false) {
  const items = withChannels
    ? navigationItems({ raw: { 'api-credential-management-supported': true } }, t)
    : routes;
  const finder = withChannels
    ? { host: null, routes: items.flatMap((item) => [item, ...(item.shortcuts ?? [])]) }
    : host;
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <SearchHost.Provider value={finder}>
          <ConsoleSearch />
        </SearchHost.Provider>
      ),
    },
    { path: '*', element: <p>target</p> },
  ]);
  render(
    <I18nextProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nextProvider>
  );
  return router;
}
it('finds saved rules outside the editor with keyboard navigation and no network requests', async () => {
  const query = vi.spyOn(apiClient, 'getAtConnection');
  const get = vi.spyOn(apiClient, 'get');
  const router = showSearch();
  const box = screen.getByRole('combobox', { name: '查找页面或设置' });
  fireEvent.keyDown(window, { metaKey: true, key: 'k' });
  expect(document.activeElement).toBe(box);
  const list = screen.getByRole('listbox');
  expect(within(list).getByText('常用设置')).toBeTruthy();
  expect(within(list).queryByText('凭证并发上限')).toBeNull();
  fireEvent.change(box, { target: { value: '强制 Fast' } });
  const results = within(list).getAllByRole('option');
  expect(results[0].textContent).toContain('优先级 -5');
  fireEvent.keyDown(box, { key: 'ArrowDown' });
  expect(box.getAttribute('aria-activedescendant')).toBe(results[1].id);
  expect(results[1].getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(box, { key: 'ArrowUp' });
  expect(box.getAttribute('aria-activedescendant')).toBe(results[0].id);
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(router.state.location.pathname).toBe('/config'));
  expect(router.state.location.search).toBe(
    '?section=config-routing-priority-overrides&priority=-5&field=tier'
  );
  expect(get).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
});
it.each([
  ['认证文件', '/auth-files'],
  ['中心信息', '/system'],
  ['日志查看', '/logs'],
])('routes older names like %s', async (term, target) => {
  const router = showSearch();
  const box = screen.getByRole('combobox');
  fireEvent.change(box, { target: { value: term } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(router.state.location.pathname).toBe(target));
});
it('finds request files without a logging source and routes to the files tab', async () => {
  const router = showSearch(true);
  const box = screen.getByRole('combobox');
  fireEvent.change(box, { target: { value: t('observability_workspace.request_files') } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(router.state.location.pathname).toBe('/logs'));
  expect(router.state.location.search).toBe('?tab=files');
});

it('caches the probed limit controls for the current config only', async () => {
  const get = vi
    .spyOn(apiClient, 'getAtConnection')
    .mockResolvedValue({ features: { admission: true } });
  function Probe() {
    const { admissionSupported } = useSettingsCapabilities();
    return <p>{admissionSupported ? 'ready' : 'pending'}</p>;
  }
  const view = render(<Probe />);
  await screen.findByText('ready');
  view.unmount();
  const router = showSearch();
  fireEvent.focus(screen.getByRole('combobox'));
  expect(await screen.findByText('凭证并发上限')).toBeTruthy();
  act(() => useConfigStore.setState({ config: { raw: {} } }));
  expect(screen.queryByText('凭证并发上限')).toBeNull();
  expect(get).toHaveBeenCalledTimes(1);
  router.dispose();
});
it('protects the same config draft across internal jumps, direct hashes, sign-out and leave', async () => {
  const old = window.location.href;
  const prior = window.history.state;
  const logout = vi.fn();
  useAuthStore.setState({ logout });
  window.history.replaceState(null, '', '#/config');
  const stop = installManualNavigation();
  const router = createHashRouter([
    {
      path: '/config',
      element: (
        <>
          <ConfigDraftGuard />
          <ConsoleHeader sidebarOpen={false} sidebarCollapsed={false} toggleSidebar={vi.fn()}>
            {null}
          </ConsoleHeader>
          <input aria-label="draft" />
        </>
      ),
    },
    { path: '/usage', element: <p>Usage</p> },
  ]);
  const view = render(
    <I18nextProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nextProvider>
  );
  try {
    const draft = screen.getByLabelText('draft') as HTMLInputElement;
    fireEvent.change(draft, { target: { value: 'keep me' } });
    expect(hasPendingEdits()).toBe(true);
    await act(async () => {
      await router.navigate('/config?section=config-proxy-url');
    });
    expect(prompt()).toBeNull();
    expect(screen.getByLabelText('draft')).toBe(draft);
    fireEvent.click(screen.getByRole('button', { name: '登出' }));
    expect(prompt()?.confirmText).toBe('登出');
    expect(logout).not.toHaveBeenCalled();
    act(reset);
    await act(async () => {
      history.replaceState(null, '', '#/usage');
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    await waitFor(() => expect(prompt()?.confirmText).toBe('离开'));
    expect(router.state.location.pathname).toBe('/config');
    act(() => {
      prompt()?.onCancel?.();
      reset();
    });
    expect(draft.value).toBe('keep me');
    await act(async () => {
      await router.navigate('/usage');
    });
    await waitFor(() => expect(prompt()?.confirmText).toBe('离开'));
    await act(async () => {
      await prompt()?.onConfirm();
    });
    await screen.findByText('Usage');
    expect(hasPendingEdits()).toBe(false);
  } finally {
    view.unmount();
    router.dispose();
    stop();
    history.replaceState(prior, '', old);
  }
});

it.each([
  ['API 渠道', 'api'],
  ['API 凭证', 'api'],
  ['认证文件', 'file'],
])('preselects the advertised source for %s', async (term, source) => {
  const router = showSearch(true);
  const box = screen.getByRole('combobox');
  fireEvent.change(box, { target: { value: term } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(router.state.location.pathname).toBe('/auth-files'));
  expect(router.state.location.search).toBe('?source=' + source);
});
