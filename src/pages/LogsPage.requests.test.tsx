import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { PageTransitionLayerContext } from '@/components/common/PageTransitionLayer';
import { useAuthStore, useConfigStore } from '@/stores';
import {
  logsApi,
  type LogStatus,
  type RequestLogItem,
  type RequestLogPage,
} from '@/services/api/logs';
import { apiClient } from '@/services/api/client';
import { configFileApi } from '@/services/api/configFile';
import { usageApi } from '@/services/api/usage';
import { authFilesApi } from '@/services/api/authFiles';
import * as stream from '@/services/api/liveLogs';
import * as download from '@/utils/download';
import { RequestLogs } from '@/features/logViewer/RequestLogs';
import { LogsPage } from './LogsPage';

vi.mock('@/features/requestCapture/RequestCapturePanel', () => ({
  RequestCapturePanel: ({ active }: { active: boolean }) => (
    <div data-testid="capture" data-active={active} />
  ),
}));

const status: LogStatus = {
  request_log: true,
  request_error_log: false,
  commercial_mode: true,
  file_logging_enabled: false,
  live_logs_enabled: false,
  mode: 'off',
  retention_days: 7,
  max_total_size_mb: 1024,
  error_max_files: 0,
  request_retention_days: 0,
  request_max_total_size_mb: 0,
  available: true,
  indexing: false,
  scanned_at: '2026-12-14T01:00:00Z',
  total_bytes: 8192,
  free_bytes: 1048576,
  groups: {
    main: { count: 0, bytes: 0 },
    request: { count: 1, bytes: 4096 },
    error: { count: 1, bytes: 2048 },
    temporary: { count: 1, bytes: 1024 },
    other: { count: 1, bytes: 1024 },
  },
};
const item: RequestLogItem = {
  id: 'opaque/1',
  kind: 'request',
  request_id: 'cafe0001',
  status: 200,
  timestamp: status.scanned_at,
  path: '/v1/messages',
  model: 'fixture',
  bytes: 4096,
  indexed: true,
  auth_index: 'first',
};
const page: RequestLogPage = { items: [item], total: 1, indexing: false };
const preview = { matched_files: 3, matched_bytes: 120, protected_files: 2, version: 'v1' };
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const modal = () => within(screen.getByRole('dialog'));
const modalClick = (name: string | RegExp) =>
  fireEvent.click(modal().getByRole('button', { name }));
function Location() {
  const location = useLocation();
  return <div data-testid="url">{location.pathname + location.search}</div>;
}
const tree = (entry: string, current = true) => (
  <MemoryRouter initialEntries={[entry]}>
    <PageTransitionLayerContext.Provider
      value={{
        isCurrentLayer: current,
        status: current ? 'current' : 'stacked',
        isAnimating: false,
      }}
    >
      <LogsPage />
    </PageTransitionLayerContext.Provider>
    <Location />
  </MemoryRouter>
);
const show = (entry = '/logs?tab=files') => render(tree(entry));

beforeEach(async () => {
  await i18n.changeLanguage('en');
  window.localStorage.clear();
  useAuthStore.setState({
    connectionStatus: 'connected',
    apiBase: 'http://fixture.test',
    serverIdMismatch: false,
  });
  useConfigStore.setState({ config: null });
  vi.spyOn(logsApi, 'status').mockResolvedValue(status);
  vi.spyOn(logsApi, 'requests').mockResolvedValue(page);
  vi.spyOn(logsApi, 'request').mockResolvedValue({
    item,
    parts: [
      { id: 'in', label: 'Incoming', bytes: 204800 },
      { id: 'out', label: 'Outgoing', bytes: 70 },
    ],
  });
  vi.spyOn(logsApi, 'part').mockResolvedValue({
    text: 'safe fragment',
    next_offset: 62301,
    truncated: true,
  });
  vi.spyOn(logsApi, 'previewPrune').mockResolvedValue(preview);
  vi.spyOn(logsApi, 'prune').mockResolvedValue({
    ...preview,
    removed_files: 2,
    removed_bytes: 100,
    failed_files: 1,
  });
  vi.spyOn(logsApi, 'exportRequest').mockResolvedValue({ data: new Blob(['redacted']) } as Awaited<
    ReturnType<typeof logsApi.exportRequest>
  >);
  vi.spyOn(logsApi, 'downloadRequestLogById').mockResolvedValue({
    data: new Blob(['original']),
  } as Awaited<ReturnType<typeof logsApi.downloadRequestLogById>>);
  vi.spyOn(logsApi, 'fetchErrorLogs').mockResolvedValue({ files: [] });
  vi.spyOn(logsApi, 'fetchLogs').mockResolvedValue({
    lines: [],
    'line-count': 0,
    'latest-timestamp': 0,
  });
  vi.spyOn(logsApi, 'clearLogs').mockResolvedValue({});
  vi.spyOn(stream, 'streamLiveLogs').mockImplementation(async (_, callbacks, signal) => {
    callbacks.onOpen?.();
    await new Promise<void>((done) =>
      signal.addEventListener('abort', () => done(), { once: true })
    );
  });
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({ items: [] });
  vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue({ names: {} });
  vi.spyOn(authFilesApi, 'list').mockResolvedValue({ files: [] });
  vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
});

