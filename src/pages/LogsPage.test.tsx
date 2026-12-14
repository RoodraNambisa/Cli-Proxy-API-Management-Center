import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { authFilesApi } from '@/services/api/authFiles';
import { logsApi } from '@/services/api/logs';
import * as stream from '@/services/api/liveLogs';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import * as download from '@/utils/download';
import * as clipboard from '@/utils/clipboard';
import { LogsPage } from './LogsPage';

vi.mock('@/features/requestCapture/RequestCapturePanel', () => ({
  RequestCapturePanel: ({ active }: { active: boolean }) => (
    <div data-testid="capture" data-active={active} />
  ),
}));

const renderLogs = (entry = '/logs') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <LogsPage />
    </MemoryRouter>
  );
const tab = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const follow = () => fireEvent.click(screen.getByRole('checkbox', { name: 'Follow live logs' }));
const downloadBuffer = (count: number) =>
  screen.getByRole('button', { name: i18n.t('console_overview.download_buffer', { count }) });

const fileResponse = (lines: string[]) => ({
  lines,
  'line-count': lines.length,
  'latest-timestamp': 42,
});
const toggle = (key: string) =>
  fireEvent.click(screen.getByRole('checkbox', { name: i18n.t(key) }));
const button = (key: string) => fireEvent.click(screen.getByRole('button', { name: i18n.t(key) }));
function visibility(hidden: boolean) {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  fireEvent(document, new Event('visibilitychange'));
}
const advance = async () => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(8100);
  });
};

beforeEach(async () => {
  await i18n.changeLanguage('en');
  window.localStorage.clear();
  useAuthStore.setState({ connectionStatus: 'connected', apiBase: 'http://fixture.test' });
  useConfigStore.setState({ config: { loggingToFile: true } });
  vi.spyOn(logsApi, 'status').mockRejectedValue({ status: 404 });
  vi.spyOn(authFilesApi, 'list').mockResolvedValue({ files: [] });
  vi.spyOn(logsApi, 'fetchLogs').mockImplementation(async (query) =>
    fileResponse(query?.after ? [] : ['[info] first message'])
  );
  vi.spyOn(logsApi, 'fetchErrorLogs').mockResolvedValue({
    files: [{ name: 'error-1.log' }, { name: 'error-2.log' }],
  });
  vi.spyOn(stream, 'streamLiveLogs').mockImplementation(async (_query, callbacks, signal) => {
    callbacks.onOpen?.();
    await new Promise<void>((resolve) =>
      signal.addEventListener('abort', () => resolve(), { once: true })
    );
  });
});

afterEach(() => {
  vi.useRealTimers();
});

test('collapsed filters match older rows and keep structured choices through search', async () => {
  vi.mocked(logsApi.fetchLogs).mockResolvedValue(
    fileResponse([
      '[warn] POST /old 429',
      '[info] POST /v0/management/logs 401',
      ...Array.from({ length: 120 }, (_, i) => '[info] GET /ok 200 row-' + i),
    ])
  );
  renderLogs();
  await screen.findByRole('region', { name: i18n.t('logs.log_content') });
  expect(
    screen
      .getByRole('button', { name: i18n.t('console_overview.filters') })
      .getAttribute('aria-expanded')
  ).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: /Issues only 1/ }));
  expect(screen.getByText('429')).toBeTruthy();
  expect(screen.queryByText('401')).toBeNull();
  button('console_overview.filters');
  fireEvent.click(screen.getByRole('button', { name: '/old (1)' }));
  fireEvent.change(screen.getByRole('textbox', { name: i18n.t('logs.search_placeholder') }), {
    target: { value: 'nothing' },
  });
  const path = await screen.findByRole('button', { name: '/old (0)' });
  expect(path.getAttribute('aria-pressed')).toBe('true');
  fireEvent.keyDown(screen.getByRole('textbox', { name: i18n.t('logs.search_placeholder') }), {
    key: 'Escape',
  });
  await screen.findByText('429');
  toggle('logs.show_raw_logs');
  expect(screen.getByText('[warn] POST /old 429')).toBeTruthy();
  button('logs.clear_filters');
  expect(screen.getByText(/row-119/)).toBeTruthy();
});

