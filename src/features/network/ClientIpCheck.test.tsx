import { fireEvent, render, screen, act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { ClientIpCheck } from './ClientIpCheck';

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
  expect(screen.getByText(forwarded.client_ip)).toBeTruthy();
  expect(screen.getByText('X-Forwarded-For')).toBeTruthy();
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

it.each([
  ['no_forwarding', { has_forwarded_for: false }],
  ['unlisted_peer', { peer_listed: false }],
  ['same_peer', { has_real_ip: true }],
])('explains an unchanged address for %s', async (key, flags) => {
  vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
    ...forwarded,
    ...flags,
    client_ip: forwarded.peer_ip,
    restart_required: true,
  });
  render(<ClientIpCheck />);
  click();
  expect(await screen.findByText(label(key))).toBeTruthy();
  expect(screen.getByText(label('restart_needed'))).toBeTruthy();
});
it('clears the previous address on an invalid reply', async () => {
  vi.spyOn(apiClient, 'get')
    .mockResolvedValueOnce(forwarded)
    .mockResolvedValueOnce({ client_ip: 'invalid' });
  render(<ClientIpCheck />);
  click();
  await screen.findByText(forwarded.client_ip);
  click();
  expect((await screen.findByRole('alert')).textContent).toBe(label('check_failed'));
  expect(screen.queryByText(forwarded.client_ip)).toBeNull();
});