test('keeps capture mounted across tabs and stops it while hidden or on a stacked route', async () => {
  const view = show('/logs?tab=capture');
  const capture = screen.getByTestId('capture');
  expect(capture.dataset.active).toBe('true');
  expect(logsApi.status).not.toHaveBeenCalled();
  view.rerender(tree('/logs?tab=capture', false));
  expect(capture.dataset.active).toBe('false');
  view.rerender(tree('/logs?tab=capture'));
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  fireEvent(document, new Event('visibilitychange'));
  expect(capture.dataset.active).toBe('false');
  hidden.mockReturnValue(false);
  fireEvent(document, new Event('visibilitychange'));
  expect(capture.dataset.active).toBe('true');
  click('Runtime logs');
  await screen.findByText(/Runtime logging is off/);
  expect(capture.dataset.active).toBe('false');
  expect(logsApi.fetchLogs).not.toHaveBeenCalled();
  expect(stream.streamLiveLogs).not.toHaveBeenCalled();
  expect(logsApi.requests).not.toHaveBeenCalled();
  click('Request logs');
  await screen.findByText(item.request_id);
  expect(screen.getByTestId('url').textContent).toBe('/logs?tab=files');
  click('Request capture');
  expect(screen.getByTestId('capture')).toBe(capture);
  expect(capture.dataset.active).toBe('true');
  const read = vi.spyOn(configFileApi, 'fetchConfigYaml').mockResolvedValue('debug: false\n');
  const previousReads = vi.mocked(logsApi.status).mock.calls.length;
  click('Log settings');
  await screen.findByLabelText('Request file policy', {}, { timeout: 4000 });
  expect(screen.getByTestId('url').textContent).toBe('/logs?tab=capture');
  expect(screen.getByTestId('capture')).toBe(capture);
  expect(read).toHaveBeenCalledOnce();
  expect(logsApi.status).toHaveBeenCalledTimes(previousReads);
  modalClick('Full log settings');
  expect(screen.getByTestId('url').textContent).toBe('/config?section=config-logging');
});

test('returns focus to the header and preserves the active list after closing settings', async () => {
  const read = vi.spyOn(configFileApi, 'fetchConfigYaml').mockResolvedValue('debug: false\n');
  show();
  await screen.findByText(item.request_id);
  const trigger = button('Log settings');
  fireEvent.click(trigger);
  await screen.findByLabelText('Request file policy', {}, { timeout: 4000 });
  modalClick('Cancel');
  expect(document.activeElement).toBe(trigger);
  expect(screen.getByTestId('url').textContent).toBe('/logs?tab=files');
  expect(screen.getByText(item.request_id)).toBeTruthy();
  expect(logsApi.status).toHaveBeenCalledOnce();
  expect(logsApi.requests).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledOnce();
});

test('browses historical files with writes disabled, filters with local dates, and pages by opaque cursor', async () => {
  vi.mocked(logsApi.requests).mockResolvedValue({
    ...page,
    items: [{ ...item, indexed: false }],
    next_cursor: 'opaque/next+&',
    partial: true,
    indexing: true,
  });
  show('/logs?tab=files&request_id=cafe0001');
  await screen.findByText(/Commercial mode disables/);
  await screen.findByText(item.request_id);
  expect(logsApi.requests).toHaveBeenCalledWith(
    { kind: 'all', limit: 50, request_id: item.request_id },
    expect.any(AbortSignal)
  );
  expect(screen.getByText(/Indexing in progress/)).toBeTruthy();
  expect(screen.getByText(/Filters may miss/)).toBeTruthy();
  expect(screen.getByText(/Free disk space 1 MiB/)).toBeTruthy();
  expect(logsApi.part).not.toHaveBeenCalled();
  expect(authFilesApi.list).not.toHaveBeenCalled();
  click('Error files');
  await waitFor(() =>
    expect(logsApi.requests).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'error' }),
      expect.any(AbortSignal)
    )
  );
  fireEvent.click(screen.getByText('Filters', { selector: 'summary' }));
  const from = '2026-12-13T12:00';
  const to = '2026-12-14T14:10';
  change('Keyword', ' query ');
  change('Model', 'model-1');
  vi.mocked(apiClient.postAtConnection).mockResolvedValue({
    names: { 'auth-1': { name: 'North team', priority: 5, provider: 'codex' } },
    total: 1,
    indexes: ['auth-1'],
  });
  click('Credential');
  fireEvent.click(await modal().findByRole('button', { name: /North team/ }));
  change('Path', '/v1/responses');
  change('HTTP status', '503');
  change('From', to);
  change('To', from);
  expect(button('Search')).toHaveProperty('disabled', true);
  change('From', from);
  change('To', to);
  click('Search');
  const query = {
    kind: 'error',
    limit: 50,
    request_id: 'cafe0001',
    q: 'query',
    model: 'model-1',
    auth_index: 'auth-1',
    path: '/v1/responses',
    status: 503,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
  };
  await waitFor(() =>
    expect(logsApi.requests).toHaveBeenLastCalledWith(query, expect.any(AbortSignal))
  );
  expect(screen.getByTestId('url').textContent).toBe('/logs?tab=files&request_id=cafe0001');
  vi.mocked(logsApi.requests).mockResolvedValueOnce({
    ...page,
    items: [{ ...item, request_id: 'second' }],
  });
  click('Next');
  await screen.findByText('second');
  expect(logsApi.requests).toHaveBeenLastCalledWith(
    { ...query, cursor: 'opaque/next+&' },
    expect.any(AbortSignal)
  );
  click('Previous');
  await screen.findByText(item.request_id);
  expect(logsApi.requests).toHaveBeenLastCalledWith(query, expect.any(AbortSignal));
  click(i18n.t('logs.clear_filters'));
  await waitFor(() =>
    expect(logsApi.requests).toHaveBeenLastCalledWith(
      { kind: 'all', limit: 50 },
      expect.any(AbortSignal)
    )
  );
});

