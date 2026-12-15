import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { LogsPage } from '@/pages/LogsPage';
import { apiClient } from '@/services/api/client';
import { LogTraceDialog } from '@/features/logViewer/LogTraceDialog';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { authFilesApi } from '@/services/api/authFiles';
import { logsApi, type LogsResponse, type LogStatus } from '@/services/api/logs';
import { usageApi } from '@/services/api/usage';
import * as liveLogs from '@/services/api/liveLogs';
import * as download from '@/utils/download';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';

const renderLogs = (entry = '/logs') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <LogsPage />
    </MemoryRouter>
  );

const button = (name: string) => screen.getByRole('button', { name });
const streams = () => vi.mocked(liveLogs.streamLiveLogs).mock.calls;
const renderLive = async () => {
  renderLogs();
  await waitFor(() => expect(streams()).toHaveLength(1));
  return streams()[0];
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const selectFile = () => {
  window.localStorage.setItem('logsPage.liveEnabled', 'false');
  useConfigStore.setState({ config: { loggingToFile: true } });
};

type NamePage = Awaited<ReturnType<typeof authFilesApi.listPaged>>;
const namePage = (files: NamePage['files']): NamePage => ({
  files,
  total: files.length,
  pagination: { enabled: true, page: 1, page_size: 100, total_pages: 1 },
});

const runtimeStatus = (level?: 'safe' | 'full', live = true, main = 0) => ({
  diagnostics_detail_level: level,
  live_logs_enabled: live,
  file_logging_enabled: false,
  request_log: false,
  request_error_log: false,
  commercial_mode: false,
  mode: 'off' as const,
  retention_days: 0,
  max_total_size_mb: 0,
  error_max_files: 0,
  request_retention_days: 0,
  request_max_total_size_mb: 0,
  available: true,
  indexing: false,
  scanned_at: '2026-12-14T00:00:00Z',
  total_bytes: main * 100,
  groups: {
    main: { count: main, bytes: main * 100 },
    request: { count: 0, bytes: 0 },
    error: { count: 0, bytes: 0 },
    other: { count: 0, bytes: 0 },
    temporary: { count: 0, bytes: 0 },
  },
});

const advance = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(async () => {
  await i18n.changeLanguage('en');
  // A missing status endpoint selects the legacy server contract.
  vi.spyOn(logsApi, 'status').mockRejectedValue({ status: 404 });
  vi.spyOn(liveLogs, 'streamLiveLogs').mockImplementation(async (_query, callbacks, signal) => {
    callbacks.onOpen?.();
    await new Promise<void>((resolve) =>
      signal.addEventListener('abort', () => resolve(), { once: true })
    );
  });
  window.localStorage.clear();
  window.localStorage.setItem('logsPage.liveEnabled', 'true');
  useAuthStore.setState({
    connectionStatus: 'connected',
    apiBase: 'http://fixture.test',
    managementKey: 'fixture-management',
  });
  useConfigStore.setState({ config: { loggingToFile: false } });
  vi.spyOn(authFilesApi, 'list').mockResolvedValue({ files: [] });
  vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue(
    namePage([{ name: 'my-current-credential.json', auth_index: 'hash-fixture' }])
  );
  vi.spyOn(logsApi, 'fetchLogs').mockResolvedValue({
    lines: [],
    'line-count': 0,
    'latest-timestamp': 0,
  });
  vi.spyOn(logsApi, 'clearLogs').mockResolvedValue(undefined);
  vi.spyOn(apiClient, 'postAtConnection').mockRejectedValue({ status: 404 });
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({ items: [] });
});

afterEach(() => {
  vi.useRealTimers();
  useNotificationStore.getState().hideConfirmation();
});

const sendEvent = (cursor: number, message = 'quota exhausted', authName?: string) =>
  act(() => {
    streams().at(-1)![1].onEvent({
      cursor,
      timestamp: '2026-09-12T19:46:37.274802484Z',
      level: 'warning',
      request_id: 'a5c2bae8',
      provider: 'codex',
      auth_index: 'hash-fixture',
      auth_name: authName,
      status: 429,
      code: 'usage_limit_reached',
      message,
      response_body: '{"error":{"message":"quota exhausted"}}',
    });
  });

const firstId = '1000000000abc123';
const secondId = '2000000000def456';
const missingId = '3000000000fed321';

const lookupUrl = '/routing/credential-options';

function mockDirectory() {
  const team = { name: 'Team', provider: 'codex', priority: 1 };
  const entries = new Map([
    [firstId, team],
    [secondId, team],
  ]);
  return vi.mocked(apiClient.postAtConnection).mockImplementation(async (_, url, body) => {
    if (url !== lookupUrl) throw new Error('Unexpected request');
    const { indexes, search } = body as { indexes?: string[]; search?: string };
    if (indexes) {
      return { names: Object.fromEntries([...entries].filter(([id]) => indexes.includes(id))) };
    }
    if (search !== 'Team') return { names: {}, indexes: [], total: 0 };
    return { names: Object.fromEntries(entries), indexes: [...entries.keys()], total: entries.size };
  });
}

async function pickSecondCredential() {
  fireEvent.click(button('Credential'));
  const dialog = within(await screen.findByRole('dialog', { name: 'Credential' }));
  fireEvent.change(dialog.getByRole('searchbox'), { target: { value: 'Team' } });
  const second = await dialog.findByRole('button', { name: /Team · …def456/ });
  expect(dialog.getByRole('button', { name: /Team · …abc123/ })).toBeTruthy();
  fireEvent.click(second);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(button('Credential').title).toBe(secondId);
}

test('applies only the chosen ID in live filters and keeps it independent of text search', async () => {
  const directory = mockDirectory();
  renderLogs('/logs?tab=run&auth_index=' + firstId);
  await waitFor(() => expect(streams()[0]?.[0].authIndex).toBe(firstId));
  fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
  expect(button('Credential').title).toBe(firstId);
  await pickSecondCredential();
  expect(directory).toHaveBeenCalledWith(
    expect.anything(),
    lookupUrl,
    { page: 1, page_size: 20, search: 'Team' },
    expect.objectContaining({ signal: expect.any(AbortSignal) })
  );
  await waitFor(() =>
    expect(streams().at(-1)?.[0]).toMatchObject({ authIndex: secondId, contains: '' })
  );
  fireEvent.click(button('Clear Filters'));
  await waitFor(() => expect(streams().at(-1)?.[0].authIndex).toBe(''));
  expect(button('Credential').title).toBe('');
});

const item = {
  id: 'file1',
  request_id: 'a5c2bae8',
  timestamp: '2026-12-14T00:00:00Z',
  kind: 'request' as const,
  bytes: 1024,
  auth_index: firstId,
  indexed: true,
};

test('resolves just the visible request page, reuses its names and submits the single ID', async () => {
  const directory = mockDirectory();
  vi.mocked(logsApi.status).mockResolvedValue(runtimeStatus());
  const requests = vi.spyOn(logsApi, 'requests').mockResolvedValue({
    total: 4,
    indexing: false,
    next_cursor: 'next',
    items: [item, { ...item, id: 'file2', auth_index: secondId }, { ...item, id: 'file3' }],
  });
  vi.spyOn(logsApi, 'request').mockResolvedValue({ item, parts: [] });
  renderLogs('/logs?tab=files&request_id=' + item.request_id);
  const list = await screen.findByRole('list');
  await within(list).findByText(/Team · …def456/);
  expect(directory.mock.calls.map(([, url, data]) => [url, data])).toEqual([
    [lookupUrl, { indexes: [firstId, secondId] }],
  ]);
  expect(list.textContent).not.toContain(firstId);
  expect(list.textContent).not.toContain(secondId);
  expect(within(list).getAllByText(/Team · …abc123/)).toHaveLength(2);
  fireEvent.click(within(list).getAllByRole('button')[0]);
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText('Team · …abc123').title).toContain(firstId);
  expect(directory).toHaveBeenCalledOnce();
  fireEvent.click(dialog.getByText('Close'));
  directory.mockClear();
  requests.mockResolvedValueOnce({
    total: 4,
    indexing: false,
    items: [{ ...item, id: 'file4', auth_index: missingId }],
  });
  fireEvent.click(button('Next'));
  await screen.findByText(/…fed321/);
  expect(directory.mock.calls.map(([, , data]) => data)).toEqual([{ indexes: [missingId] }]);
  fireEvent.click(screen.getByText('Filters', { selector: 'summary' }));
  await pickSecondCredential();
  expect(requests).toHaveBeenCalledTimes(2);
  fireEvent.click(button('Search'));
  await waitFor(() =>
    expect(requests).toHaveBeenLastCalledWith(
      { kind: 'all', limit: 50, request_id: item.request_id, auth_index: secondId },
      expect.any(AbortSignal)
    )
  );
  expect(authFilesApi.list).not.toHaveBeenCalled();
  expect(authFilesApi.listPaged).not.toHaveBeenCalled();
});

