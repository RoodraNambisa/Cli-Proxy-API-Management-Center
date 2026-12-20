import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { authFilesApi } from '@/services/api/authFiles';
import { logsApi } from '@/services/api/logs';
import * as liveLogs from '@/services/api/liveLogs';
import { useConfigStore } from '@/stores';
import * as search from './LogSearch';
import { RuntimeLogs } from './RuntimeLogs';

const refreshStatus = vi.fn();
const viewer = (active = true) => (
  <MemoryRouter>
    <RuntimeLogs
      active={active}
      status={null}
      service="fixture"
      requestId=""
      onFiles={vi.fn()}
      onPrune={vi.fn()}
      refreshStatus={refreshStatus}
    />
  </MemoryRouter>
);
const fileResponse = (lines: string[], cursor = 'next') => ({
  lines,
  cursor,
  'line-count': lines.length,
  'latest-timestamp': 1,
});
const rows = Array.from(
  { length: 240 },
  (_, i) => '[info] ' + (i === 0 ? 'auth_index=42 ' : '') + 'row-' + i
);
beforeEach(async () => {
  await i18n.changeLanguage('en');
  localStorage.clear();
  refreshStatus.mockReset();
  useConfigStore.setState({ config: { loggingToFile: true } });
  vi.spyOn(liveLogs, 'streamLiveLogs').mockRejectedValue({ status: 404 });
  vi.spyOn(logsApi, 'fetchLogs').mockResolvedValue(fileResponse(rows));
  vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({
    files: [{ name: 'fixture.json', auth_index: '42' }],
    pagination: { enabled: true, page: 1, page_size: 100, total_pages: 1 },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function logRegion() {
  const region = await screen.findByRole('region', { name: i18n.t('logs.log_content') });
  Object.defineProperties(region, {
    clientHeight: { value: 360 },
    scrollHeight: { value: 240 * 74 },
  });
  return region;
}

it('resolves names only in the mounted structured rows, retaining the scroll anchor after an increment', async () => {
  render(viewer());
  const region = await logRegion();
  expect(screen.getByText('row-239')).toBeTruthy();
  expect(authFilesApi.listPaged).not.toHaveBeenCalled();
  fireEvent.scroll(region, { target: { scrollTop: 0 } });
  await screen.findByText('Credential: fixture.json');
  const first = screen.getByText('row-0');
  vi.mocked(logsApi.fetchLogs).mockResolvedValueOnce(fileResponse(['[warn] incremental'], 'tail'));
  await act(async () => triggerHeaderRefresh());
  expect(logsApi.fetchLogs).toHaveBeenLastCalledWith(
    { cursor: 'next', limit: 10000 },
    expect.any(AbortSignal)
  );
  expect(screen.getByText('row-0')).toBe(first);
  expect(region.scrollTop).toBe(0);
  expect(screen.queryByText('incremental')).toBeNull();
  fireEvent.scroll(region, { target: { scrollTop: 240 * 74 - 360 } });
  expect(screen.getByText('incremental')).toBeTruthy();
  fireEvent.scroll(region, { target: { scrollTop: 0 } });
  expect(screen.getByText('Credential: fixture.json')).toBeTruthy();
  expect(authFilesApi.listPaged).toHaveBeenCalledTimes(1);
  expect(refreshStatus).toHaveBeenCalledTimes(1);
});

it('aborts a pending name lookup when switching to raw rows and suppresses its late result', async () => {
  let finish!: (data: Awaited<ReturnType<typeof authFilesApi.listPaged>>) => void;
  vi.mocked(authFilesApi.listPaged).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const view = render(viewer());
  const region = await logRegion();
  fireEvent.scroll(region, { target: { scrollTop: 0 } });
  await waitFor(() => expect(authFilesApi.listPaged).toHaveBeenCalledTimes(1));
  const signal = vi.mocked(authFilesApi.listPaged).mock.calls[0][2];
  const toggle = screen.getByRole('checkbox', { name: i18n.t('logs.show_raw_logs') });
  fireEvent.click(toggle);
  expect(signal?.aborted).toBe(true);
  expect(region.querySelector('pre')?.textContent).toContain('auth_index=42');
  await act(async () =>
    finish({
      files: [{ name: 'old.json', auth_index: '42' }],
      pagination: { enabled: true, page: 1, page_size: 100 },
    })
  );
  fireEvent.click(toggle);
  await screen.findByText('Credential: fixture.json');
  expect(screen.queryByText('Credential: old.json')).toBeNull();
  expect(authFilesApi.listPaged).toHaveBeenCalledTimes(2);
  view.rerender(viewer(false));
  await act(async () => triggerHeaderRefresh());
  expect(refreshStatus).not.toHaveBeenCalled();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(1);
});

it('keeps scrolling local to the viewport and disconnects its observers when inactive or unmounted', async () => {
  const observed = new Set<Element>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private targets: Element[] = [];
      observe(node: Element) {
        this.targets.push(node);
        observed.add(node);
      }
      disconnect() {
        this.targets.forEach((node) => observed.delete(node));
      }
    }
  );
  const searchRender = vi.spyOn(search, 'LogSearch');
  vi.mocked(logsApi.fetchLogs).mockResolvedValueOnce(fileResponse(rows.slice(1)));
  const view = render(viewer());
  const region = await logRegion();
  expect(observed.has(region)).toBe(true);
  const before = searchRender.mock.calls.length;
  expect(before).toBeGreaterThan(0);
  fireEvent.scroll(region, { target: { scrollTop: 0 } });
  expect(screen.getByText('row-1')).toBeTruthy();
  fireEvent.scroll(region, { target: { scrollTop: 240 * 74 - 360 } });
  expect(screen.getByText('row-239')).toBeTruthy();
  expect(searchRender).toHaveBeenCalledTimes(before);
  view.rerender(viewer(false));
  expect(observed.has(region)).toBe(false);
  view.rerender(viewer());
  expect(observed.has(region)).toBe(true);
  view.unmount();
  expect(observed.size).toBe(0);
  expect(authFilesApi.listPaged).not.toHaveBeenCalled();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(1);
});