function showFiles(requestId = item.request_id, logStatus: LogStatus | null = status) {
  const onCapture = vi.fn();
  const onRevoked = vi.fn();
  render(
    <RequestLogs
      active
      requestId={requestId}
      status={logStatus}
      revision={0}
      refreshStatus={vi.fn()}
      onPrune={vi.fn()}
      onCapture={onCapture}
      onRevoked={onRevoked}
    />
  );
  return { onCapture, onRevoked };
}

const emptyPage: RequestLogPage = { items: [], total: 0, indexing: false };

test('only reports an absent body after a complete, unfiltered lookup of a full local ID', async () => {
  vi.mocked(logsApi.requests).mockResolvedValueOnce(page).mockResolvedValue(emptyPage);
  const { onCapture } = showFiles();
  await screen.findByText(item.request_id);
  click('Error files');
  await screen.findByText('No matching request files');
  expect(screen.queryByText(/No saved body/)).toBeNull();
  click('All');
  await screen.findByText(/No saved body/);
  change('Keyword', 'extra');
  click('Search');
  await screen.findByText('No matching request files');
  expect(screen.queryByText(/No saved body/)).toBeNull();
  change('Keyword', '');
  change('Request ID', '  ' + localId + '  ');
  click('Search');
  await screen.findByText(/No saved body/);
  change('Request ID', 'unsent');
  click('Request capture');
  expect(onCapture).toHaveBeenCalledWith(localId);
});

test.each([{ partial: true }, { indexing: true }, { total: 1, next_cursor: 'more' }])(
  'avoids a missing-body claim for incomplete results %o',
  async (incomplete) => {
    vi.mocked(logsApi.requests).mockResolvedValue({ ...emptyPage, ...incomplete });
    const { onCapture } = showFiles();
    await screen.findByText('No matching request files');
    expect(screen.queryByText(/No saved body/)).toBeNull();
    click('Request capture');
    expect(onCapture).toHaveBeenCalledWith(item.request_id);
  }
);

test('does not forward a prefix or a private value from the file search', async () => {
  vi.mocked(logsApi.requests).mockResolvedValue(emptyPage);
  const { onCapture } = showFiles('cafe');
  await screen.findByText('No matching request files');
  expect(screen.queryByText(/No saved body/)).toBeNull();
  click('Request capture');
  expect(onCapture).toHaveBeenCalledWith(undefined);
  change('Request ID', 'sk-fixture');
  click('Search');
  await screen.findByText('No matching request files');
  expect(screen.queryByText(/No saved body/)).toBeNull();
  click('Request capture');
  expect(onCapture.mock.calls).toEqual([[undefined], [undefined]]);
});

test('carries the lookup ID even when the directory is unavailable', async () => {
  const { onCapture } = showFiles(item.request_id, {
    ...status,
    available: false,
    directory_missing: true,
  });
  expect(screen.queryByText(/No saved body/)).toBeNull();
  click('Request capture');
  expect(onCapture).toHaveBeenCalledWith(item.request_id);
  expect(logsApi.requests).not.toHaveBeenCalled();
});

test('loads one exact TPS on opening a file and reuses it across sections', async () => {
  vi.mocked(usageApi.getUsageDetails).mockResolvedValue({
    has_more: false,
    next_offset: 2,
    details: [
      { request_id: item.request_id + '-other', tps: 95.25 },
      { request_id: item.request_id, request_path: item.path, model: item.model, tps: 12.25 },
    ],
  });
  show();
  const file = await screen.findByText(item.request_id);
  expect(usageApi.getUsageDetails).not.toHaveBeenCalled();
  fireEvent.click(file);
  const metric = await modal().findByTitle(i18n.t('throughput.hint'));
  expect(metric.textContent).toBe(i18n.t('throughput.tps') + ' 12.25');
  expect(usageApi.getUsageDetails).toHaveBeenCalledWith(
    { request_id: item.request_id, image_aggregation_role: 'all', limit: 2 },
    { signal: expect.any(AbortSignal) }
  );
  expect(logsApi.part).not.toHaveBeenCalled();
  modalClick(/Incoming/);
  await screen.findByText('safe fragment');
  modalClick(/Outgoing/);
  await screen.findByText('safe fragment');
  expect(usageApi.getUsageDetails).toHaveBeenCalledOnce();
});