test('uses the verified file credential when indexing finishes after the list request', async () => {
  const directory = mockDirectory();
  vi.mocked(logsApi.status).mockResolvedValue(runtimeStatus());
  vi.spyOn(logsApi, 'requests').mockResolvedValue({
    total: 1,
    indexing: true,
    items: [{ ...item, auth_index: undefined, indexed: false }],
  });
  vi.spyOn(logsApi, 'request').mockResolvedValue({ item, parts: [] });
  renderLogs('/logs?tab=files');
  fireEvent.click(await screen.findByText(item.request_id));
  const dialog = within(await screen.findByRole('dialog'));
  expect((await dialog.findByText('Team')).title).toContain(firstId);
  expect(directory.mock.calls.map(([, , data]) => data)).toEqual([{ indexes: [firstId] }]);
});

test('allows a legacy ID on a server without a directory and preserves the request link', async () => {
  vi.mocked(logsApi.status).mockResolvedValue(runtimeStatus());
  const requests = vi.spyOn(logsApi, 'requests').mockResolvedValue({
    total: 0,
    indexing: false,
    items: [],
  });
  renderLogs('/logs?tab=files&request_id=' + item.request_id + '&auth_index=' + firstId);
  await waitFor(() => expect(requests).toHaveBeenCalledOnce());
  expect(requests.mock.calls[0][0]).toMatchObject({ auth_index: firstId });
  fireEvent.click(button('Credential'));
  const dialog = within(await screen.findByRole('dialog'));
  const search = dialog.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'auth-1' } });
  await dialog.findByText(i18n.t('routing_credentials.load_error'));
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(button('Credential').title).toBe('auth-1');
  expect(requests).toHaveBeenCalledOnce();
  fireEvent.click(button('Search'));
  await waitFor(() =>
    expect(requests).toHaveBeenLastCalledWith(
      { kind: 'all', limit: 50, request_id: item.request_id, auth_index: 'auth-1' },
      expect.any(AbortSignal)
    )
  );
});

