import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChannelAccountDetails } from '@/features/authFiles/components/ChannelAccountDetails';
import { AuthFileModelProbe } from '@/features/authFiles/components/AuthFileModelProbe';
import { useChannelProviders } from '@/hooks/useChannelProviders';
import { useAuthStore } from '@/stores/useAuthStore';
import { authFilesApi } from '@/services/api/authFiles';
import { apiClient } from '@/services/api/client';
import { oauthApi } from '@/services/api/oauth';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, options?: { value?: string }) => options?.value ?? key,
  }),
}));

const initial = useAuthStore.getState();

describe('optional channel providers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState(initial);
  });

  it('shares discovery across editors and ignores late results from a previous connection', async () => {
    let resolve!: (models: { id: string }[]) => void;
    const first = new Promise<{ id: string }[]>((finish) => {
      resolve = finish;
    });
    const definitions = vi
      .spyOn(authFilesApi, 'getModelDefinitions')
      .mockImplementation(() => first);
    useAuthStore.setState({ connectionStatus: 'connected', connectionGeneration: 1 });
    const { result, unmount } = renderHook(() => [useChannelProviders(), useChannelProviders()]);
    expect(definitions).toHaveBeenCalledTimes(3);
    expect(result.current[0].enabled).toEqual([]);
    definitions.mockImplementation(async (channel) => {
      if (channel === 'copilot') throw new Error('unavailable');
      return [{ id: channel === 'meta' ? 'muse-test' : '  ' }];
    });
    act(() => useAuthStore.setState({ connectionGeneration: 2 }));
    await waitFor(() => expect(result.current[1].supports('meta')).toBe(true));
    expect(definitions).toHaveBeenCalledTimes(6);
    await act(async () => {
      resolve([{ id: 'ignored' }]);
    });
    for (const providers of result.current) {
      expect(providers.enabled.map(({ value }) => value)).toEqual(['meta']);
      expect(providers.oauth.some(({ value }) => value === 'meta')).toBe(true);
      expect(providers.runtime.some(({ value }) => value === 'meta')).toBe(true);
      expect(providers.supports('copilot')).toBe(false);
      expect(providers.supports('xai')).toBe(true);
    }
    unmount();
  });

  it('uses the web callback mode for Devin and plain device URLs for Copilot and Meta', async () => {
    const origin = { apiBase: 'https://mock.invalid', timeout: 1000, managementKey: 'fake' };
    const get = vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({});
    for (const channel of ['copilot', 'devin', 'meta'] as const) {
      await oauthApi.startAuth(channel, undefined, undefined, origin);
      expect(get).toHaveBeenLastCalledWith(origin, '/' + channel + '-auth-url', {
        params: channel === 'devin' ? { is_webui: true } : undefined,
      });
    }
    const cancel = vi.spyOn(apiClient, 'deleteAtConnection').mockResolvedValue({});
    await oauthApi.cancelAuth('old', origin);
    expect(cancel).toHaveBeenCalledWith(origin, '/oauth-session', { params: { state: 'old' } });
  });

  it('renders only known account fields and valid remaining percentages', () => {
    const file = {
      name: 'fixture.json',
      api_key: 'private',
      refresh_token: 'secret',
      user_name: 'example',
      plan: 'Pro',
      quota_signals: {
        daily_quota_remaining_percent: '0%',
        weekly_quota_remaining_percent: '101%',
      },
    };
    const view = render(<ChannelAccountDetails file={file} provider="devin" />);
    expect(view.container.textContent).toBe('example · Pro · 0%');
    view.rerender(
      <ChannelAccountDetails
        file={{ ...file, subs_tier_name: 'Plus', is_subs_active: false }}
        provider="meta"
      />
    );
    expect(view.container.textContent).toBe('Plus · auth_files.meta_inactive');
    view.rerender(
      <ChannelAccountDetails
        file={{ ...file, account_type: 'oauth', account: 'fixture' }}
        provider="copilot"
      />
    );
    expect(view.container.textContent).toBe('fixture');
    view.rerender(
      <ChannelAccountDetails
        file={{ ...file, account_type: 'api_key', account: 'private' }}
        provider="copilot"
      />
    );
    expect(view.container.textContent).toBe('');
  });

  it('keeps Decisions models out of ordinary chat probes', () => {
    render(
      <AuthFileModelProbe
        fileName="fixture.json"
        provider="copilot"
        models={[{ id: 'copilot/chat' }, { id: 'copilot/decide', supports_decisions: true }]}
      />
    );
    expect(screen.getByRole('button', { name: 'model_probe.test copilot/chat' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'model_probe.test copilot/decide' })).toBeNull();
  });
});