test('loads the directory first, uses server offsets, discards old segments and downloads only the selected redacted file', async () => {
  show();
  fireEvent.click(await screen.findByText(item.request_id));
  await screen.findByText(/Select a section/);
  expect(logsApi.request).toHaveBeenCalledWith(item.id, expect.any(AbortSignal));
  expect(logsApi.part).not.toHaveBeenCalled();
  modalClick(/Incoming/);
  await screen.findByText('safe fragment');
  expect(logsApi.part).toHaveBeenCalledWith(item.id, 'in', 0, expect.any(AbortSignal));
  let finish!: () => void;
  vi.mocked(logsApi.part).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ text: 'late fragment', truncated: false });
      })
  );
  modalClick('Next');
  const read = vi.mocked(logsApi.part).mock.calls[1];
  expect(read[2]).toBe(62301);
  vi.mocked(logsApi.part).mockResolvedValueOnce({
    text: 'never display',
    omitted_reason: 'unreadable',
    truncated: false,
  });
  modalClick(/Outgoing/);
  expect(read[3]?.aborted).toBe(true);
  await screen.findByText(/unreadable/);
  await act(async () => finish());
  expect(screen.queryByText('late fragment')).toBeNull();
  expect(screen.queryByText('never display')).toBeNull();
  modalClick('Download redacted copy');
  await waitFor(() => expect(download.downloadBlob).toHaveBeenCalledOnce());
  expect(logsApi.exportRequest).toHaveBeenCalledWith(item.id, expect.any(AbortSignal));
  expect(logsApi.downloadRequestLogById).not.toHaveBeenCalled();
  expect(await vi.mocked(download.downloadBlob).mock.calls[0][0].blob.text()).toBe('redacted');
  modalClick(/Incoming/);
  await screen.findByText('safe fragment');
  modalClick('End');
  await waitFor(() =>
    expect(logsApi.part).toHaveBeenLastCalledWith(item.id, 'in', 139264, expect.any(AbortSignal))
  );
  expect(JSON.stringify(window.localStorage)).not.toContain('safe fragment');
});

async function openIncoming() {
  const callbacks = showFiles();
  fireEvent.click(await screen.findByText(item.request_id));
  await screen.findByText(/Select a section/);
  modalClick(/Incoming/);
  return callbacks;
}

test.each(['truncated', 'partial'])('keeps safe text and the %s file warning', async (reason) => {
  vi.mocked(logsApi.part).mockResolvedValueOnce({
    text: 'verified section',
    truncated: reason === 'truncated',
    omitted_reason: reason,
  });
  await openIncoming();
  await screen.findByText('verified section');
  expect(modal().getByText('Content truncated')).toBeTruthy();
  expect(modal().queryByText(/Summary only/)).toBeNull();
});

test.each([25000, 50000])('aligns computed offsets for %i Chinese characters', async (count) => {
  const bytes = count * 3;
  vi.mocked(logsApi.request).mockResolvedValueOnce({
    item,
    parts: [{ id: 'in', label: 'Incoming', bytes }],
  });
  vi.mocked(logsApi.part).mockImplementation(async (_, __, offset) => {
    if (offset % 3) throw Object.assign(new Error('Invalid boundary'), { status: 400 });
    const next = offset + 65535;
    return {
      text: 'aligned ' + offset,
      next_offset: next < bytes ? next : undefined,
      truncated: false,
    };
  });
  await openIncoming();
  await screen.findByText('aligned 0');
  modalClick('End');
  const end = bytes - 65535;
  await screen.findByText('aligned ' + end);
  expect(modal().getByText(end.toLocaleString() + ' B', { exact: false })).toBeTruthy();
  expect(modal().getByRole('button', { name: 'End' })).toHaveProperty('disabled', true);
  const offsets = () => vi.mocked(logsApi.part).mock.calls.map((call) => call[2]);
  expect(offsets()).toEqual([0, end - 1, end]);
  modalClick('Previous');
  const previous = Math.max(0, end - 65535);
  await screen.findByText('aligned ' + previous);
  if (previous) {
    expect(offsets().slice(-2)).toEqual([previous - 1, previous]);
    modalClick('Next');
    await screen.findByText('aligned ' + end);
    modalClick('Previous');
    await screen.findByText('aligned ' + previous);
    expect(offsets().slice(-2)).toEqual([end, previous]);
  }
});

test('adjusts at most three bytes on 400 and never guesses around server or zero offsets', async () => {
  await openIncoming();
  await screen.findByText('safe fragment');
  vi.mocked(logsApi.part).mockRejectedValue({ status: 400 });
  modalClick('Next');
  await screen.findByText(/Could not load log data/);
  modalClick('End');
  await screen.findByText(/Could not load log data/);
  modalClick('Start');
  await screen.findByText(/Could not load log data/);
  expect(vi.mocked(logsApi.part).mock.calls.map((call) => call[2])).toEqual([
    0, 62301, 139264, 139265, 139266, 139267, 0,
  ]);
});

test.each([400, 403])(
  'ignores a late %i after switching sections during a jump',
  async (status) => {
    const { onRevoked } = await openIncoming();
    await screen.findByText('safe fragment');
    let rejectJump!: () => void;
    vi.mocked(logsApi.part).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectJump = () => reject({ status });
        })
    );
    modalClick('End');
    vi.mocked(logsApi.part).mockResolvedValueOnce({ text: 'new section', truncated: false });
    modalClick(/Outgoing/);
    await screen.findByText('new section');
    await act(async () => rejectJump());
    expect(vi.mocked(logsApi.part).mock.calls[1][3]?.aborted).toBe(true);
    expect(logsApi.part).toHaveBeenCalledTimes(3);
    expect(onRevoked).not.toHaveBeenCalled();
    expect(modal().getByText('new section')).toBeTruthy();
  }
);

test('a rate limit does not change a calculated offset or revoke the file', async () => {
  const { onRevoked } = await openIncoming();
  await screen.findByText('safe fragment');
  vi.mocked(logsApi.part).mockRejectedValueOnce({ status: 429 });
  modalClick('End');
  await screen.findByText(/Too many requests/);
  expect(logsApi.part).toHaveBeenCalledTimes(2);
  expect(onRevoked).not.toHaveBeenCalled();
  modalClick('Retry');
  await screen.findByText('safe fragment');
  expect(vi.mocked(logsApi.part).mock.calls.map((call) => call[2])).toEqual([0, 139264, 139264]);
});