test('shares one trace lookup across matches and retries, preferring the recorded identity', async () => {
  const directory = vi.mocked(apiClient.postAtConnection).mockResolvedValue({
    names: {
      [secondId]: { name: 'Backup channel', provider: 'codex', priority: 1 },
      '42': { name: 'Old account', provider: 'codex', priority: 1 },
    },
  });
  const request_id = 'a5c2bae8';
  vi.mocked(usageApi.getUsageDetails).mockResolvedValue({
    items: [
      { request_id: 'unrelated', auth_index: 'ignored', tps: 900 },
      { request_id, auth_index: 'sk-fixture-private' },
      { request_id, auth_index: 42 },
      {
        request_id,
        auth_index: firstId,
        execution: { attempts: 3 },
        tps: 87.5,
        attempt_details: [
          { number: 1, outcome: 'failed', auth_index: secondId, status_code: 503 },
          { number: 2, outcome: 'failed', auth_index: missingId, status_code: 429 },
          { number: 3, outcome: 'success', auth_index: firstId, status_code: 200 },
        ],
      },
    ],
  });
  render(
    <LogTraceDialog
      line={{
        raw: '',
        message: '',
        requestId: request_id,
        authIndex: firstId,
        authName: 'then.json',
      }}
      onClose={vi.fn()}
      onFiles={vi.fn()}
    />
  );
  await screen.findByText('Old account');
  expect(screen.getByText('TPS 87.5')).toBeTruthy();
  expect(screen.queryByText('TPS 900')).toBeNull();
  expect(directory.mock.calls.map(([, url, data]) => [url, data])).toEqual([
    [lookupUrl, { indexes: [secondId, missingId, '42'] }],
  ]);
  expect(screen.getByText('#1 · Backup channel · 503').title).toContain(secondId);
  expect(screen.getByText('#2 · …fed321 · 429')).toBeTruthy();
  expect(screen.getByText('#3 · then.json · 200')).toBeTruthy();
  expect(screen.getAllByText('then.json')).toHaveLength(2);
  const text = screen.getByRole('dialog').textContent;
  for (const value of [firstId, secondId, missingId, 'sk-fixture-private']) {
    expect(text).not.toContain(value);
  }
  expect(screen.queryByTitle(/sk-fixture-private/)).toBeNull();
});

test('shows explicit request identity and resolves legacy credential indexes by file name', async () => {
  await renderLive();
  expect(authFilesApi.list).not.toHaveBeenCalled();
  expect(authFilesApi.listPaged).not.toHaveBeenCalled();
  sendEvent(1);
  const request = await screen.findByRole('button', { name: 'Find request logs a5c2bae8' });
  expect(request.textContent).toBe('Request ID · a5c2bae8');
  await screen.findByText('Credential: my-current-credential.json');
  expect(screen.getByText('WARN')).toBeTruthy();
  expect(screen.getByText('429')).toBeTruthy();
  expect(screen.getByText('Error response details')).toBeTruthy();
  expect(screen.getByText('{"error":{"message":"quota exhausted"}}')).toBeTruthy();
  expect(logsApi.fetchLogs).not.toHaveBeenCalled();
  expect(screen.queryByText('logging to file disabled')).toBeNull();
  sendEvent(2, 'captured account', 'name-at-request-time.json');
  await screen.findByText('Credential: name-at-request-time.json');
  expect(authFilesApi.list).not.toHaveBeenCalled();
  expect(authFilesApi.listPaged).toHaveBeenCalledOnce();
  expect(authFilesApi.listPaged).toHaveBeenCalledWith(
    { page: 1, pageSize: 100 },
    undefined,
    expect.any(AbortSignal)
  );
});

test('uses existing live names before looking up an index and does not guess across conflicts', async () => {
  await renderLive();
  sendEvent(1, 'named', 'captured.json');
  sendEvent(2, 'index only');
  await screen.findByText('index only');
  expect(screen.getAllByText('Credential: captured.json')).toHaveLength(2);
  sendEvent(3, 'different name', 'second.json');
  await screen.findByText('Credential: second.json');
  expect(screen.getByText('Credential: hash-fixture')).toBeTruthy();
  expect(screen.getByText('Credential: captured.json')).toBeTruthy();
  expect(authFilesApi.listPaged).not.toHaveBeenCalled();
  expect(authFilesApi.list).not.toHaveBeenCalled();
  expect(apiClient.postAtConnection).not.toHaveBeenCalled();
});

test.each([
  undefined,
  { enabled: false, page: 1, page_size: 100 },
  { enabled: true, page: 2, page_size: 100 },
  { enabled: true, page: 1, page_size: 1000 },
  { enabled: true, page: 1, page_size: 1 },
])('ignores unverified or oversized credential pages (%j)', async (pagination) => {
  vi.mocked(authFilesApi.listPaged).mockResolvedValue({
    files: [
      { name: 'unverified.json', auth_index: 'hash-fixture' },
      { name: 'other.json', auth_index: 'other' },
    ],
    pagination,
  });
  await renderLive();
  sendEvent(1);
  await waitFor(() => expect(authFilesApi.listPaged).toHaveBeenCalledOnce());
  sendEvent(2, 'another row');
  await screen.findByText('another row');
  expect(screen.getAllByText('Credential: hash-fixture')).toHaveLength(2);
  expect(authFilesApi.listPaged).toHaveBeenCalledOnce();
  expect(authFilesApi.list).not.toHaveBeenCalled();
});