test('pauses file polling in the background and on the error tab, and refreshes the active list', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  renderLogs();
  await screen.findByText('first message');
  toggle('logs.auto_refresh');
  await advance();
  expect(logsApi.fetchLogs).toHaveBeenLastCalledWith(
    { after: 42, limit: 10000 },
    expect.any(AbortSignal)
  );
  visibility(true);
  await advance();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2);
  visibility(false);
  await advance();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(3);
  tab('Request logs');
  await screen.findByText('error-1.log');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '2.LOG' } });
  expect(screen.queryByText('error-1.log')).toBeNull();
  expect(screen.getByText('error-2.log')).toBeTruthy();
  await act(() => triggerHeaderRefresh());
  await advance();
  expect(logsApi.fetchErrorLogs).toHaveBeenCalledTimes(2);
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(3);
  tab('Runtime logs');
  toggle('logs.auto_refresh');
  await advance();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(3);
});

test('a backgrounded live stream resumes with its cursor and respects manual pause', async () => {
  window.localStorage.setItem('logsPage.liveEnabled', 'true');
  renderLogs();
  const calls = vi.mocked(stream.streamLiveLogs).mock.calls;
  await waitFor(() => expect(calls.length).toBe(1));
  act(() =>
    calls[0][1].onEvent({
      cursor: 37,
      timestamp: '2026-10-01T00:00:00Z',
      level: 'info',
      message: 'kept',
    })
  );
  visibility(true);
  expect(calls[0][2].aborted).toBe(true);
  visibility(false);
  await waitFor(() => expect(calls[1][0].cursor).toBe(37));
  expect(screen.getByText('kept')).toBeTruthy();
  follow();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'kept' } });
  expect(screen.getByText('kept')).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
  visibility(true);
  visibility(false);
  expect(calls).toHaveLength(2);
  follow();
  await waitFor(() => expect(calls[2][0].cursor).toBe(37));
  tab('Request logs');
  expect(calls[2][2].aborted).toBe(true);
  await screen.findByText('error-1.log');
  expect(logsApi.fetchLogs).not.toHaveBeenCalled();
});

test('fallback auto-refresh can be stopped without disabling live mode', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  window.localStorage.setItem('logsPage.liveEnabled', 'true');
  vi.mocked(stream.streamLiveLogs).mockRejectedValue(
    Object.assign(new Error('offline'), { status: 404 })
  );
  renderLogs();
  await screen.findByText('first message');
  await advance();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2);
  toggle('logs.auto_refresh');
  await advance();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2);
  visibility(true);
  visibility(false);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'first' } });
  await advance();
  expect(screen.getByText('first message')).toBeTruthy();
  expect(stream.streamLiveLogs).toHaveBeenCalledOnce();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2);
  expect(screen.getByText(i18n.t('console_overview.polling_stopped'))).toBeTruthy();
  button('logs.live_reconnect');
  await waitFor(() => expect(stream.streamLiveLogs).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('button', { name: 'File' }).getAttribute('aria-pressed')).toBe('true');
});

test('live filters have labels and reset together while preserving the management preference', async () => {
  window.localStorage.setItem('logsPage.liveEnabled', 'true');
  renderLogs();
  await waitFor(() => expect(stream.streamLiveLogs).toHaveBeenCalledOnce());
  button('console_overview.filters');
  fireEvent.change(screen.getByLabelText(i18n.t('logs.live_filter_status')), {
    target: { value: '4a294' },
  });
  fireEvent.change(screen.getByLabelText(i18n.t('logs.live_filter_method')), {
    target: { value: 'post' },
  });
  await waitFor(() =>
    expect(stream.streamLiveLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: '429', method: 'POST', hideManagement: true }),
      expect.anything(),
      expect.anything()
    )
  );
  button('logs.clear_filters');
  expect(screen.getByLabelText(i18n.t('logs.live_filter_status'))).toHaveProperty('value', '');
  expect(screen.getByLabelText(i18n.t('logs.live_filter_method'))).toHaveProperty('value', '');
  expect(stream.streamLiveLogs).toHaveBeenLastCalledWith(
    expect.objectContaining({ method: '', hideManagement: true }),
    expect.anything(),
    expect.anything()
  );
});

test('exposes copy and request download to keyboard users while retaining double-click copy', async () => {
  useConfigStore.setState({ config: { loggingToFile: true, requestLog: true } });
  const raw = '[2026-10-01 00:00:00] [acbe1234] [info] accepted';
  vi.mocked(logsApi.fetchLogs).mockResolvedValue(fileResponse([raw]));
  const copy = vi.spyOn(clipboard, 'copyToClipboard').mockResolvedValue(true);
  renderLogs();
  const message = await screen.findByText('accepted');
  button('console_overview.copy_line');
  expect(copy).toHaveBeenCalledWith(raw);
  fireEvent.doubleClick(message);
  expect(copy).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: /acbe1234/ }));
  expect(await screen.findByRole('dialog', { name: 'Download original' })).toBeTruthy();
});