test('revokes an open preview and its directory when the redacted export is denied', async () => {
  vi.mocked(logsApi.exportRequest).mockRejectedValueOnce({ status: 403 });
  const { onRevoked } = await openIncoming();
  await screen.findByText('safe fragment');
  modalClick('Download redacted copy');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByText('safe fragment')).toBeNull();
  expect(screen.queryByText(/Incoming/)).toBeNull();
  expect(screen.queryByText('Download redacted copy')).toBeNull();
  expect(vi.mocked(logsApi.part).mock.calls[0][3]?.aborted).toBe(true);
  expect(onRevoked).toHaveBeenCalledOnce();
  expect(download.downloadBlob).not.toHaveBeenCalled();
});

test('a denied section cancels even an in-flight export that resolves late', async () => {
  vi.mocked(logsApi.part).mockRejectedValueOnce({ status: 401 });
  let finish!: () => void;
  vi.mocked(logsApi.exportRequest).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () =>
          resolve({ data: new Blob(['late']) } as Awaited<
            ReturnType<typeof logsApi.exportRequest>
          >);
      })
  );
  const { onRevoked } = showFiles();
  fireEvent.click(await screen.findByText(item.request_id));
  await screen.findByText(/Select a section/);
  modalClick('Download redacted copy');
  modalClick(/Incoming/);
  await waitFor(() => expect(onRevoked).toHaveBeenCalledOnce());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(vi.mocked(logsApi.exportRequest).mock.calls[0][1]?.aborted).toBe(true);
  await act(async () => finish());
  expect(download.downloadBlob).not.toHaveBeenCalled();
});

test('a denied file directory closes immediately without opening the original', async () => {
  vi.mocked(logsApi.request).mockRejectedValueOnce({ status: 403 });
  const { onRevoked } = showFiles();
  fireEvent.click(await screen.findByText(item.request_id));
  await waitFor(() => expect(onRevoked).toHaveBeenCalledOnce());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(logsApi.part).not.toHaveBeenCalled();
  expect(logsApi.downloadRequestLogById).not.toHaveBeenCalled();
});

test('closing the details or changing connection invalidates pending reads and downloads', async () => {
  vi.mocked(logsApi.part).mockImplementation(() => new Promise(() => {}));
  vi.mocked(logsApi.exportRequest).mockImplementation(() => new Promise(() => {}));
  show();
  fireEvent.click(await screen.findByText(item.request_id));
  await screen.findByText(/Select a section/);
  modalClick(/Incoming/);
  const close = modal().getAllByRole('button', { name: 'Close' });
  fireEvent.click(close[close.length - 1]);
  expect(vi.mocked(logsApi.part).mock.calls[0][3]?.aborted).toBe(true);
  fireEvent.click(screen.getByText(item.request_id));
  await screen.findByText(/Select a section/);
  modalClick(/Outgoing/);
  modalClick('Download redacted copy');
  act(() =>
    useAuthStore.setState((state) => ({ connectionGeneration: state.connectionGeneration + 1 }))
  );
  expect(vi.mocked(logsApi.part).mock.calls[1][3]?.aborted).toBe(true);
  expect(vi.mocked(logsApi.exportRequest).mock.calls[0][1]?.aborted).toBe(true);
  expect(screen.queryByRole('dialog')).toBeNull();
  await screen.findByText(item.request_id);
});

test('binds deletion to a validated preview, invalidates edits, re-previews after conflict, and reports partial removal', async () => {
  vi.mocked(logsApi.prune).mockRejectedValueOnce({ status: 409 });
  show();
  await screen.findByText(item.request_id);
  click('Clean up history');
  expect(modal().getByRole('button', { name: 'Preview cleanup' })).toHaveProperty('disabled', true);
  change('Older than (days)', '3.5');
  expect(modal().getByRole('button', { name: 'Preview cleanup' })).toHaveProperty('disabled', true);
  change('Older than (days)', '7');
  modalClick('Preview cleanup');
  await screen.findByText(/To delete · 3 · 120 B/);
  expect(screen.getByText(/Protected files · 2/)).toBeTruthy();
  expect(logsApi.previewPrune).toHaveBeenCalledWith(
    { kind: 'request', older_than_days: 7, max_storage_megabytes: 0 },
    expect.any(AbortSignal)
  );
  expect(logsApi.prune).not.toHaveBeenCalled();
  fireEvent.change(modal().getByRole('combobox'), { target: { value: 'error' } });
  expect(screen.queryByRole('button', { name: 'Permanently delete' })).toBeNull();
  fireEvent.click(modal().getByRole('checkbox'));
  modalClick('Preview cleanup');
  await screen.findByText(/To delete/);
  const body = { kind: 'error', older_than_days: 0, max_storage_megabytes: 0, all: true };
  expect(logsApi.previewPrune).toHaveBeenLastCalledWith(body, expect.any(AbortSignal));
  modalClick('Permanently delete');
  await screen.findByText(/Files changed/);
  expect(logsApi.prune).toHaveBeenCalledWith({ ...body, version: 'v1' }, expect.any(AbortSignal));
  expect(screen.queryByRole('button', { name: 'Permanently delete' })).toBeNull();
  vi.mocked(logsApi.previewPrune).mockResolvedValueOnce({ ...preview, version: 'v2' });
  const refreshed = { ...item, id: 'opaque/2', request_id: 'cafe0002' };
  vi.mocked(logsApi.requests).mockResolvedValueOnce({ ...page, items: [refreshed] });
  modalClick('Preview cleanup');
  await screen.findByText(/To delete/);
  modalClick('Permanently delete');
  await screen.findByText('Deleted · 2 · 100 B');
  expect(screen.getByText('Failed to delete · 1')).toBeTruthy();
  expect(logsApi.prune).toHaveBeenLastCalledWith(
    { ...body, version: 'v2' },
    expect.any(AbortSignal)
  );
  expect(logsApi.clearLogs).not.toHaveBeenCalled();
  // The dialog publishes its result before the list's refresh effect runs.
  await screen.findByText(refreshed.request_id);
  expect(screen.queryByText(item.request_id)).toBeNull();
  expect(logsApi.requests).toHaveBeenCalledTimes(2);
  expect(logsApi.status).toHaveBeenCalledTimes(2);
});