function endableStream() {
  const end = deferred<void>();
  vi.mocked(liveLogs.streamLiveLogs).mockImplementationOnce(async (_, callbacks) => {
    callbacks.onOpen?.();
    await end.promise;
  });
  return end.resolve;
}

test('revokes full rows, pending events and details before a verified safe reconnect', async () => {
  const end = endableStream();
  const check = deferred<LogStatus>();
  vi.mocked(logsApi.status)
    .mockResolvedValueOnce(runtimeStatus('full'))
    .mockReturnValueOnce(check.promise);
  const names = deferred<NamePage>();
  vi.mocked(authFilesApi.listPaged).mockReturnValueOnce(names.promise);
  const trace = vi.mocked(usageApi.getUsageDetails);
  const save = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  const [, old] = await renderLive();
  sendEvent(90, 'detail from full');
  await screen.findByText('detail from full');
  fireEvent.click(button('Trace'));
  await screen.findByRole('dialog');
  const lookup = vi.mocked(authFilesApi.listPaged).mock.calls[0][2];
  vi.useFakeTimers();
  sendEvent(91, 'pending full');
  await act(async () => end());
  expect(lookup?.aborted).toBe(true);
  expect(trace.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('detail from full')).toBeNull();
  expect(button(i18n.t('console_overview.download_buffer', { count: 0 }))).toHaveProperty(
    'disabled',
    true
  );
  await advance(2100);
  expect(logsApi.status).toHaveBeenCalledTimes(2);
  expect(streams()).toHaveLength(1);
  await act(async () => check.resolve(runtimeStatus('safe')));
  expect(streams()).toHaveLength(2);
  expect(streams()[1][0].cursor).toBe(0);
  await act(async () => {
    old.onEvent({ cursor: 92, timestamp: '', level: 'info', message: 'late full' });
    old.onGap({ from: 93, to: 99, count: 7 });
    names.resolve(namePage([{ name: 'revoked.json', auth_index: 'hash-fixture' }]));
    streams()[1][1].onEvent({
      cursor: 1,
      timestamp: '',
      level: 'info',
      message: 'safe only',
      auth_index: 'hash-fixture',
    });
  });
  await advance(110);
  expect(screen.getByText('safe only')).toBeTruthy();
  expect(screen.getByText('Credential: my-current-credential.json')).toBeTruthy();
  expect(screen.queryByText(/events were dropped|full|revoked\.json/)).toBeNull();
  fireEvent.click(button(i18n.t('console_overview.download_buffer', { count: 1 })));
  const text = await save.mock.calls[0][0].blob.text();
  expect(text).toContain('safe only');
  expect(text).not.toMatch(/full|quota exhausted/);
});

test('a failed policy check cannot reconnect or fall back to files with stale full access', async () => {
  const end = endableStream();
  vi.mocked(logsApi.status)
    .mockResolvedValueOnce(runtimeStatus('full', true, 1))
    .mockRejectedValueOnce({ status: 503 })
    .mockResolvedValueOnce(runtimeStatus())
    .mockRejectedValueOnce({ status: 403 });
  await renderLive();
  vi.useFakeTimers();
  sendEvent(1, 'full row', 'test.json');
  await advance(110);
  expect(screen.getByText('full row')).toBeTruthy();
  await act(async () => end());
  await advance(6100);
  expect(logsApi.status).toHaveBeenCalledTimes(3);
  expect(screen.queryByText('full row')).toBeNull();
  expect(screen.queryByText('[object Object]')).toBeNull();
  expect(screen.getByText(i18n.t('console_overview.live_failed'))).toBeTruthy();
  await act(async () => {
    fireEvent.click(button(i18n.t('logs.live_reconnect')));
  });
  await advance(10000);
  expect(screen.getByText('Log access denied')).toBeTruthy();
  expect(streams()).toHaveLength(1);
  expect(logsApi.fetchLogs).not.toHaveBeenCalled();
});

test('a safe network reconnect retains its cursor and ignores events from the closed reader', async () => {
  const closed = deferred<void>();
  vi.mocked(logsApi.status).mockResolvedValue(runtimeStatus('safe'));
  vi.mocked(liveLogs.streamLiveLogs).mockImplementationOnce(async (_, callbacks) => {
    callbacks.onOpen?.();
    await closed.promise;
    throw new Error('connection interrupted');
  });
  const [, old] = await renderLive();
  vi.useFakeTimers();
  sendEvent(40, 'safe history', 'test.json');
  await act(async () => closed.resolve());
  act(() => old.onGap({ from: 41, to: 50, count: 10 }));
  await advance(2100);
  expect(streams()).toHaveLength(2);
  expect(streams()[1][0].cursor).toBe(40);
  expect(screen.getByText('safe history')).toBeTruthy();
  expect(screen.queryByText(/events were dropped/)).toBeNull();
});