test('keeps the new provider in view and in downloads until a throttled subscription opens', async () => {
  const save = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  window.localStorage.setItem('logsPage.liveEnabled', 'true');
  renderLogs();
  const calls = vi.mocked(stream.streamLiveLogs).mock.calls;
  await waitFor(() => expect(calls.length).toBe(1));
  vi.useFakeTimers();
  act(() => {
    for (const [i, provider] of ['codex', 'claude'].entries()) {
      calls[0][1].onEvent({
        cursor: i + 1,
        timestamp: '2026-10-01T00:00:00Z',
        level: 'warn',
        provider,
        message: 'row-' + provider,
      });
    }
  });
  follow();
  button('console_overview.filters');
  fireEvent.change(screen.getByLabelText(i18n.t('logs.live_filter_provider')), {
    target: { value: 'CODEX' },
  });
  expect(screen.getByText('row-codex')).toBeTruthy();
  expect(screen.queryByText('row-claude')).toBeNull();
  expect(calls).toHaveLength(1);
  vi.mocked(stream.streamLiveLogs).mockRejectedValueOnce(
    Object.assign(new Error('throttled'), { status: 429 })
  );
  await act(async () => {
    follow();
  });
  expect(calls).toHaveLength(2);
  expect(calls[1][0]).toMatchObject({ provider: 'CODEX', cursor: 0 });
  expect(screen.getByText('throttled')).toBeTruthy();
  expect(screen.getByText('row-codex')).toBeTruthy();
  expect(screen.queryByText('row-claude')).toBeNull();
  fireEvent.click(downloadBuffer(1));
  const text = await save.mock.calls[0][0].blob.text();
  expect(text).toContain('row-codex');
  expect(text).not.toContain('row-claude');
  await advance();
  expect(calls[2][0]).toMatchObject({ provider: 'CODEX', cursor: 0 });
  expect(screen.queryByText('row-codex')).toBeNull();
  expect(screen.queryByText('row-claude')).toBeNull();
});

test('an old stream cannot expose an unrelated row during debounce or after clearing', async () => {
  window.localStorage.setItem('logsPage.liveEnabled', 'true');
  renderLogs();
  const calls = vi.mocked(stream.streamLiveLogs).mock.calls;
  await waitFor(() => expect(calls).toHaveLength(1));
  vi.useFakeTimers();
  button('console_overview.filters');
  fireEvent.change(screen.getByLabelText(i18n.t('logs.live_filter_provider')), {
    target: { value: 'codex' },
  });
  act(() => {
    calls[0][1].onEvent({
      cursor: 5,
      timestamp: '',
      level: 'info',
      provider: 'claude',
      message: 'late row',
    });
    vi.advanceTimersByTime(110);
  });
  expect(calls).toHaveLength(1);
  expect(screen.queryByText('late row')).toBeNull();
  expect(downloadBuffer(0)).toHaveProperty('disabled', true);
  button('logs.clear_display_button');
  button('logs.clear_filters');
  await advance();
  expect(screen.queryByText('late row')).toBeNull();
});

test('a source change on a legacy server hides the previous buffer before the new read succeeds', async () => {
  renderLogs();
  await screen.findByText('first message');
  vi.mocked(stream.streamLiveLogs).mockRejectedValueOnce(
    Object.assign(new Error('retry later'), { status: 429 })
  );
  act(() => useConfigStore.setState({ config: { loggingToFile: false } }));
  await screen.findByText('retry later');
  expect(screen.queryByText('first message')).toBeNull();
  expect(downloadBuffer(0)).toHaveProperty('disabled', true);
  button('logs.live_reconnect');
  const calls = vi.mocked(stream.streamLiveLogs).mock.calls;
  act(() => {
    calls[1][1].onEvent({ cursor: 1, timestamp: '', level: 'info', message: 'live only' });
  });
  follow();
  expect(screen.getByText('live only')).toBeTruthy();
  vi.mocked(logsApi.fetchLogs).mockRejectedValueOnce(new Error('file busy'));
  act(() => useConfigStore.setState({ config: { loggingToFile: true } }));
  await screen.findByText('file busy');
  expect(screen.queryByText('live only')).toBeNull();
});