test('failure to probe permissions never unlocks legacy downloads or file listing', async () => {
  vi.mocked(logsApi.status).mockRejectedValueOnce({ status: 403 });
  show();
  await screen.findByText(/Log access denied/);
  expect(logsApi.fetchErrorLogs).not.toHaveBeenCalled();
  expect(logsApi.requests).not.toHaveBeenCalled();
  expect(screen.queryByText('Download original')).toBeNull();
  click('Retry');
  await screen.findByText(item.request_id);
});

test('a denied original download closes the legacy confirmation and requests revalidation', async () => {
  vi.mocked(logsApi.downloadRequestLogById).mockRejectedValueOnce({ status: 403 });
  const { onRevoked } = showFiles(item.request_id, null);
  click('Download original');
  modalClick('Download original');
  await waitFor(() => expect(onRevoked).toHaveBeenCalledOnce());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(download.downloadBlob).not.toHaveBeenCalled();
});

test('old servers require confirmation even for a deep link with the ID prefilled', async () => {
  vi.mocked(logsApi.status).mockRejectedValue({ status: 404 });
  show('/logs?tab=files&request_id=cafe0001');
  await screen.findByDisplayValue('cafe0001');
  click('Download original');
  expect(logsApi.downloadRequestLogById).not.toHaveBeenCalled();
  expect(modal().getByText(/sensitive/)).toBeTruthy();
  modalClick('Download original');
  await waitFor(() =>
    expect(logsApi.downloadRequestLogById).toHaveBeenCalledWith(
      item.request_id,
      expect.any(AbortSignal)
    )
  );
  expect(logsApi.requests).not.toHaveBeenCalled();
});

test.each([
  ['zh-CN', '运行日志', '请求抓取', '请求日志', '日志设置'],
  ['zh-TW', '執行日誌', '請求擷取', '請求日誌', '日誌設定'],
  ['ru', 'Журнал работы', 'Захват запросов', 'Журнал запросов', 'Настройки журналов'],
])('renders the four local navigation labels in %s', async (language, ...labels) => {
  await i18n.changeLanguage(language);
  show('/logs?tab=capture');
  for (const label of labels) expect(button(label)).toBeTruthy();
});

function withRuntime(line: string) {
  vi.mocked(logsApi.status).mockResolvedValue({ ...status, file_logging_enabled: true });
  vi.mocked(logsApi.fetchLogs).mockResolvedValue({
    lines: [line],
    'line-count': 1,
    'latest-timestamp': 123,
    cursor: 'file-1',
  });
}

const localId = '84f99a2a-fdf7-49ca-b359-009ec670f113';
const detail = {
  request_id: localId,
  request_method: 'POST',
  request_path: '/v1/messages',
  auth_index: 'auth-1',
  timestamp: '2026-12-14T01:00:01Z',
  model: 'right-model',
};