test('a refresh leaves a paused full view stopped and checks policy before resuming', async () => {
  vi.mocked(logsApi.status).mockResolvedValue(runtimeStatus('full'));
  await renderLive();
  sendEvent(55, 'held while paused', 'test.json');
  const follow = screen.getByRole('checkbox', { name: 'Follow live logs' });
  fireEvent.click(follow);
  expect(screen.getByText('held while paused')).toBeTruthy();
  await act(() => triggerHeaderRefresh());
  expect(follow).toHaveProperty('checked', false);
  expect(streams()).toHaveLength(1);
  fireEvent.click(follow);
  await waitFor(() => expect(streams()).toHaveLength(2));
  expect(streams()[1][0].cursor).toBe(55);
  expect(screen.getByText('held while paused')).toBeTruthy();
  fireEvent.click(follow);
  vi.mocked(logsApi.status).mockResolvedValue(runtimeStatus('safe'));
  fireEvent.click(follow);
  await waitFor(() => expect(streams()).toHaveLength(3));
  expect(streams()[2][0].cursor).toBe(0);
  expect(screen.queryByText('held while paused')).toBeNull();
});

test('a missing legacy config during refresh cannot switch a paused live view to files', async () => {
  window.localStorage.setItem('logsPage.liveEnabled', 'false');
  const config = {
    loggingToFile: false,
    remoteManagement: { liveLogs: { enabled: true }, diagnostics: { detailLevel: 'safe' } },
  };
  useConfigStore.setState({ config });
  await renderLive();
  sendEvent(17, 'keep while paused', 'test.json');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Follow live logs' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'keep' } });
  act(() => useConfigStore.getState().clearCache());
  await act(() => triggerHeaderRefresh());
  expect(button('Live').getAttribute('aria-pressed')).toBe('true');
  act(() => useConfigStore.setState({ config }));
  expect(screen.getByRole('checkbox', { name: 'Follow live logs' })).toHaveProperty(
    'checked',
    false
  );
  expect(screen.getByRole('textbox')).toHaveProperty('value', 'keep');
  expect(screen.getByText('keep while paused')).toBeTruthy();
  expect(logsApi.fetchLogs).not.toHaveBeenCalled();
  expect(streams()).toHaveLength(1);
});

test('pausing during a policy check cancels it and a late answer cannot bypass a new check', async () => {
  const end = endableStream();
  const oldCheck = deferred<LogStatus>();
  const newCheck = deferred<LogStatus>();
  vi.mocked(logsApi.status)
    .mockResolvedValueOnce(runtimeStatus('full'))
    .mockReturnValueOnce(oldCheck.promise)
    .mockReturnValueOnce(newCheck.promise);
  await renderLive();
  vi.useFakeTimers();
  await act(async () => end());
  await advance(2100);
  const follow = screen.getByRole('checkbox', { name: 'Follow live logs' });
  fireEvent.click(follow);
  expect(vi.mocked(logsApi.status).mock.calls[1][0]?.aborted).toBe(true);
  fireEvent.click(follow);
  await act(async () => oldCheck.resolve(runtimeStatus('full')));
  expect(logsApi.status).toHaveBeenCalledTimes(3);
  expect(streams()).toHaveLength(1);
  await act(async () => newCheck.resolve(runtimeStatus('safe')));
  expect(streams()).toHaveLength(2);
  expect(streams()[1][0].cursor).toBe(0);
});

test('clears only the live display, retains the cursor and accepts new events', async () => {
  const [, , signal] = await renderLive();
  sendEvent(9, 'first event', 'captured.json');
  await screen.findByText('first event');
  sendEvent(10, 'pending event', 'captured.json');
  fireEvent.click(button('Clear display'));
  expect(screen.queryByText('first event')).toBeNull();
  expect(signal.aborted).toBe(false);
  expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
  expect(logsApi.clearLogs).not.toHaveBeenCalled();
  sendEvent(11, 'new event', 'captured.json');
  await screen.findByText('new event');
  expect(streams()).toHaveLength(1);
  expect(screen.queryByText('first event')).toBeNull();
  expect(screen.queryByText('pending event')).toBeNull();
  fireEvent.click(button('Refresh Logs'));
  await waitFor(() => expect(streams()).toHaveLength(2));
  expect(signal.aborted).toBe(true);
  expect(streams()[1][0]).toMatchObject({ cursor: 11 });
  expect(authFilesApi.list).not.toHaveBeenCalled();
  expect(authFilesApi.listPaged).not.toHaveBeenCalled();
  expect(logsApi.fetchLogs).not.toHaveBeenCalled();
});

test('a clear followed by immediate reconnect keeps the gap cursor and ignores stale gaps', async () => {
  const [, callbacks] = await renderLive();
  sendEvent(7);
  act(() => callbacks.onGap({ from: 8, to: 10, count: 3 }));
  expect(screen.getByText('3 live events were dropped')).toBeTruthy();
  fireEvent.click(button('Clear display'));
  fireEvent.click(button('Refresh Logs'));
  await waitFor(() => expect(streams()).toHaveLength(2));
  expect(streams()[1][0]).toMatchObject({ cursor: 10 });
  act(() => callbacks.onGap({ from: 11, to: 20, count: 10 }));
  expect(screen.queryByText(/events were dropped/)).toBeNull();
  expect(logsApi.clearLogs).not.toHaveBeenCalled();
});