test('does not send incomplete or invalid live fields and combines valid changes', async () => {
  window.localStorage.setItem('logsPage.liveEnabled', 'true');
  renderLogs();
  await waitFor(() => expect(stream.streamLiveLogs).toHaveBeenCalledOnce());
  button('console_overview.filters');
  const level = screen.getByLabelText(i18n.t('logs.live_filter_level'));
  const status = screen.getByLabelText(i18n.t('logs.live_filter_status'));
  vi.useFakeTimers();
  for (const value of ['w', 'wa', 'war']) {
    fireEvent.change(level, { target: { value } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
  }
  expect(level.getAttribute('aria-invalid')).toBe('true');
  fireEvent.change(level, { target: { value: 'warning,error' } });
  fireEvent.change(status, { target: { value: '999' } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  expect(status.getAttribute('aria-invalid')).toBe('true');
  expect(stream.streamLiveLogs).toHaveBeenCalledOnce();
  fireEvent.change(status, { target: { value: '429' } });
  fireEvent.change(screen.getByLabelText(i18n.t('logs.live_filter_method')), {
    target: { value: 'post' },
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  expect(stream.streamLiveLogs).toHaveBeenCalledTimes(2);
  expect(vi.mocked(stream.streamLiveLogs).mock.calls[1][0]).toMatchObject({
    level: 'warn,error',
    status: '429',
    method: 'POST',
  });
});

test('file reads are bounded, and a poll failure stays visible until a successful read', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  renderLogs();
  await screen.findByText('first message');
  expect(logsApi.fetchLogs).toHaveBeenCalledWith({ limit: 10000 }, expect.any(AbortSignal));
  vi.mocked(logsApi.fetchLogs).mockRejectedValueOnce(new Error('temporary offline'));
  toggle('logs.auto_refresh');
  await advance();
  expect(screen.getByRole('alert').textContent).toMatch(/Last updated.*temporary offline/);
  expect(screen.getByText('first message')).toBeTruthy();
  await advance();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(3);
  expect(vi.mocked(logsApi.fetchLogs).mock.calls[2][0]).toEqual({ limit: 10000, after: 42 });
});

test('a legacy rejection of limit falls back once without losing the cursor', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.mocked(logsApi.fetchLogs).mockRejectedValueOnce(
    Object.assign(new Error('unsupported limit parameter'), { status: 400 })
  );
  renderLogs();
  await screen.findByText('first message');
  toggle('logs.auto_refresh');
  await advance();
  expect(vi.mocked(logsApi.fetchLogs).mock.calls.map(([params]) => params)).toEqual([
    { limit: 10000 },
    {},
    { after: 42 },
  ]);
});

test('leaving a tab aborts its pending read and does not accept a stale result', async () => {
  let resolve!: (response: ReturnType<typeof fileResponse>) => void;
  vi.mocked(logsApi.fetchLogs).mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  renderLogs();
  await waitFor(() => expect(logsApi.fetchLogs).toHaveBeenCalledOnce());
  const first = vi.mocked(logsApi.fetchLogs).mock.calls[0][1];
  tab('Request logs');
  expect(first?.aborted).toBe(true);
  const errors = vi.mocked(logsApi.fetchErrorLogs).mock.calls[0][0];
  tab('Runtime logs');
  expect(errors?.aborted).toBe(true);
  await screen.findByText('first message');
  await act(async () => resolve(fileResponse(['[error] stale response'])));
  expect(screen.queryByText('stale response')).toBeNull();
});

test('rejected live reconnect does not empty a stopped fallback buffer', async () => {
  window.localStorage.setItem('logsPage.liveEnabled', 'true');
  vi.mocked(stream.streamLiveLogs).mockRejectedValue(
    Object.assign(new Error('legacy'), { status: 404 })
  );
  renderLogs();
  await screen.findByText('first message');
  toggle('logs.auto_refresh');
  button('logs.live_reconnect');
  await waitFor(() => expect(stream.streamLiveLogs).toHaveBeenCalledTimes(2));
  await screen.findByText(i18n.t('console_overview.polling_stopped'));
  expect(screen.getByText('first message')).toBeTruthy();
});

test('the download action explicitly identifies hidden lines in the full buffer', async () => {
  const save = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  vi.mocked(logsApi.fetchLogs).mockResolvedValue(
    fileResponse(['[info] first message', '[info] GET /v0/management/hidden 200'])
  );
  renderLogs();
  await screen.findByText('first message');
  expect(screen.queryByText('/v0/management/hidden')).toBeNull();
  fireEvent.click(downloadBuffer(2));
  expect(await save.mock.calls[0][0].blob.text()).toContain('/v0/management/hidden');
});

test('polling a legacy log snapshot without a timestamp never appends duplicate rows', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.mocked(logsApi.fetchLogs).mockResolvedValue({
    ...fileResponse(['[info] single row']),
    'latest-timestamp': 0,
  });
  renderLogs();
  await screen.findByText('single row');
  toggle('logs.auto_refresh');
  await advance();
  await advance();
  expect(screen.getAllByText('single row')).toHaveLength(1);
  expect(vi.mocked(logsApi.fetchLogs).mock.calls.map(([params]) => params)).toEqual(
    Array(3).fill({ limit: 10000 })
  );
});

test('legacy request files remain accessible regardless of the current write setting', async () => {
  useConfigStore.setState({ config: { loggingToFile: true, requestLog: true } });
  renderLogs('/logs?tab=files');
  await screen.findByText('error-1.log');
  expect(logsApi.fetchErrorLogs).toHaveBeenCalledOnce();
  expect(logsApi.fetchLogs).not.toHaveBeenCalled();
  expect(authFilesApi.list).not.toHaveBeenCalled();
});

test('a stopped fallback keeps file rows until a successful retry delivers its first event', async () => {
  window.localStorage.setItem('logsPage.liveEnabled', 'true');
  const error = Object.assign(new Error('unsupported'), { status: 404 });
  let reject!: (reason: Error) => void;
  vi.mocked(stream.streamLiveLogs)
    .mockRejectedValueOnce(error)
    .mockImplementationOnce(
      () =>
        new Promise((_, fail) => {
          reject = fail;
        })
    );
  renderLogs();
  await screen.findByText('first message');
  toggle('logs.auto_refresh');
  button('logs.live_reconnect');
  await waitFor(() => expect(stream.streamLiveLogs).toHaveBeenCalledTimes(2));
  await act(async () => reject(error));
  await screen.findByText(i18n.t('console_overview.polling_stopped'));
  expect(logsApi.fetchLogs).toHaveBeenCalledOnce();
  expect(screen.getByText('first message')).toBeTruthy();
  vi.mocked(stream.streamLiveLogs).mockImplementationOnce(() => new Promise(() => {}));
  button('logs.live_reconnect');
  const callbacks = vi.mocked(stream.streamLiveLogs).mock.calls[2][1];
  act(() => {
    callbacks.onOpen?.();
    callbacks.onEvent({ cursor: 1, timestamp: '', level: 'info', message: 'first live row' });
  });
  follow();
  expect(screen.getByText('first live row')).toBeTruthy();
  expect(screen.queryByText('first message')).toBeNull();
});

test('a nontransient live query failure waits for a user retry', async () => {
  window.localStorage.setItem('logsPage.liveEnabled', 'true');
  vi.mocked(stream.streamLiveLogs).mockRejectedValueOnce(
    Object.assign(new Error('invalid field'), { status: 400 })
  );
  renderLogs();
  await screen.findByText(i18n.t('console_overview.live_failed'));
  expect(screen.getByText('invalid field')).toBeTruthy();
  vi.useFakeTimers();
  await advance();
  expect(stream.streamLiveLogs).toHaveBeenCalledOnce();
  await act(async () => {
    button('logs.live_reconnect');
  });
  expect(stream.streamLiveLogs).toHaveBeenCalledTimes(2);
  expect(logsApi.fetchLogs).not.toHaveBeenCalled();
});

test('an old clear confirmation cannot delete logs after a disconnect or reconnect to the same address', async () => {
  const clear = vi.spyOn(logsApi, 'clearLogs').mockResolvedValue({});
  renderLogs();
  await screen.findByText('first message');
  tab('Clear runtime log files');
  const confirm = useNotificationStore.getState().confirmation.options?.onConfirm;
  expect(confirm).toBeDefined();
  act(() => {
    useAuthStore.setState({ connectionStatus: 'disconnected' });
  });
  act(() => {
    useAuthStore.setState({ connectionStatus: 'connected' });
  });
  await act(async () => {
    await confirm?.();
  });
  expect(clear).not.toHaveBeenCalled();
  useNotificationStore.getState().hideConfirmation();
});

test('rejects an error-file download that finishes after the connection changes', async () => {
  const save = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  let finish!: () => void;
  const read = vi.spyOn(logsApi, 'downloadErrorLog').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () =>
          resolve({ data: new Blob(['old']) } as Awaited<
            ReturnType<typeof logsApi.downloadErrorLog>
          >);
      })
  );
  renderLogs();
  await screen.findByText('first message');
  tab('Request logs');
  fireEvent.click(await screen.findByRole('button', { name: /error-1.log/ }));
  expect(read).not.toHaveBeenCalled();
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('sensitive');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Download original' }));
  act(() => {
    useAuthStore.setState({ apiBase: 'http://second.test' });
  });
  expect(read.mock.calls[0][1]?.aborted).toBe(true);
  await act(async () => finish());
  expect(save).not.toHaveBeenCalled();
});