test('matches only full local IDs across turns and opens request files by the same ID even when writing is off', async () => {
  withRuntime('[2026-12-14T01:00:00Z] [' + localId + '] [info] POST /v1/responses 200');
  vi.mocked(usageApi.getUsageDetails).mockResolvedValue({
    items: [
      { ...detail, request_id: '84f99a2a', upstream_request_id: localId, model: 'wrong-upstream' },
      { ...detail, request_id: undefined, client_request_id: localId, model: 'wrong-client' },
      { ...detail, request_id: localId + '-other', model: 'wrong-prefix', tps: 91.25 },
      { ...detail, model: 'second-turn', timestamp: '2026-12-14T01:00:03Z', tps: 14.75 },
      {
        ...detail,
        tps: 12.25,
        execution: { attempts: 2 },
        attempt_details: [
          { number: 1, outcome: 'failed', status_code: 503, error_code: 'unavailable' },
          { number: 2, outcome: 'success', status_code: 200 },
        ],
      },
    ],
  });
  show('/logs?tab=run');
  fireEvent.click(await screen.findByRole('button', { name: 'Trace' }));
  await screen.findByText('right-model');
  expect(modal().getAllByText('Exact request ID')).toHaveLength(2);
  expect(modal().getByText('second-turn')).toBeTruthy();
  const speeds = modal().getAllByTitle(i18n.t('throughput.hint'));
  expect(speeds.map((node) => node.textContent)).toEqual([
    i18n.t('throughput.tps') + ' 12.25',
    i18n.t('throughput.tps') + ' 14.75',
  ]);
  expect(usageApi.getUsageDetails).toHaveBeenCalledOnce();
  expect(modal().queryByText(/wrong-/)).toBeNull();
  expect(modal().getByText(/#1 · 503/)).toBeTruthy();
  expect(usageApi.getUsageDetails).toHaveBeenCalledWith(
    { request_id: localId, limit: 50, image_aggregation_role: 'all' },
    { signal: expect.any(AbortSignal) }
  );
  expect(authFilesApi.list).not.toHaveBeenCalled();
  modalClick('Find request logs');
  await waitFor(() =>
    expect(logsApi.requests).toHaveBeenCalledWith(
      { request_id: localId, kind: 'all', limit: 50 },
      expect.any(AbortSignal)
    )
  );
  expect(logsApi.downloadRequestLogById).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('does not replace an ignored ID filter with a path estimate', async () => {
  withRuntime('[2026-12-14T01:00:00Z] [' + localId + '] [info] POST /v1/messages 200');
  vi.mocked(usageApi.getUsageDetails).mockResolvedValue({
    items: [{ ...detail, request_id: 'another-id' }],
  });
  show('/logs');
  fireEvent.click(await screen.findByRole('button', { name: 'Trace' }));
  await screen.findByText('No usage records with this request ID.');
  expect(modal().getByText(/Only this page of results was checked/)).toBeTruthy();
  expect(screen.queryByText('right-model')).toBeNull();
  expect(usageApi.getUsageDetails).toHaveBeenCalledOnce();
  expect(authFilesApi.list).not.toHaveBeenCalled();
});

test('estimates missing IDs only with an exact normalized path, matching metadata and a bounded time range', async () => {
  withRuntime('[2026-12-14T01:00:00Z] [info] POST /v1/messages?stream=true 200');
  vi.mocked(usageApi.getUsageDetails).mockResolvedValue({
    items: [
      { ...detail, request_path: '/v1/messages/other', model: 'unrelated-path' },
      { ...detail, request_method: 'GET', model: 'unrelated-method' },
      { ...detail, timestamp: '2026-12-14T02:00:01Z', model: 'unrelated-time' },
      detail,
    ],
  });
  show('/logs');
  fireEvent.click(await screen.findByRole('button', { name: 'Trace' }));
  await screen.findByText('right-model');
  expect(modal().getByText(/Possible matches by path and time/)).toBeTruthy();
  expect(modal().queryByTitle(i18n.t('throughput.hint'))).toBeNull();
  expect(modal().queryByText(/unrelated/)).toBeNull();
  expect(modal().queryByRole('button', { name: 'Find request logs' })).toBeNull();
  expect(usageApi.getUsageDetails).toHaveBeenCalledWith(
    {
      request_path: '/v1/messages',
      limit: 50,
      from: '2026-12-14T00:59:00.000Z',
      to: '2026-12-14T01:01:00.000Z',
    },
    { signal: expect.any(AbortSignal) }
  );
});

test('rejects a late usage response after changing server', async () => {
  withRuntime('[2026-12-14T01:00:00Z] [' + localId + '] [info] POST /v1/responses 200');
  let resolve!: () => void;
  vi.mocked(usageApi.getUsageDetails).mockImplementation(
    () =>
      new Promise((finish) => {
        resolve = () => finish({ items: [detail] });
      })
  );
  show('/logs');
  fireEvent.click(await screen.findByRole('button', { name: 'Trace' }));
  const signal = vi.mocked(usageApi.getUsageDetails).mock.calls[0][1]?.signal;
  act(() => useAuthStore.setState({ apiBase: 'http://second.test' }));
  expect(signal?.aborted).toBe(true);
  await act(async () => resolve());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('right-model')).toBeNull();
});

test('uses the effective source and remembers a manual choice for this service only', async () => {
  vi.mocked(logsApi.status).mockResolvedValue({
    ...status,
    live_logs_enabled: true,
    file_logging_enabled: true,
  });
  const first = show('/logs');
  await waitFor(() => expect(stream.streamLiveLogs).toHaveBeenCalledOnce());
  click('File');
  await waitFor(() => expect(logsApi.fetchLogs).toHaveBeenCalledOnce());
  expect(vi.mocked(stream.streamLiveLogs).mock.calls[0][2].aborted).toBe(true);
  first.unmount();
  show('/logs');
  await waitFor(() => expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2));
  expect(stream.streamLiveLogs).toHaveBeenCalledOnce();
  act(() => useAuthStore.setState({ apiBase: 'http://other.test' }));
  await waitFor(() => expect(stream.streamLiveLogs).toHaveBeenCalledTimes(2));
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2);
});

test('a details failure cannot open an original download and large previews are rejected', async () => {
  vi.mocked(logsApi.request).mockRejectedValueOnce({ status: 410 });
  vi.mocked(logsApi.part).mockResolvedValueOnce({ text: '超'.repeat(24000), truncated: false });
  show();
  fireEvent.click(await screen.findByText(item.request_id));
  await screen.findByText(/Record expired/);
  expect(usageApi.getUsageDetails).not.toHaveBeenCalled();
  expect(modal().getByRole('button', { name: 'Download redacted copy' })).toHaveProperty(
    'disabled',
    true
  );
  modalClick('Retry');
  await screen.findByText(/Select a section/);
  modalClick(/Incoming/);
  await screen.findByText(/Could not load log data/);
  expect(modal().queryByText(/超/)).toBeNull();
  expect(logsApi.downloadRequestLogById).not.toHaveBeenCalled();
});

test('sends one exact Usage request through the actual query adapter and verifies marked results', async () => {
  withRuntime('[2026-12-14T01:00:00Z] [' + localId + '] [info] POST /v1/responses 200');
  vi.mocked(usageApi.getUsageDetails).mockRestore();
  const get = vi.spyOn(apiClient, 'get').mockResolvedValue({
    request_id_supported: true,
    has_more: true,
    next_offset: 50,
    items: [detail, { ...detail, request_id: 'different', model: 'wrong-record' }],
  });
  show('/logs');
  fireEvent.click(await screen.findByRole('button', { name: 'Trace' }));
  await screen.findByText('right-model');
  expect(modal().queryByText('wrong-record')).toBeNull();
  expect(modal().queryByText(/ID filtering is unconfirmed/)).toBeNull();
  expect(get).toHaveBeenCalledOnce();
  expect(get).toHaveBeenCalledWith(
    '/usage/details',
    expect.objectContaining({
      params: expect.objectContaining({
        request_id: localId,
        limit: 50,
        offset: 0,
        image_aggregation_role: 'all',
      }),
      signal: expect.any(AbortSignal),
    })
  );
  expect(authFilesApi.list).not.toHaveBeenCalled();
});

test('deep-linked file lines only match the local request ID and can be opened without request logging', async () => {
  withRuntime('');
  vi.mocked(logsApi.fetchLogs).mockResolvedValue({
    lines: [
      '[info] upstream_request_id=' + localId + ' ignored-upstream',
      '[12345678] [info] ignored-other ' + localId,
      '[' + localId + '] [info] correct-row',
    ],
    'line-count': 3,
    'latest-timestamp': 123,
    cursor: 'offset-3',
  });
  show('/logs?tab=run&request_id=' + localId);
  await screen.findByText('correct-row');
  expect(screen.queryByText(/ignored-/)).toBeNull();
  click('Find request logs ' + localId);
  await waitFor(() =>
    expect(logsApi.requests).toHaveBeenCalledWith(
      { request_id: localId, kind: 'all', limit: 50 },
      expect.any(AbortSignal)
    )
  );
  expect(logsApi.downloadRequestLogById).not.toHaveBeenCalled();
});

test('sends a live deep link through the structured request_id filter', async () => {
  vi.mocked(logsApi.status).mockResolvedValue({ ...status, live_logs_enabled: true });
  show('/logs?tab=run&request_id=' + localId);
  await waitFor(() =>
    expect(stream.streamLiveLogs).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: localId, contains: '' }),
      expect.anything(),
      expect.any(AbortSignal)
    )
  );
  expect(logsApi.fetchLogs).not.toHaveBeenCalled();
});