test.each(['en', 'zh-CN', 'zh-TW', 'ru'])(
  'reports disabled file logging in %s and does not repeatedly fetch it',
  async (language) => {
    await i18n.changeLanguage(language);
    selectFile();
    vi.mocked(logsApi.fetchLogs).mockRejectedValue(new Error('logging to file disabled'));
    renderLogs();
    const hint = i18n.t('logs.file_logging_disabled_hint');
    expect(i18n.getResource(language, 'translation', 'logs.file_logging_disabled_hint')).toBe(hint);
    await screen.findByText(hint);
    expect(screen.queryByText('logging to file disabled')).toBeNull();
    fireEvent.click(button(i18n.t('logs.clear_display_button')));
    expect(screen.getByText(hint)).toBeTruthy();
    expect(logsApi.fetchLogs).toHaveBeenCalledOnce();
    expect(logsApi.clearLogs).not.toHaveBeenCalled();
    expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
  }
);

const snapshot = (message: string, cursor: string): LogsResponse => ({
  lines: ['[info] ' + message],
  'line-count': 1,
  'latest-timestamp': 123,
  cursor,
});
const fileQueries = () => vi.mocked(logsApi.fetchLogs).mock.calls.map(([params]) => params);

test.each([
  ['manual', { data: { gap: true } }],
  ['poll', { details: { gap: true } }],
  ['poll', { data: { code: 'gap' } }],
] as const)(
  '%s recovers a 400 cursor gap with a single bounded snapshot (%j)',
  async (mode, body) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    selectFile();
    vi.mocked(logsApi.fetchLogs)
      .mockResolvedValueOnce(snapshot('before restart', 'expired'))
      .mockRejectedValueOnce(Object.assign(new Error('cursor expired'), { status: 400, ...body }))
      .mockResolvedValueOnce(snapshot('after restart', 'new'))
      .mockResolvedValueOnce(snapshot('appended', 'last'));
    renderLogs();
    await screen.findByText('before restart');
    if (mode === 'manual') fireEvent.click(button('Refresh Logs'));
    else {
      fireEvent.click(screen.getByRole('checkbox', { name: 'Auto Refresh' }));
      await advance(8100);
    }
    await screen.findByText('after restart');
    expect(screen.queryByText('before restart')).toBeNull();
    expect(screen.getByText(/File cursor expired/)).toBeTruthy();
    fireEvent.click(button('Refresh Logs'));
    await screen.findByText('appended');
    expect(screen.getByText('after restart')).toBeTruthy();
    expect(fileQueries()).toEqual([
      { limit: 10000 },
      { limit: 10000, cursor: 'expired' },
      { limit: 10000 },
      { limit: 10000, cursor: 'new' },
    ]);
  }
);

test('forgets a rejected cursor even if the bounded recovery request also fails', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  selectFile();
  const gap = Object.assign(new Error('limit cursor expired'), {
    status: 400,
    data: { gap: true },
  });
  vi.mocked(logsApi.fetchLogs)
    .mockResolvedValueOnce(snapshot('old snapshot', 'expired'))
    .mockRejectedValueOnce(gap)
    .mockRejectedValueOnce(gap)
    .mockResolvedValueOnce(snapshot('recovered', 'new'));
  renderLogs();
  await screen.findByText('old snapshot');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Auto Refresh' }));
  await advance(8100);
  expect(screen.getByRole('alert').textContent).toContain('limit cursor expired');
  expect(screen.getByText(/File cursor expired/)).toBeTruthy();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(3);
  await advance(8100);
  expect(screen.getByText('recovered')).toBeTruthy();
  expect(screen.queryByText('old snapshot')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(fileQueries().slice(2)).toEqual([{ limit: 10000 }, { limit: 10000 }]);
});

test('an unrelated 400 leaves the file position intact without a snapshot retry', async () => {
  selectFile();
  vi.mocked(logsApi.fetchLogs)
    .mockResolvedValueOnce(snapshot('previous', 'same'))
    .mockRejectedValueOnce(
      Object.assign(new Error('invalid query'), { status: 400, data: { gap: false } })
    )
    .mockResolvedValueOnce(snapshot('next', 'end'));
  renderLogs();
  await screen.findByText('previous');
  fireEvent.click(button('Refresh Logs'));
  await screen.findByRole('alert');
  expect(screen.queryByText(/File cursor expired/)).toBeNull();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2);
  fireEvent.click(button('Refresh Logs'));
  await screen.findByText('next');
  expect(screen.getByText('previous')).toBeTruthy();
  expect(fileQueries()[2]).toEqual({ cursor: 'same', limit: 10000 });
});

test.each(['only file', 'manual selection', 'fallback'])(
  'opens retained main logs without polling when file writing is off (%s)',
  async (source) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    vi.mocked(logsApi.status).mockResolvedValue(runtimeStatus('safe', source !== 'only file', 1));
    vi.mocked(logsApi.fetchLogs).mockResolvedValue(snapshot('retained main log', 'end'));
    if (source === 'fallback')
      vi.mocked(liveLogs.streamLiveLogs).mockRejectedValueOnce({ status: 503 });
    renderLogs();
    if (source === 'manual selection') {
      await waitFor(() => expect(streams()).toHaveLength(1));
      expect(logsApi.fetchLogs).not.toHaveBeenCalled();
      fireEvent.click(button('File'));
    }
    await screen.findByText('retained main log');
    expect(button('File')).toHaveProperty('disabled', false);
    expect(button('File').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('checkbox', { name: 'Auto Refresh' })).toHaveProperty('checked', false);
    expect(screen.queryByText(i18n.t('logs.live_fallback_hint'))).toBeNull();
    await advance(16500);
    expect(logsApi.fetchLogs).toHaveBeenCalledOnce();
    fireEvent.click(button('Refresh Logs'));
    await waitFor(() => expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2));
    expect(fileQueries()[1]).toEqual({ cursor: 'end', limit: 10000 });
  }
);

