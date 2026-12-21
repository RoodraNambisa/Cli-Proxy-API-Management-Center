import { Profiler, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CredentialRegionEditor } from './CredentialRegionEditor';
import { GlobalProxyRegionEditor } from './ProxyRegionFields';
import { TimeContextEditor } from './TimeContextEditor';
import { timeContextDefaults } from '@/domain/proxy/settings';
import { useProxyRegionCapability } from './useRegionCapability';

const mock = vi.hoisted(() => ({
  generation: 1,
  get: vi.fn(),
  timeContext: vi.fn(),
  patch: vi.fn(),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/stores', () => ({
  useAuthStore: (select: (state: unknown) => unknown) =>
    select({
      apiBase: 'fixture',
      connectionGeneration: mock.generation,
      connectionStatus: 'connected',
    }),
}));
vi.mock('@/services/api/client', () => ({
  apiClient: {
    captureConnection: () => ({ generation: mock.generation }),
    patchAtConnection: mock.patch,
  },
}));
vi.mock('@/services/api/proxyIp', () => ({ proxyIPApi: mock }));
vi.mock('@/components/config/SettingsDisclosure', () => ({
  SettingsDisclosure: ({ children }: { children: ReactNode }) => <section>{children}</section>,
}));

const ready = {
  capabilities: { proxy_region: true, credential_region: true, codex_time_context: true },
  proxy_region: { timezone: 'Asia/Tokyo', language: 'ja-JP' },
};
const disabled = (name: string) => screen.getByLabelText(name).closest('fieldset')?.disabled;

describe('region capabilities and connection changes', () => {
  beforeEach(() => {
    mock.generation = 1;
    mock.get.mockReset().mockResolvedValue(ready);
    mock.timeContext.mockReset().mockResolvedValue(ready);
    mock.patch.mockReset();
  });

  it('uses the credential editor snapshot and renders a pending change only once', async () => {
    const first = { apiBase: 'fixture', managementKey: '', timeout: 1 };
    const second = { ...first };
    const change = vi.fn();
    const commit = vi.fn();
    const editor = (connection: typeof first) => (
      <Profiler id="credential" onRender={commit}>
        <CredentialRegionEditor
          codex={false}
          connection={connection}
          value="{}"
          onChange={change}
        />
      </Profiler>
    );
    const view = render(editor(first));
    await waitFor(() => expect(disabled('time_context.web_language')).toBe(false));
    let resolve!: (response: unknown) => void;
    mock.get.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    commit.mockClear();
    view.rerender(editor(second));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(mock.get.mock.calls[1][0]).toBe(second);
    expect(disabled('time_context.web_language')).toBe(true);
    expect(screen.getByText('common.loading')).toBeTruthy();
    expect(screen.queryByText('proxy_ip.upgrade')).toBeNull();
    await act(async () => resolve({ capabilities: {} }));
    expect(screen.getByText('proxy_ip.upgrade')).toBeTruthy();
    expect(change).not.toHaveBeenCalled();
  });

  it('ignores a stale proxy capability and keeps the public hook boolean', async () => {
    let finish!: (data: typeof ready) => void;
    mock.get
      .mockImplementationOnce(
        () =>
          new Promise((done) => {
            finish = done;
          })
      )
      .mockResolvedValueOnce({ capabilities: { proxy_region: false } });
    const view = renderHook(() => useProxyRegionCapability());
    const old = mock.get.mock.calls[0][1] as AbortSignal;
    mock.generation++;
    view.rerender();
    expect(old.aborted).toBe(true);
    await act(async () => finish(ready));
    expect(view.result.current).toBe(false);
    mock.generation++;
    view.rerender();
    await waitFor(() => expect(view.result.current).toBe(true));
    expect(mock.get).toHaveBeenCalledTimes(3);
  });

  it('waits for the new time-context response without changing the controlled value', async () => {
    const change = vi.fn();
    const editor = () => (
      <MemoryRouter>
        <TimeContextEditor
          value={{ ...timeContextDefaults, mode: 'manual', timezone: 'UTC' }}
          onChange={change}
        />
      </MemoryRouter>
    );
    const view = render(editor());
    await waitFor(() => expect(disabled('time_context.timezone')).toBe(false));
    mock.generation++;
    mock.timeContext.mockRejectedValueOnce({ status: 404 });
    view.rerender(editor());
    expect(disabled('time_context.timezone')).toBe(true);
    await screen.findByText('proxy_ip.upgrade');
    expect(screen.getByDisplayValue('UTC')).toBeTruthy();
    expect(mock.timeContext).toHaveBeenLastCalledWith({ generation: 2 }, expect.any(AbortSignal));
    expect(mock.get).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
  });

  it('drops the previous draft and ignores a late save error after switching', async () => {
    let reject!: (error: Error) => void;
    mock.patch.mockImplementationOnce(
      () =>
        new Promise((_, fail) => {
          reject = fail;
        })
    );
    const view = render(<GlobalProxyRegionEditor />);
    fireEvent.change(await screen.findByDisplayValue('Asia/Tokyo'), { target: { value: 'UTC' } });
    fireEvent.click(screen.getByRole('button', { name: 'proxy_ip.manual_save' }));
    expect(mock.patch).toHaveBeenCalledWith({ generation: 1 }, '/proxy-ip', {
      'proxy-region': { timezone: 'UTC', language: 'ja-JP' },
    });
    mock.generation++;
    mock.get.mockResolvedValueOnce({ ...ready, proxy_region: { timezone: 'Europe/Paris' } });
    view.rerender(<GlobalProxyRegionEditor />);
    expect(screen.queryByDisplayValue('UTC')).toBeNull();
    expect(disabled('proxy_ip.manual_timezone')).toBe(true);
    await screen.findByDisplayValue('Europe/Paris');
    await act(async () => reject(new Error('old save')));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByDisplayValue('Europe/Paris')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'proxy_ip.manual_save' }) as HTMLButtonElement).disabled
    ).toBe(true);
  });
});
