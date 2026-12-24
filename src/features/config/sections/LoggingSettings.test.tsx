import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { historyStorageApi, normalizeStorageHistory } from '@/services/api/historyStorage';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { LoggingSettings } from './LoggingSettings';

const auth = useAuthStore.getState();
const config = useConfigStore.getState();
const summary = (bytes: number) =>
  normalizeStorageHistory({
    logs: { storage: { available: true, total_bytes: bytes, file_count: 2 } },
  });

function view(active: boolean) {
  return (
    <MemoryRouter>
      <LoggingSettings
        values={DEFAULT_VISUAL_VALUES}
        baselineValues={DEFAULT_VISUAL_VALUES}
        disabled={false}
        onChange={vi.fn()}
        logManagementV2Supported
        commercialActive={false}
        storageActive={active}
      />
    </MemoryRouter>
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  useAuthStore.setState({
    isAuthenticated: true,
    connectionStatus: 'connected',
    connectionGeneration: 1,
  });
});
afterEach(() => {
  useAuthStore.setState(auth);
  useConfigStore.setState(config);
});

it('only reads a visible summary and discards an old connection response', async () => {
  let finish!: (result: ReturnType<typeof summary>) => void;
  const read = vi
    .spyOn(historyStorageApi, 'getStorageHistory')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    )
    .mockResolvedValue(summary(2048));
  const { rerender } = render(view(false));
  expect(read).not.toHaveBeenCalled();
  rerender(view(true));
  expect(read).toHaveBeenCalledOnce();
  act(() => useAuthStore.setState({ connectionGeneration: 2 }));
  expect(await screen.findByText(/Log directory · 2.0 KiB/)).toBeTruthy();
  await act(async () => finish(summary(4096)));
  expect(screen.queryByText(/4.0 KiB/)).toBeNull();
  expect(screen.getByText(/Directory totals include runtime and request logs/)).toBeTruthy();
  act(() => useAuthStore.setState({ serverIdMismatch: true }));
  expect(screen.queryByText(/2.0 KiB/)).toBeNull();
  expect(read).toHaveBeenCalledTimes(2);
});

it('never invents file sizes when the history summary is missing or forbidden', async () => {
  const read = vi
    .spyOn(historyStorageApi, 'getStorageHistory')
    .mockRejectedValueOnce({ status: 403 })
    .mockResolvedValueOnce(normalizeStorageHistory({}));
  render(view(true));
  const message = i18n.t('observability_workspace.storage_unavailable');
  await screen.findByText(message);
  expect(screen.queryByText(/0 B/)).toBeNull();
  act(() => useAuthStore.setState({ connectionGeneration: 2 }));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  await screen.findByText(message);
  expect(screen.getByRole('link').getAttribute('href')).toBe('/logs?tab=files');
});
