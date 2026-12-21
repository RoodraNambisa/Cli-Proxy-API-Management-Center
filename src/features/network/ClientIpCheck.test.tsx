import { fireEvent, render, screen, act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { ClientIpCheck } from './ClientIpCheck';
import { NetworkSettingsEditor } from './NetworkSettingsEditor';
import { defaultNetwork } from '@/domain/network/settings';

const forwarded = {
  peer_ip: '192.0.2.8',
  client_ip: '198.51.100.7',
  peer_listed: true,
  has_forwarded_for: true,
  has_real_ip: false,
  restart_required: false,
};
const action = () => screen.getByRole('button', { name: i18n.t('network_settings.check_ip') });
const click = () => fireEvent.click(action());
const label = (id: string) => i18n.t('network_settings.' + id);

beforeEach(async () => {
  await i18n.changeLanguage('en');
  useAuthStore.setState({
    connectionStatus: 'connected',
    connectionGeneration: 21,
    serverIdMismatch: false,
  });
  useConfigStore.setState({ config: { raw: { 'client-ip-check-supported': true } } });
});
afterEach(() => vi.restoreAllMocks());

it('fetches only after a click and drops an old connection observation on reconnect', async () => {
  const read = vi.spyOn(apiClient, 'get').mockResolvedValueOnce(forwarded);
  render(<ClientIpCheck />);
  expect(read).not.toHaveBeenCalled();
  click();
  await screen.findByText(forwarded.peer_ip);
  expect(screen.getAllByRole('term').map((item) => item.textContent)).toEqual([
    label('client_ip'),
    label('peer_ip'),
    label('forwarded'),
  ]);
  expect(screen.getAllByRole('definition').map((item) => item.textContent)).toEqual([
    forwarded.client_ip,
    forwarded.peer_ip,
    'X-Forwarded-For',
  ]);
  expect(screen.queryByText(label('zeabur_auto'))).toBeNull();
  expect(read).toHaveBeenCalledWith('/network/client-ip', { signal: expect.any(AbortSignal) });
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.close') }));
  expect(screen.queryByText(forwarded.peer_ip)).toBeNull();
  let finish!: (data: unknown) => void;
  read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  click();
  const signal = read.mock.calls[1][1]?.signal;
  act(() => useAuthStore.setState({ connectionGeneration: 22 }));
  expect(signal?.aborted).toBe(true);
  await act(async () => finish(forwarded));
  expect(screen.queryByText(forwarded.client_ip)).toBeNull();
  act(() => useConfigStore.setState({ config: { raw: {} } }));
  expect(screen.queryByRole('button')).toBeNull();
});

it('shows Zeabur detection without filling in the trusted proxy list', async () => {
  vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
    ...forwarded,
    zeabur_auto: true,
    has_real_ip: true,
    restart_required: true,
  });
  const onChange = vi.fn();
  render(
    <NetworkSettingsEditor
      value={defaultNetwork}
      onChange={onChange}
      focusTarget="config-network-settings"
    />
  );
  click();
  expect(await screen.findByText(label('zeabur_auto'))).toBeTruthy();
  expect(screen.getByText('X-Forwarded-For · X-Real-IP')).toBeTruthy();
  expect(screen.getByText(label('restart_needed'))).toBeTruthy();
  expect(screen.queryByText(label('zeabur_real_ip_only'))).toBeNull();
  expect(screen.getByLabelText(label('proxies'))).toHaveProperty('value', '');
  expect(onChange).not.toHaveBeenCalled();
});

it.each(['zh-CN', 'zh-TW', 'en', 'ru'])(
  'distinguishes received X-Real-IP from trusted X-Forwarded-For on Zeabur in %s',
  async (locale) => {
    await i18n.changeLanguage(locale);
    vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      ...forwarded,
      zeabur_auto: true,
      client_ip: forwarded.peer_ip,
      has_forwarded_for: false,
      has_real_ip: true,
    });
    render(<ClientIpCheck />);
    click();
    const mode = await screen.findByText(label('zeabur_auto'));
    expect(mode.textContent).toContain('X-Forwarded-For');
    expect(screen.getByText('X-Real-IP')).toBeTruthy();
    expect(screen.getByText(label('zeabur_real_ip_only')).textContent).toContain('X-Real-IP');
    expect(screen.queryByText(label('same_peer'))).toBeNull();
    expect(screen.queryByText(label('no_forwarding'))).toBeNull();
  }
);

it.each([
  ['no_forwarding', { has_forwarded_for: false }],
  ['unlisted_peer', { peer_listed: false }],
  ['unlisted_peer', { peer_listed: false, zeabur_auto: true }],
  ['same_peer', { has_real_ip: true }],
  ['same_peer', { zeabur_auto: false, has_forwarded_for: false, has_real_ip: true }],
  ['same_peer', { zeabur_auto: true, has_real_ip: true }],
])('explains an unchanged address for %s with %j', async (key, flags) => {
  vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
    ...forwarded,
    ...flags,
    client_ip: forwarded.peer_ip,
    restart_required: true,
  });
  render(<ClientIpCheck />);
  click();
  expect(await screen.findByText(label(key))).toBeTruthy();
  const auto = 'zeabur_auto' in flags && flags.zeabur_auto;
  expect(screen.queryByText(label('zeabur_auto')) !== null).toBe(auto);
  expect(screen.queryByText(label('zeabur_real_ip_only'))).toBeNull();
  expect(screen.getByText(label('restart_needed'))).toBeTruthy();
});

it.each([{ client_ip: 'invalid' }, { ...forwarded, zeabur_auto: 'true' }])(
  'clears the previous address on an invalid reply %#',
  async (invalid) => {
    vi.spyOn(apiClient, 'get').mockResolvedValueOnce(forwarded).mockResolvedValueOnce(invalid);
    render(<ClientIpCheck />);
    click();
    await screen.findByText(forwarded.client_ip);
    click();
    expect((await screen.findByRole('alert')).textContent).toBe(label('check_failed'));
    expect(screen.queryByText(forwarded.client_ip)).toBeNull();
  }
);
