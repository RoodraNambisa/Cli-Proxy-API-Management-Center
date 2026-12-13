import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { apiClient } from '@/services/api/client';
import { SERVER_ID_HEADER } from '@/services/api/serverIdentity';
import { useAuthStore, useNotificationStore } from '@/stores';
import { copyToClipboard } from '@/utils/clipboard';
import { VersionPanel } from './VersionPanel';

vi.mock('@/utils/clipboard', () => ({ copyToClipboard: vi.fn() }));

const id = 'cfdba273-668f-4b9d-b88b-28ad0bcf4d74';
const initial = useAuthStore.getState();
const notifications = useNotificationStore.getState();
const credentials = {
  apiBase: 'https://fixture.invalid',
  managementAccessPath: '',
  managementKey: 'fixture-only',
};
beforeEach(async () => {
  vi.stubGlobal('__APP_VERSION__', 'fixture-ui');
  await i18n.changeLanguage('en');
  apiClient.setConfig(credentials, { expectedServerId: id });
  useAuthStore.setState({
    ...credentials,
    isAuthenticated: true,
    connectionStatus: 'connected',
    serverId: id,
    serverIdPersistent: null,
  });
  useNotificationStore.setState({ showNotification: vi.fn() });
  vi.mocked(copyToClipboard).mockReset();
});
afterEach(() => {
  cleanup();
  useAuthStore.setState(initial, true);
  useNotificationStore.setState(notifications, true);
  apiClient.disconnect();
  vi.unstubAllGlobals();
});

it('shows the full ID, reports temporary persistence and copies exactly that value', async () => {
  const probe = vi.spyOn(apiClient, 'get').mockImplementationOnce(async (url) => {
    apiClient.verifyResponse(
      apiClient.captureConnection(),
      { [SERVER_ID_HEADER]: id },
      200,
      { 'server-id': id, persistent: false },
      url
    );
    return {} as never;
  });
  vi.mocked(copyToClipboard).mockResolvedValue(true);
  render(<VersionPanel canWrite />);
  expect(probe).toHaveBeenCalledWith(
    '/server/server-id',
    expect.objectContaining({ signal: expect.any(AbortSignal) })
  );
  expect(screen.getByText(id).getAttribute('dir')).toBe('ltr');
  expect(await screen.findByText(/Temporary ID/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Copy server ID' }));
  expect(copyToClipboard).toHaveBeenCalledWith(id);
  await waitFor(() =>
    expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
      'Server ID copied.',
      'success'
    )
  );
});

it('keeps the header value on a missing endpoint and reports clipboard failures', async () => {
  vi.spyOn(apiClient, 'get').mockRejectedValueOnce(
    Object.assign(new Error('fixture'), { status: 404 })
  );
  vi.mocked(copyToClipboard).mockResolvedValue(false);
  render(<VersionPanel canWrite />);
  expect(screen.getByText(id)).toBeTruthy();
  expect(screen.queryByText(/Temporary ID/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Copy server ID' }));
  await waitFor(() =>
    expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
      expect.stringContaining('manually'),
      'error'
    )
  );
});

it('does not announce an obsolete clipboard result after a connection change', async () => {
  let done!: (ok: boolean) => void;
  const copy = new Promise<boolean>((resolve) => {
    done = resolve;
  });
  vi.mocked(copyToClipboard).mockReturnValue(copy);
  useAuthStore.setState({ serverIdPersistent: true });
  render(<VersionPanel canWrite />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy server ID' }));
  await act(async () => {
    useAuthStore.setState((s) => ({
      connectionGeneration: s.connectionGeneration + 1,
      serverId: null,
      connectionStatus: 'disconnected',
    }));
    done(true);
    await copy;
  });
  expect(useNotificationStore.getState().showNotification).not.toHaveBeenCalled();
  expect(screen.queryByText(id)).toBeNull();
});

it('labels the pinned ID as previous while quarantined, without making another request', () => {
  useAuthStore.setState({ serverIdMismatch: true });
  const probe = vi.spyOn(apiClient, 'get').mockRejectedValue(new Error('unexpected request'));
  render(<VersionPanel canWrite />);
  expect(screen.getByText('Previous server ID')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toMatch(/reconnect/);
  expect(screen.getByText(id)).toBeTruthy();
  expect(probe).not.toHaveBeenCalled();
});