test('a delayed file response cannot overwrite newly selected live logs', async () => {
  selectFile();
  const pending = deferred<LogsResponse>();
  vi.mocked(logsApi.fetchLogs).mockReturnValueOnce(pending.promise);
  renderLogs();
  await waitFor(() => expect(logsApi.fetchLogs).toHaveBeenCalledOnce());
  const signal = vi.mocked(logsApi.fetchLogs).mock.calls[0][1];
  expect(button('Clear runtime log files')).toHaveProperty('disabled', true);
  fireEvent.click(button('Live'));
  expect(signal?.aborted).toBe(true);
  await waitFor(() => expect(streams()).toHaveLength(1));
  sendEvent(5, 'current live event');
  await screen.findByText('current live event');
  await act(async () =>
    pending.resolve({ lines: ['old file event'], 'line-count': 1, 'latest-timestamp': 1 })
  );
  expect(screen.getByText('current live event')).toBeTruthy();
  expect(screen.queryByText('old file event')).toBeNull();
});

test('file-mode clear still deletes server files after confirmation', async () => {
  selectFile();
  vi.mocked(logsApi.fetchLogs).mockResolvedValue({
    lines: ['[2026-09-13 04:00:00] [a5c2bae8] [warn] retained event'],
    'line-count': 1,
    'latest-timestamp': 1,
  });
  renderLogs();
  await screen.findByText('retained event');
  expect(authFilesApi.list).not.toHaveBeenCalled();
  expect(authFilesApi.listPaged).not.toHaveBeenCalled();
  fireEvent.click(button('Clear runtime log files'));
  expect(useNotificationStore.getState().confirmation.options).toMatchObject({
    variant: 'danger',
    confirmText: 'Permanently delete',
    message: expect.stringContaining('deletes rotated logs'),
  });
  expect(logsApi.clearLogs).not.toHaveBeenCalled();
  const confirm = useNotificationStore.getState().confirmation.options!.onConfirm;
  await act(async () => {
    await Promise.all([confirm(), confirm()]);
  });
  expect(logsApi.clearLogs).toHaveBeenCalledOnce();
  expect(screen.queryByText('retained event')).toBeNull();
});

test('a replaced deletion confirmation cannot run or close an unrelated dialog', async () => {
  selectFile();
  renderLogs();
  await screen.findByText('No Logs Available');
  fireEvent.click(button('Clear runtime log files'));
  const previous = useNotificationStore.getState().confirmation.options!.onConfirm;
  const next = { message: 'Unrelated operation', onConfirm: vi.fn() };
  act(() => useNotificationStore.getState().showConfirmation(next));
  await act(async () => previous());
  fireEvent.click(button('Live'));
  await waitFor(() => expect(streams()).toHaveLength(1));
  expect(useNotificationStore.getState().confirmation.options).toBe(next);
  expect(logsApi.clearLogs).not.toHaveBeenCalled();
});

test('an old server response cannot dismiss the new server loading state', async () => {
  selectFile();
  const first = deferred<LogsResponse>();
  const second = deferred<LogsResponse>();
  vi.mocked(logsApi.fetchLogs)
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  renderLogs();
  await waitFor(() => expect(logsApi.fetchLogs).toHaveBeenCalledOnce());
  act(() => useAuthStore.setState({ apiBase: 'http://second-fixture.test' }));
  await waitFor(() => expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2));
  expect(vi.mocked(logsApi.fetchLogs).mock.calls[0][1]?.aborted).toBe(true);
  await act(async () =>
    first.resolve({ lines: ['old server'], 'line-count': 1, 'latest-timestamp': 1 })
  );
  expect(screen.getByText(i18n.t('logs.loading'))).toBeTruthy();
  expect(screen.queryByText('old server')).toBeNull();
  await act(async () =>
    second.resolve({ lines: ['new server'], 'line-count': 1, 'latest-timestamp': 2 })
  );
  expect(screen.getByText('new server')).toBeTruthy();
  expect(screen.queryByText(i18n.t('logs.loading'))).toBeNull();
});

test('resolves only unambiguous file indexes and searches the displayed legacy name', async () => {
  selectFile();
  vi.mocked(logsApi.fetchLogs).mockResolvedValue({
    lines: [
      '[info] auth_index=42 older row',
      '[info] auth=duplicate ambiguous row',
      '[info] auth_index=42 auth_name=original.json recorded row',
    ],
    'line-count': 3,
    'latest-timestamp': 1,
  });
  vi.mocked(authFilesApi.listPaged).mockResolvedValue(
    namePage([
      { name: 'current.json', authIndex: 42 },
      { name: 'first.json', auth_index: 'duplicate' },
      { name: 'second.json', auth_index: 'duplicate' },
    ])
  );
  renderLogs();
  await screen.findByText('Credential: current.json');
  expect(screen.getByText('Credential: duplicate')).toBeTruthy();
  expect(screen.getByText('Credential: original.json')).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'CURRENT.JSON' } });
  await waitFor(() => expect(screen.queryByText('Credential: original.json')).toBeNull());
  expect(screen.getByText('Credential: current.json')).toBeTruthy();
  expect(screen.queryByText('Credential: duplicate')).toBeNull();
  expect(authFilesApi.listPaged).toHaveBeenCalledOnce();
  expect(authFilesApi.list).not.toHaveBeenCalled();
});