test('an API generation change between preview and confirmation never submits a deletion', async () => {
  const snapshot = vi.spyOn(apiClient, 'captureConnection').mockReturnValue({
    apiBase: 'http://fixture.test',
    managementKey: '',
    timeout: 1000,
    generation: 10,
  });
  show();
  await screen.findByText(item.request_id);
  click('Clean up history');
  fireEvent.click(modal().getByRole('checkbox'));
  modalClick('Preview cleanup');
  await screen.findByText(/To delete/);
  snapshot.mockReturnValue({
    apiBase: 'http://fixture.test',
    managementKey: '',
    timeout: 1000,
    generation: 12,
  });
  modalClick('Permanently delete');
  expect(logsApi.prune).not.toHaveBeenCalled();
  expect(modal().getByText(/Record expired/)).toBeTruthy();
});

test('does not authorize a cleanup without a usable version or matching files', async () => {
  vi.mocked(logsApi.previewPrune)
    .mockResolvedValueOnce({ ...preview, version: '' })
    .mockResolvedValueOnce({ ...preview, matched_files: 0, matched_bytes: 0 });
  show();
  await screen.findByText(item.request_id);
  click('Clean up history');
  change('Keep up to (MiB)', '128');
  modalClick('Preview cleanup');
  await screen.findByRole('alert');
  expect(modal().queryByRole('button', { name: 'Permanently delete' })).toBeNull();
  modalClick('Preview cleanup');
  await screen.findByText(/To delete/);
  expect(modal().getByRole('button', { name: 'Permanently delete' })).toHaveProperty(
    'disabled',
    true
  );
  expect(logsApi.prune).not.toHaveBeenCalled();
});

test('the runtime cleanup action previews protected main files and never calls legacy DELETE', async () => {
  withRuntime('[info] only-runtime');
  show('/logs');
  await screen.findByText('only-runtime');
  click('Clean up history');
  change('Older than (days)', '3');
  modalClick('Preview cleanup');
  await screen.findByText(/To delete/);
  expect(logsApi.previewPrune).toHaveBeenCalledWith(
    { kind: 'main', older_than_days: 3, max_storage_megabytes: 0 },
    expect.any(AbortSignal)
  );
  expect(logsApi.clearLogs).not.toHaveBeenCalled();
  act(() => useAuthStore.setState({ managementAccessPath: '/another-path' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await screen.findByText('only-runtime');
});

test('unavailable Usage does not report a missing file or prevent file lookup', async () => {
  withRuntime('[2026-12-14T01:00:00Z] [' + localId + '] [info] POST /v1/responses 200');
  vi.mocked(usageApi.getUsageDetails).mockRejectedValue({ status: 404 });
  show('/logs');
  fireEvent.click(await screen.findByRole('button', { name: 'Trace' }));
  await screen.findByText(i18n.t('logs.trace_usage_load_error'));
  expect(modal().queryByText(/File missing/)).toBeNull();
  modalClick('Find request logs');
  await waitFor(() =>
    expect(logsApi.requests).toHaveBeenCalledWith(
      { request_id: localId, limit: 50, kind: 'all' },
      expect.any(AbortSignal)
    )
  );
  expect(usageApi.getUsageDetails).toHaveBeenCalledOnce();
});