test('increments by the opaque cursor even for identical same-second occurrences and preserves it on clear', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.mocked(logsApi.fetchLogs)
    .mockResolvedValueOnce({ ...fileResponse(['[info] repeated']), cursor: 'epoch=a&offset=14' })
    .mockResolvedValueOnce({ ...fileResponse(['[info] repeated']), cursor: 'epoch=a&offset=28' })
    .mockResolvedValueOnce({
      ...fileResponse(['[info] after-clear']),
      cursor: 'epoch=a&offset=42',
    });
  renderLogs();
  await screen.findByText('repeated');
  toggle('logs.auto_refresh');
  await advance();
  expect(logsApi.fetchLogs).toHaveBeenLastCalledWith(
    { cursor: 'epoch=a&offset=14', limit: 10000 },
    expect.any(AbortSignal)
  );
  expect(screen.getAllByText('repeated')).toHaveLength(2);
  button('logs.clear_display_button');
  expect(screen.queryByText('repeated')).toBeNull();
  await advance();
  expect(logsApi.fetchLogs).toHaveBeenLastCalledWith(
    { cursor: 'epoch=a&offset=28', limit: 10000 },
    expect.any(AbortSignal)
  );
  expect(screen.getByText('after-clear')).toBeTruthy();
});

test('keeps file history across skipped lines, advances empty pages and respects clear', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.mocked(logsApi.fetchLogs)
    .mockResolvedValueOnce({ ...fileResponse(['[info] before skip']), cursor: 'first' })
    .mockResolvedValueOnce({ ...fileResponse([]), cursor: 'second', gap: true })
    .mockResolvedValueOnce({ ...fileResponse(['[info] after skip']), cursor: 'third', gap: true })
    .mockResolvedValueOnce({ ...fileResponse(['[info] after clear']), cursor: 'last', gap: true });
  renderLogs();
  await screen.findByText('before skip');
  toggle('logs.auto_refresh');
  await advance();
  expect(screen.getByText('before skip')).toBeTruthy();
  await advance();
  expect(screen.getByText('before skip')).toBeTruthy();
  expect(screen.getByText('after skip')).toBeTruthy();
  expect(screen.getByText(/lines were skipped/)).toBeTruthy();
  button('logs.clear_display_button');
  await advance();
  expect(screen.getByText('after clear')).toBeTruthy();
  expect(screen.queryByText('before skip')).toBeNull();
  expect(screen.queryByText('after skip')).toBeNull();
  expect(vi.mocked(logsApi.fetchLogs).mock.calls.map(([params]) => params?.cursor)).toEqual([
    undefined,
    'first',
    'second',
    'third',
  ]);
});

