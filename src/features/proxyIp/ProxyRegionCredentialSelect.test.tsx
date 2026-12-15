import { Profiler } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProxyRegionCredentialSelect } from './ProxyRegionCredentialSelect';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
const lookup = vi.hoisted(() => vi.fn());
const t = vi.hoisted(() => (key: string) => key);
vi.mock('@/services/api/proxyIp', () => ({ proxyIPApi: { credentials: lookup } }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t }) }));
const connection = { apiBase: 'https://one' } as ApiClientConnectionSnapshot;
const result = (name = 'bound') => ({
  credentials: [{ name, auth_id: name, auth_index: name, provider: 'codex', bound: true }],
  pagination: { page: 1, page_size: 20, total: 1, total_pages: 1 },
});
describe('region credential selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lookup.mockResolvedValue(result());
  });
  it('defaults to bound credentials and sends filtering to the backend', async () => {
    const changed = vi.fn();
    render(<ProxyRegionCredentialSelect connection={connection} value="" onChange={changed} />);
    await screen.findByRole('option', { name: 'bound' });
    expect(lookup).toHaveBeenCalledWith(
      connection,
      expect.objectContaining({ scope: 'bound', page_size: 20 }),
      expect.any(AbortSignal)
    );
    fireEvent.change(screen.getByLabelText('region_status.filter'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('region_status.search'), {
      target: { value: 'canada' },
    });
    await waitFor(() =>
      expect(lookup).toHaveBeenLastCalledWith(
        connection,
        expect.objectContaining({ scope: 'all', search: 'canada', page: 1 }),
        expect.any(AbortSignal)
      )
    );
    expect(changed).toHaveBeenCalledWith('');
  });
  it('ignores a late result after changing connections', async () => {
    let finish!: (value: ReturnType<typeof result>) => void;
    lookup.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const view = render(
      <ProxyRegionCredentialSelect connection={connection} value="" onChange={() => {}} />
    );
    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
    const signal = lookup.mock.calls[0][2] as AbortSignal;
    view.rerender(
      <ProxyRegionCredentialSelect
        connection={{ apiBase: 'https://two' } as ApiClientConnectionSnapshot}
        value=""
        onChange={() => {}}
      />
    );
    await screen.findByRole('option', { name: 'bound' });
    await act(async () => finish(result('stale')));
    expect(signal.aborted).toBe(true);
    expect(screen.queryByRole('option', { name: 'stale' })).toBeNull();
  });
  it('uses a readable option for every credential without matching on names or short tails', async () => {
    const changed = vi.fn();
    const indexes = ['0000abba11223344', '0000bbbb11223344', '0000cccc11223344'];
    const credentials = indexes.map((auth_index, i) => ({
      name: i === 2 ? auth_index : 'Team',
      auth_id: 'internal-' + i,
      auth_index,
      provider: 'codex',
      pool: 'east',
      entry: 'Toronto',
    }));
    lookup.mockResolvedValue({ ...result(), credentials });
    const view = render(
      <ProxyRegionCredentialSelect connection={connection} value="" onChange={changed} />
    );
    const first = await screen.findByRole('option', { name: /Team.*Toronto.*#1/ });
    const second = screen.getByRole('option', { name: /Team.*Toronto.*#2/ });
    const selector = screen.getByLabelText('region_status.credential') as HTMLSelectElement;
    for (const id of indexes) expect(selector.textContent).not.toContain(id);
    expect(first.title).toBe(indexes[0]);
    expect(second.title).toBe(indexes[1]);
    fireEvent.change(selector, { target: { value: indexes[1] } });
    expect(changed).toHaveBeenCalledExactlyOnceWith(indexes[1]);
    view.rerender(
      <ProxyRegionCredentialSelect
        connection={connection}
        value="abcde123456789ab"
        onChange={changed}
      />
    );
    expect(selector.value).toBe('abcde123456789ab');
    expect(selector.title).toBe('abcde123456789ab');
    expect(selector.textContent).not.toContain('abcde123456789ab');
    expect(lookup).toHaveBeenCalledOnce();
  });
  it('uses distinct pool entries before adding technical hints', async () => {
    const credentials = ['East', 'West'].map((entry, i) => ({
      ...result().credentials[0],
      name: 'Team',
      auth_id: 'codex:apikey:00112233445' + i,
      auth_index: '000011112222333' + i,
      pool: 'Canada',
      entry,
    }));
    lookup.mockResolvedValue({ ...result(), credentials });
    render(<ProxyRegionCredentialSelect connection={connection} value="" onChange={vi.fn()} />);
    await screen.findByRole('option', { name: 'Team · Canada / East' });
    expect(screen.getByRole('option', { name: 'Team · Canada / West' })).toBeTruthy();
  });
  it('resets filters in one commit and never carries results across equivalent connection snapshots', async () => {
    const commit = vi.fn();
    const changed = vi.fn();
    const selector = (snapshot: ApiClientConnectionSnapshot) => (
      <Profiler id="selector" onRender={commit}>
        <ProxyRegionCredentialSelect connection={snapshot} value="" onChange={changed} />
      </Profiler>
    );
    const view = render(selector(connection));
    await screen.findByRole('option', { name: 'bound' });
    lookup.mockResolvedValueOnce(result('filtered'));
    fireEvent.change(screen.getByLabelText('region_status.filter'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('region_status.search'), { target: { value: 'query' } });
    expect(screen.queryByRole('option', { name: 'bound' })).toBeNull();
    await screen.findByRole('option', { name: 'filtered' });
    commit.mockClear();
    changed.mockClear();
    const next = { ...connection };
    view.rerender(selector(next));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('option', { name: 'filtered' })).toBeNull();
    expect((screen.getByLabelText('region_status.filter') as HTMLSelectElement).value).toBe(
      'bound'
    );
    expect((screen.getByLabelText('region_status.search') as HTMLInputElement).value).toBe('');
    await screen.findByRole('option', { name: 'bound' });
    expect(lookup).toHaveBeenCalledTimes(3);
    expect(lookup.mock.calls[2][0]).toBe(next);
    expect(lookup.mock.calls[2][1]).toMatchObject({ scope: 'bound', search: '', page: 1 });
    expect(changed).not.toHaveBeenCalled();
  });

  it('hides stale fallback controls while reactivating and ignores the interrupted lookup', async () => {
    let reject!: (error: unknown) => void;
    lookup
      .mockRejectedValueOnce({ status: 405 })
      .mockImplementationOnce(
        () =>
          new Promise((_, fail) => {
            reject = fail;
          })
      )
      .mockResolvedValueOnce(result('current'));
    const selector = (active: boolean, provider: string) => (
      <ProxyRegionCredentialSelect
        connection={connection}
        active={active}
        provider={provider}
        value=""
        onChange={() => {}}
      />
    );
    const view = render(selector(true, 'codex'));
    await screen.findByLabelText('proxy_ip.auth_index');
    view.rerender(selector(false, 'codex'));
    expect(screen.queryByLabelText('proxy_ip.auth_index')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    view.rerender(selector(true, 'codex'));
    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
    const previous = lookup.mock.calls[1][2] as AbortSignal;
    view.rerender(selector(true, 'chatgpt-web'));
    expect(previous.aborted).toBe(true);
    await screen.findByRole('option', { name: 'current' });
    await act(async () => reject({ status: 501 }));
    expect(screen.queryByLabelText('proxy_ip.auth_index')).toBeNull();
    expect(screen.getByRole('option', { name: 'current' })).toBeTruthy();
    expect(lookup.mock.calls[2][1].provider).toBe('chatgpt-web');
  });

  it('offers manual index input on old backends without listing all credentials', async () => {
    lookup.mockRejectedValue({ status: 404 });
    render(<ProxyRegionCredentialSelect connection={connection} value="" onChange={() => {}} />);
    await screen.findByLabelText('proxy_ip.auth_index');
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