test('keeps an unresolved long ID searchable and readable in raw mode only', async () => {
  selectFile();
  const raw = '[info] auth_index="' + missingId + '" older file event';
  vi.mocked(logsApi.fetchLogs).mockResolvedValue({
    lines: [raw, '[info] unrelated event'],
    'line-count': 2,
    'latest-timestamp': 1,
  });
  renderLogs();
  const badge = await screen.findByText('Credential: …fed321');
  expect(badge.title).toContain(missingId);
  expect(screen.getByText('older file event')).toBeTruthy();
  expect(screen.queryByText(new RegExp(missingId))).toBeNull();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: missingId } });
  await waitFor(() => expect(screen.queryByText('unrelated event')).toBeNull());
  fireEvent.click(screen.getByRole('checkbox', { name: 'Show Raw Logs' }));
  expect(screen.getByText(raw)).toBeTruthy();
  expect(authFilesApi.listPaged).toHaveBeenCalledOnce();
  expect(authFilesApi.list).not.toHaveBeenCalled();
});

test('raw rows skip name lookup and an unavailable list leaves the index visible', async () => {
  vi.mocked(authFilesApi.listPaged).mockRejectedValue({ status: 403 });
  await renderLive();
  const raw = screen.getByRole('checkbox', { name: 'Show Raw Logs' });
  fireEvent.click(raw);
  sendEvent(1);
  await screen.findByText(/auth=hash-fixture/);
  expect(authFilesApi.list).not.toHaveBeenCalled();
  expect(authFilesApi.listPaged).not.toHaveBeenCalled();
  fireEvent.click(raw);
  await waitFor(() => expect(authFilesApi.listPaged).toHaveBeenCalledOnce());
  expect(screen.getByText('Credential: hash-fixture')).toBeTruthy();
  sendEvent(2, 'still streaming');
  await screen.findByText('still streaming');
  expect(screen.getAllByText('Credential: hash-fixture')).toHaveLength(2);
  expect(authFilesApi.listPaged).toHaveBeenCalledOnce();
  expect(authFilesApi.list).not.toHaveBeenCalled();
});

test('disconnect cancels the stream and a late credential lookup cannot rename a new row', async () => {
  const pending = deferred<NamePage>();
  vi.mocked(authFilesApi.listPaged).mockReturnValueOnce(pending.promise);
  const [, callbacks, signal] = await renderLive();
  sendEvent(10, 'before disconnect');
  await screen.findByText('Credential: hash-fixture');
  const lookup = vi.mocked(authFilesApi.listPaged).mock.calls[0][2];
  act(() => useAuthStore.setState({ connectionStatus: 'disconnected' }));
  expect(signal.aborted).toBe(true);
  expect(lookup?.aborted).toBe(true);
  expect(screen.queryByText('before disconnect')).toBeNull();
  act(() => useAuthStore.setState({ connectionStatus: 'connected' }));
  await waitFor(() => expect(streams()).toHaveLength(2));
  expect(streams()[1][0].cursor).toBe(0);
  act(() => {
    callbacks.onEvent({ cursor: 11, timestamp: '', level: 'info', message: 'late event' });
  });
  sendEvent(1, 'after reconnect');
  await screen.findByText('Credential: my-current-credential.json');
  await act(async () =>
    pending.resolve(namePage([{ name: 'old.json', auth_index: 'hash-fixture' }]))
  );
  expect(screen.getByText('Credential: my-current-credential.json')).toBeTruthy();
  expect(screen.queryByText('Credential: old.json')).toBeNull();
  expect(screen.queryByText('late event')).toBeNull();
});

test.each([
  ['disabled', new Error('logging to file disabled')],
  ['denied', Object.assign(new Error('logging to file disabled'), { status: 403 })],
] as const)('revokes an open file deletion when polling reports %s', async (state, error) => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  selectFile();
  vi.mocked(logsApi.fetchLogs)
    .mockResolvedValueOnce({ lines: ['[info] cached row'], 'line-count': 1, 'latest-timestamp': 1 })
    .mockRejectedValueOnce(error);
  renderLogs();
  await screen.findByText('cached row');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Auto Refresh' }));
  fireEvent.click(button('Clear runtime log files'));
  const confirm = useNotificationStore.getState().confirmation.options?.onConfirm;
  expect(confirm).toBeDefined();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(8100);
  });
  const hint = state === 'denied' ? 'Log access denied' : i18n.t('logs.file_logging_disabled_hint');
  expect(screen.getByText(hint)).toBeTruthy();
  if (state === 'denied') expect(screen.queryByText('cached row')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Clear runtime log files' })).toBeNull();
  expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
  await act(async () => {
    await confirm?.();
    await vi.advanceTimersByTimeAsync(16000);
  });
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2);
  expect(logsApi.clearLogs).not.toHaveBeenCalled();
  fireEvent.click(button('Clear display'));
  expect(screen.getByText(hint)).toBeTruthy();
});