test('replaces file history after truncation without a redundant fetch', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.mocked(logsApi.fetchLogs)
    .mockResolvedValueOnce({ ...fileResponse(['[info] old generation']), cursor: 'old-position' })
    .mockResolvedValueOnce({
      ...fileResponse(['[info] new generation']),
      cursor: 'new-position',
      gap: true,
      cursor_reset: true,
    });
  renderLogs();
  await screen.findByText('old generation');
  toggle('logs.auto_refresh');
  await advance();
  expect(screen.queryByText('old generation')).toBeNull();
  expect(screen.getByText('new generation')).toBeTruthy();
  expect(screen.getByText(/cursor expired/)).toBeTruthy();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2);
});

test('marks an expired file cursor and falls back to a new bounded snapshot', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.mocked(logsApi.fetchLogs)
    .mockResolvedValueOnce({ ...fileResponse(['[info] old']), cursor: 'old-position' })
    .mockRejectedValueOnce(Object.assign(new Error('rotated'), { status: 410 }))
    .mockResolvedValueOnce({ ...fileResponse(['[info] new']), cursor: 'new-position' });
  renderLogs();
  await screen.findByText('old');
  toggle('logs.auto_refresh');
  await advance();
  expect(screen.queryByText('old')).toBeNull();
  expect(screen.getByText('new')).toBeTruthy();
  expect(screen.getByText(/cursor expired/)).toBeTruthy();
  expect(logsApi.fetchLogs).toHaveBeenLastCalledWith({ limit: 10000 }, expect.any(AbortSignal));
});

