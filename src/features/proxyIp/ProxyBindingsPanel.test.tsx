import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProxyBindingsPanel } from './ProxyBindingsPanel';
const mock = vi.hoisted(() => ({ page: vi.fn(), post: vi.fn(), notify: vi.fn(), generation: 1 }));
const t = vi.hoisted(() => (k: string) => k);
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t }),
}));
vi.mock('@/stores', () => ({
  useAuthStore: (select: (s: unknown) => unknown) =>
    select({
      apiBase: 'https://test',
      connectionGeneration: mock.generation,
      connectionStatus: 'connected',
    }),
  useNotificationStore: (select: (s: unknown) => unknown) =>
    select({ showNotification: mock.notify }),
}));
vi.mock('@/services/api/client', () => ({
  apiClient: {
    captureConnection: () => ({ generation: mock.generation }),
    postAtConnection: mock.post,
  },
}));
vi.mock('@/services/api/proxyPools', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/services/api/proxyPools')>();
  return { proxyPoolsApi: { ...original.proxyPoolsApi, getBindingsPage: mock.page } };
});
const row = (id: string) => ({
  auth_id: id,
  auth_index: id,
  name: id + '.json',
  provider: 'chatgpt-web',
  binding_id: 'binding-' + id,
  healthy: true,
  ip: '203.0.113.2',
  pool: 'canada',
  entry: 'node',
  application: {
    kind: 'configuration_preview',
    evaluated_at: '2026-10-16T00:00:00Z',
    auth_disabled: false,
    timezone: {
      value: 'UTC',
      source: 'provider_settings',
      state: 'not_following',
      follow_proxy: false,
      proxy_value: 'America/Toronto',
      proxy_source: 'proxy_pool',
    },
    language: { value: 'en-CA', source: 'proxy_pool', state: 'ready', follow_proxy: true },
  },
});
const result = (id = 'a', page = 1) => ({
  bindings: [row(id)],
  pagination: { page, page_size: 50, total: 51, total_pages: 2 },
});
describe('binding region status', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.generation = 1;
    mock.page.mockResolvedValue(result());
    mock.post.mockResolvedValue({ results: [] });
  });

  it('keeps only visible failed or unconfirmed rows after the rebind refresh', async () => {
    const bindings = ['first', 'second', 'third', 'fourth'].map(row);
    mock.page
      .mockResolvedValueOnce({ bindings })
      .mockResolvedValue({ bindings: bindings.slice(0, 3) });
    mock.post.mockResolvedValue({
      results: [
        { auth_id: 'first', updated: true },
        { auth_id: 'second', updated: false },
        { auth_id: 'fourth', updated: false },
      ],
    });
    render(<ProxyBindingsPanel revision={0} onRebound={vi.fn()} />);
    fireEvent.click(await screen.findByLabelText('region_status.select_page'));
    fireEvent.click(screen.getByRole('button', { name: 'proxy_pools.rebind_selected' }));
    await waitFor(() => expect(mock.page).toHaveBeenCalledTimes(2));
    await screen.findByText('first.json');
    expect((screen.getByLabelText('first.json') as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText('second.json') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('third.json') as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText('fourth.json')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'proxy_pools.rebind_selected' }));
    await waitFor(() => expect(mock.post).toHaveBeenCalledTimes(2));
    expect(mock.post.mock.calls[1][2]).toEqual({ auth_ids: ['second', 'third'] });
  });

  it('cannot report success or refresh after an in-flight rebind is unmounted', async () => {
    let finish!: (value: unknown) => void;
    mock.post.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const onRebound = vi.fn();
    const view = render(<ProxyBindingsPanel revision={0} onRebound={onRebound} />);
    fireEvent.click(await screen.findByLabelText('region_status.select_page'));
    fireEvent.click(screen.getByRole('button', { name: 'proxy_pools.rebind_selected' }));
    view.unmount();
    await act(async () => finish({ results: [{ auth_id: 'a', updated: true }] }));
    expect(mock.notify).not.toHaveBeenCalled();
    expect(onRebound).not.toHaveBeenCalled();
  });

  it('shows independent application states and saved proxy details without requesting inference', async () => {
    render(<ProxyBindingsPanel revision={0} onRebound={() => {}} />);
    await screen.findByText('UTC');
    expect(screen.getByText('region_status.states.not_following')).toBeTruthy();
    expect(screen.getByText('en-CA')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'region_status.details' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('America/Toronto')).toBeTruthy();
    expect(within(dialog).getByText('region_status.actual_request_hint')).toBeTruthy();
    expect(mock.post).not.toHaveBeenCalled();
  });
  it('labels duplicate bindings by short hints and posts only the exact selected auth ID', async () => {
    const indexes = ['aa00112233445566', 'bb00112233445566'];
    const bindings = indexes.map((auth_index, i) => ({
      ...row('runtime-' + i),
      auth_index,
      name: 'Work',
    }));
    mock.page.mockResolvedValue({ bindings });
    render(<ProxyBindingsPanel revision={0} onRebound={() => {}} />);
    const second = await screen.findByRole('checkbox', { name: 'Work · bb00…5566' });
    const table = screen.getByRole('table');
    for (const index of indexes) expect(table.textContent).not.toContain(index);
    expect(table.textContent).not.toContain('runtime-');
    expect(within(table).getByTitle(indexes[1]).textContent).toContain('Work');
    fireEvent.click(second);
    const first = screen.getByRole('checkbox', { name: 'Work · aa00…5566' }) as HTMLInputElement;
    expect(first.checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'proxy_pools.rebind_selected' }));
    await waitFor(() =>
      expect(mock.post).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        '/proxy-bindings/rebind',
        {
          auth_ids: ['runtime-1'],
        }
      )
    );
  });
  it('keeps the full index in details and passes legacy searches through unchanged', async () => {
    const index = '0000111122223333';
    mock.page.mockResolvedValue({
      bindings: [{ ...row('account.json'), auth_index: index, name: '' }],
    });
    render(<ProxyBindingsPanel revision={0} onRebound={() => {}} />);
    fireEvent.change(screen.getByLabelText('region_status.search'), { target: { value: index } });
    await screen.findByText('account.json');
    expect(mock.page).toHaveBeenLastCalledWith(
      expect.anything(),
      1,
      index,
      expect.any(AbortSignal)
    );
    expect(screen.getByRole('table').textContent).not.toContain(index);
    fireEvent.click(screen.getByRole('button', { name: 'region_status.details' }));
    expect(within(screen.getByRole('dialog')).getByText(index)).toBeTruthy();
  });
  it('limits selection to the current page and discards old connection results', async () => {
    const view = render(<ProxyBindingsPanel revision={0} onRebound={() => {}} />);
    await screen.findByText('a.json');
    fireEvent.click(screen.getByLabelText('region_status.select_page'));
    mock.page.mockResolvedValueOnce(result('b', 2));
    fireEvent.click(screen.getByRole('button', { name: 'proxy_ip.next_page' }));
    await screen.findByText('b.json');
    expect(
      (screen.getByRole('button', { name: 'proxy_pools.rebind_selected' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    let finish!: (r: ReturnType<typeof result>) => void;
    mock.page.mockImplementationOnce(
      () =>
        new Promise((r) => {
          finish = r;
        })
    );
    fireEvent.change(screen.getByLabelText('region_status.search'), { target: { value: 'old' } });
    await waitFor(() => expect(mock.page).toHaveBeenCalledTimes(3));
    mock.generation = 2;
    mock.page.mockResolvedValue(result('new'));
    view.rerender(<ProxyBindingsPanel revision={0} onRebound={() => {}} />);
    await screen.findByText('new.json');
    await act(async () => finish(result('stale')));
    expect(screen.queryByText('stale.json')).toBeNull();
  });
});