test('keeps the mounted runtime window bounded when scrolling, and exports only filtered lines on demand', async () => {
  const save = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  vi.mocked(logsApi.fetchLogs).mockResolvedValue(
    fileResponse(Array.from({ length: 600 }, (_, index) => '[info] sample-' + index))
  );
  renderLogs();
  const region = await screen.findByRole('region', { name: i18n.t('logs.log_content') });
  expect(screen.getByText('sample-599')).toBeTruthy();
  expect(region.querySelectorAll('[data-log-index]').length).toBeLessThanOrEqual(120);
  Object.defineProperties(region, { clientHeight: { value: 360 }, scrollHeight: { value: 44400 } });
  fireEvent.scroll(region, { target: { scrollTop: 0 } });
  expect(screen.getByText('sample-0')).toBeTruthy();
  expect(screen.queryByText('sample-599')).toBeNull();
  fireEvent.scroll(region, { target: { scrollTop: 44040 } });
  expect(screen.getByText('sample-599')).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'sample-312' } });
  await screen.findByText('sample-312');
  fireEvent.click(screen.getByRole('button', { name: 'Download matching lines' }));
  expect(await save.mock.calls[0][0].blob.text()).toBe('[info] sample-312');
});

test('choosing the current fallback as the file source preserves the stopped file snapshot', async () => {
  window.localStorage.setItem('logsPage.liveEnabled', 'true');
  vi.mocked(stream.streamLiveLogs).mockRejectedValue(
    Object.assign(new Error('legacy'), { status: 404 })
  );
  renderLogs();
  await screen.findByText('first message');
  toggle('logs.auto_refresh');
  tab('File');
  expect(screen.getByText('first message')).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: i18n.t('logs.auto_refresh') })).toHaveProperty(
    'checked',
    false
  );
  expect(logsApi.fetchLogs).toHaveBeenCalledOnce();
});

test('a manual read cancelled while hidden can be retried on return', async () => {
  renderLogs();
  await screen.findByText('first message');
  vi.mocked(logsApi.fetchLogs).mockImplementationOnce(() => new Promise(() => {}));
  button('logs.refresh_button');
  visibility(true);
  expect(vi.mocked(logsApi.fetchLogs).mock.calls[1][1]?.aborted).toBe(true);
  visibility(false);
  expect(screen.getByRole('button', { name: i18n.t('logs.refresh_button') })).toHaveProperty(
    'disabled',
    false
  );
  button('logs.refresh_button');
  await waitFor(() => expect(logsApi.fetchLogs).toHaveBeenCalledTimes(3));
});

test('permission loss clears cached runtime entries and suspends file polling', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  renderLogs();
  await screen.findByText('first message');
  vi.mocked(logsApi.fetchLogs).mockRejectedValueOnce({ status: 403 });
  toggle('logs.auto_refresh');
  await advance();
  expect(screen.getByText('Log access denied')).toBeTruthy();
  expect(screen.queryByText('first message')).toBeNull();
  await advance();
  expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2);
});

test('legacy error metadata is paged locally and still searchable beyond the visible page', async () => {
  vi.mocked(logsApi.fetchErrorLogs).mockResolvedValue({
    files: Array.from({ length: 103 }, (_, i) => ({ name: 'error-' + i + '.log' })),
  });
  renderLogs('/logs?tab=files');
  await screen.findByText('error-0.log');
  expect(screen.getAllByRole('listitem')).toHaveLength(50);
  tab('Next');
  expect(screen.getByText('error-50.log')).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'error-102' } });
  expect(screen.getByText('error-102.log')).toBeTruthy();
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(logsApi.fetchErrorLogs).toHaveBeenCalledOnce();
});
