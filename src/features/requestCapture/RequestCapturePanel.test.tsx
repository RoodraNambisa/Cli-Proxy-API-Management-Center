import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useSearchParams } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { apiClient } from '@/services/api/client';
import { usageApi } from '@/services/api/usage';
import { authFilesApi } from '@/services/api/authFiles';
import { useAuthStore, useConfigStore } from '@/stores';
import * as download from '@/utils/download';
import { createCaptureApi } from './api';
import { defaults, startRequest } from '@/domain/requestCapture/settings';
import { RequestCapturePanel } from './RequestCapturePanel';
import { compare, type CompareInput, type Comparison } from './compare';
import type { Current, Directory, Part, Session, Summary } from '@/domain/requestCapture/types';

vi.mock('./compare.worker?worker&inline', () => ({
  default: class {
    onmessage?: (event: { data: Comparison }) => void;
    postMessage(input: CompareInput) {
      this.onmessage?.({ data: compare(input) });
    }
    terminate() {}
  },
}));

const root = '/request-captures';
const records = root + '/session1/records';
const detail = records + '/record1';
const ownerHeader = 'X-CPA-Capture-Key';
const keyId = '1234567890abcdef1234567890abcdef';
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const edit = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const choose = (label: string, name: string) => {
  click(label);
  fireEvent.click(screen.getByRole('option', { name }));
};
const row: Summary = {
  id: 'record1',
  request_id: 'abc-123',
  model: 'demo-model',
  method: 'POST',
  path: '/v1/responses',
  started_at: '2026-01-01T00:00:00Z',
  status: 200,
  state: 'completed',
  protocol: 'SSE',
  duration_ms: 123,
  auth_index: 'credential-two',
  attempts: 2,
  sends: 2,
  bytes: 128,
  processing: false,
  truncated: false,
};
const session: Session = {
  id: 'session1',
  running: true,
  owned: true,
  started_at: row.started_at,
  expires_at: '2026-01-01T00:05:00Z',
  mode: 'next',
  retention_seconds: 600,
  memory_mib: 1024,
  records: 100,
  max_in_flight: 0,
  max_record_kib: 0,
  retained_bytes: 128,
  active: 0,
  completed: 1,
  dropped: 0,
  truncated: 0,
  version: 1,
};
function part(id: string, kind: Part['kind'], send = 0): Part {
  return {
    id,
    kind,
    send,
    content_type: 'application/json',
    observed_bytes: 20,
    retained_bytes: 20,
    truncated: false,
    processing: false,
  };
}
function directory(): Directory {
  const attempt = {
    number: 2,
    send: 2,
    status: 200,
    duration_ms: 21,
    auth_index: 'credential-two',
    provider: 'fixture',
    transport: 'HTTP',
    model: 'model-b',
  };
  return {
    record: row,
    attempts: [
      { ...attempt, number: 1, send: 0, status: 0, error_code: 'not_dispatched' },
      { ...attempt, send: 1, status: 503, error: 'retry me' },
      attempt,
    ],
    parts: [
      part('client', 'client.request.body'),
      part('first', 'upstream.request.body', 1),
      part('second', 'upstream.request.body', 2),
      part('up', 'upstream.response.body', 2),
      part('reply', 'client.response.body'),
      part('req-h', 'client.request.headers'),
      part('out-h', 'upstream.request.headers', 2),
      part('up-h', 'upstream.response.headers', 2),
      part('reply-h', 'client.response.headers'),
    ],
    events: [
      {
        part_id: 'up',
        kind: 'upstream.response.body',
        send: 2,
        seq: 31,
        type: 'response.completed',
        at_ms: 90,
        offset: 6,
        bytes: 12,
      },
    ],
  };
}

type PostArgs = Parameters<typeof apiClient.postAtConnection>;
type Credential = {
  name: string;
  provider: string;
  priority: number;
  email?: string;
  file?: string;
};

function mockServer(capture: Session = session) {
  const current: Current = {
    allowed: true,
    instance_id: 'alpha',
    limits: {
      max_duration_seconds: 900,
      max_retention_seconds: 1800,
      max_records: 100,
      max_memory_mib: 1024,
      max_record_kib: 0,
      max_in_flight: 0,
    },
    session: null,
  };
  const data = directory();
  const results = { items: [row], total: 1, version: 1 };
  const payload: Record<string, string> = {
    client: '{"source":"client"}',
    first: '{"source":"retry"}',
    second: '{"source":"client","service_tier":"priority"}',
    up: '{"result":"upstream"}',
    reply: '{"result":"downstream"}',
    'req-h': '{"X-Example":["a"]}',
    'out-h': '{"X-Example":["b"]}',
    'up-h': '{"Via":"up"}',
    'reply-h': '{"Via":"down"}',
  };
  const read = vi.fn(async (url: string, offset: number): Promise<unknown> => {
    if (url === root + '/current') return { ...current };
    if (url === records) return results;
    if (url === detail) return data;
    if (url === detail + '/export')
      return new Blob(['{"redacted":true,"content":{},"complete":true}'], {
        type: 'application/json',
      });
    if (url.startsWith(detail + '/parts/'))
      return {
        text: offset ? 'event chunk' : payload[url.slice(url.lastIndexOf('/') + 1)],
        truncated: false,
      };
    throw new Error('Unexpected request');
  });
  const get = vi
    .spyOn(apiClient, 'getAtConnection')
    .mockImplementation(async (_connection, url, config) => read(url, config?.params?.offset ?? 0));
  const credentials: Record<string, Credential> = {};
  const lookup = vi.fn(async (...[, , body]: PostArgs) => {
    const request = body as
      | { indexes: string[] }
      | { page: number; page_size: number; search: string };
    const namesFor = (ids: string[]) =>
      Object.fromEntries(ids.filter((id) => credentials[id]).map((id) => [id, credentials[id]]));
    if ('indexes' in request) return { names: namesFor(request.indexes) };
    const { page, page_size, search } = request;
    const matches = Object.keys(credentials).filter((id) =>
      [id, credentials[id].name, credentials[id].email, credentials[id].file].some((part) =>
        part?.toLowerCase().includes(search.toLowerCase())
      )
    );
    const indexes = matches.slice((page - 1) * page_size, page * page_size);
    return { names: namesFor(indexes), indexes, total: matches.length };
  });
  const post = vi.fn(async (...[, url]: PostArgs): Promise<unknown> => {
    if (url === root) current.session = { ...capture };
    else if (url === root + '/session1/stop') current.session = { ...capture, running: false };
    else throw new Error('Unexpected POST');
    return { ...current };
  });
  vi.spyOn(apiClient, 'postAtConnection').mockImplementation((...args) =>
    args[1] === '/routing/credential-options' ? lookup(...args) : post(...args)
  );
  const remove = vi
    .spyOn(apiClient, 'deleteAtConnection')
    .mockImplementation(async (_connection, url) => {
      if (url === records) {
        results.items = [];
        results.total = 0;
      } else if (url === root + '/session1') current.session = null;
      else throw new Error('Unexpected DELETE');
      return {};
    });
  const paths = () => get.mock.calls.map((call) => call[1]);
  return { current, data, results, get, post, lookup, credentials, remove, paths, read };
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({ items: [] });
  apiClient.setConfig({ apiBase: 'http://fixture.invalid', managementKey: '' });
  useAuthStore.setState({
    isAuthenticated: true,
    connectionStatus: 'connected',
    serverIdMismatch: false,
    apiBase: 'http://fixture.invalid',
  });
  useConfigStore.setState({ config: { requestLog: false, requestErrorLog: false } });
});

afterEach(() => {
  vi.useRealTimers();
});

test.each([200, 403])(
  'a late %i from a previous panel cannot revoke the next capture',
  async (status) => {
    const server = mockServer();
    const lifetime = new AbortController();
    const signal = new AbortController().signal;
    try {
      const old = createCaptureApi(apiClient.captureConnection(), lifetime.signal);
      const current = createCaptureApi(apiClient.captureConnection(), lifetime.signal);
      let reject!: (error: unknown) => void;
      let complete!: (value: Current) => void;
      server.get.mockReturnValueOnce(
        new Promise<Current>((resolve, fail) => {
          reject = fail;
          complete = resolve;
        })
      );
      const late = old.current(signal);
      const draft = startRequest(
        defaults(server.current.limits, { authIndex: '', model: '', requestId: '' })
      );
      await current.start(draft, signal);
      if (status === 403) reject({ status });
      else complete({ ...server.current, session: null });
      await expect(late).rejects.toMatchObject({ name: 'AbortError' });
      await expect(
        current.list(session.id, { offset: 0, requestId: '', failed: false }, signal)
      ).resolves.toMatchObject({ total: 1 });
    } finally {
      lifetime.abort();
    }
  }
);

test('retired connections and aborted starts never claim or replace a capture', async () => {
  const server = mockServer();
  const lifetime = new AbortController();
  const signal = new AbortController().signal;
  const api = createCaptureApi(apiClient.captureConnection(), lifetime.signal);
  const draft = startRequest(
    defaults(server.current.limits, { authIndex: '', model: '', requestId: '' })
  );
  try {
    await api.start(draft, signal);
    const aborted = new AbortController();
    aborted.abort();
    await expect(api.start(draft, aborted.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(api.pendingStart()).toBe(false);
    lifetime.abort();
    await expect(api.start(draft, signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(api.settings()).toBeUndefined();
    expect(server.post).toHaveBeenCalledTimes(1);
  } finally {
    api.forget();
    lifetime.abort();
  }
});

async function start(content = false) {
  await screen.findByText('New in-memory capture');
  if (content) {
    click('All four bodies');
    click(/Capture next/);
    click(/Confirm capture/);
  } else click(/Capture next/);
  await screen.findByRole('button', { name: /demo-model/ });
}

async function openCaptureAt(clientTime: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(clientTime));
  await act(async () => {
    render(<RequestCapturePanel active />);
  });
  click('All four bodies');
  click(/Capture next/);
  await act(async () => click(/Confirm capture/));
  await act(async () => click(/demo-model/));
  expect(screen.getByText('$.service_tier')).toBeTruthy();
}

function pendingExport(server: ReturnType<typeof mockServer>) {
  let finish!: (blob: Blob) => void;
  server.read.mockImplementationOnce(
    () =>
      new Promise<Blob>((resolve) => {
        finish = resolve;
      })
  );
  click('Download redacted JSON');
  return {
    signal: server.get.mock.lastCall?.[2]?.signal,
    complete: () => act(async () => finish(new Blob(['{"content":{},"complete":true}']))),
  };
}

test('requires explicit creation and confirmation, maps exact filters, and never persists the owner key', async () => {
  const server = mockServer();
  server.credentials.abc123 = { name: 'Primary account', provider: 'codex', priority: 1 };
  const search = '?tab=capture&auth_index=abc123&model=model-a&request_id=history-1';
  const oldLocation = window.location.href;
  render(
    <MemoryRouter initialEntries={['/logs' + search]}>
      <RequestCapturePanel active />
    </MemoryRouter>
  );
  await screen.findByText('New in-memory capture');
  expect(server.paths()).toEqual([root + '/current']);
  expect(server.post).not.toHaveBeenCalled();
  expect((screen.getByLabelText('Client model') as HTMLInputElement).value).toBe('model-a');
  await waitFor(() => expect(button('Credential').textContent).toContain('Primary account'));
  expect(server.lookup.mock.calls.map((call) => call[2])).toEqual([{ indexes: ['abc123'] }]);
  expect(server.lookup.mock.calls[0][0]).toEqual(server.get.mock.calls[0][0]);
  expect(button('Metadata only').getAttribute('aria-pressed')).toBe('true');
  click('Compare requests');
  expect((screen.getByLabelText('Client request Body') as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText('Upstream response Body') as HTMLInputElement).checked).toBe(false);
  click('All four bodies');
  fireEvent.click(screen.getByLabelText('Client request Headers'));
  choose('Mode', 'Continuous');
  choose('Outcome', 'Retried');
  edit('API key', 'sk-placeholder');
  expect((button(/Start continuous/) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByText(/sk-placeholder/)).toBeNull();
  edit('API key', keyId);
  edit('Request path', '/v1/responses, /v1/messages');
  edit('Upstream model', 'model-b');
  edit('Max in flight', '37');
  click(/Start continuous/);
  await waitFor(() =>
    expect(screen.getByText('Current filters').parentElement?.textContent).toContain(
      'Credential Primary account'
    )
  );
  const scope = screen.getByText('Current filters').parentElement?.textContent;
  for (const text of [
    'Client model model-a',
    'Upstream model model-b',
    'API key …abcdef',
    'Request path /v1/responses, /v1/messages',
    'Retried',
    'Continuous',
    'Content 5/8',
  ])
    expect(scope).toContain(text);
  expect(scope).not.toContain(keyId);
  expect(server.post).not.toHaveBeenCalled();
  click(/Confirm capture/);
  await screen.findByRole('button', { name: /demo-model/ });
  const [, url, body, config] = server.post.mock.calls[0];
  expect(url).toBe(root);
  expect(body).toEqual({
    mode: 'continuous',
    duration_seconds: 300,
    retention_seconds: 600,
    filters: {
      client_models: ['model-a'],
      upstream_models: ['model-b'],
      credential_refs: ['abc123'],
      key_refs: [keyId],
      paths: ['/v1/responses', '/v1/messages'],
      outcome: 'retried',
    },
    parts: [
      'client.request.body',
      'upstream.request.body',
      'upstream.response.body',
      'client.response.body',
      'client.request.headers',
    ],
    stream_events: true,
    limits: { memory_mib: 1024, records: 100, record_kib: 0, in_flight: 37 },
  });
  const key = config?.headers?.[ownerHeader];
  expect(key).toMatch(/^[a-f0-9]{64}$/);
  for (const [, path, options] of server.get.mock.calls.slice(1)) {
    expect(options?.headers?.[ownerHeader]).toBe(key);
    expect(JSON.stringify([path, options?.params])).not.toContain(key);
    expect(JSON.stringify([path, options?.params])).not.toContain(keyId);
  }
  expect(server.get.mock.calls.find((call) => call[1] === records)?.[2]?.params).toEqual({
    limit: 50,
    offset: 0,
  });
  expect(window.location.href).toBe(oldLocation);
  expect(JSON.stringify([localStorage, sessionStorage])).not.toContain(key);
  expect(server.paths()).not.toContain(detail);
});

test('looks up TPS only for the open capture, without reading content or repeating on refresh', async () => {
  const server = mockServer();
  server.data.parts = [];
  vi.mocked(usageApi.getUsageDetails).mockResolvedValue({
    request_id_supported: true,
    items: [{ request_id: row.request_id, tps: 28.75 }],
  });
  render(<RequestCapturePanel active />);
  await start();
  expect(usageApi.getUsageDetails).not.toHaveBeenCalled();
  click(/demo-model/);
  const metric = await screen.findByTitle(i18n.t('throughput.hint'));
  expect(metric.textContent).toBe(i18n.t('throughput.tps') + ' 28.75');
  expect(usageApi.getUsageDetails).toHaveBeenCalledWith(
    { request_id: row.request_id, image_aggregation_role: 'all', limit: 2 },
    { signal: expect.any(AbortSignal) }
  );
  click('Refresh details');
  await screen.findByText('Summary only. No message content captured.');
  expect(server.paths().some((url) => url.includes('/parts/'))).toBe(false);
  expect(usageApi.getUsageDetails).toHaveBeenCalledOnce();
});

test('does not show TPS when the capture directory identifies a different credential', async () => {
  const server = mockServer();
  server.results.items = [{ ...row, auth_index: undefined }];
  server.data.record = { ...row, auth_index: 'credential-two' };
  server.data.parts = [];
  vi.mocked(usageApi.getUsageDetails).mockResolvedValue({
    request_id_supported: true,
    items: [{ request_id: row.request_id, auth_index: 'credential-one', tps: 87.55 }],
  });
  render(<RequestCapturePanel active />);
  await start();
  click(/demo-model/);
  await screen.findByText('Summary only. No message content captured.');
  expect(usageApi.getUsageDetails).toHaveBeenCalledOnce();
  expect(screen.queryByTitle(i18n.t('throughput.hint'))).toBeNull();
});

test('does not assign a connection-wide request ID to a numbered capture turn', async () => {
  const server = mockServer();
  const turn: Summary = { ...row, protocol: 'WS', turn: 2 };
  server.results.items = [turn];
  server.data.record = turn;
  server.data.parts = [];
  render(<RequestCapturePanel active />);
  await start();
  click(/demo-model/);
  await screen.findByText('Summary only. No message content captured.');
  expect(usageApi.getUsageDetails).not.toHaveBeenCalled();
});

test('unavailable usage leaves the captured detail open without an alert', async () => {
  const server = mockServer();
  server.data.parts = [];
  vi.mocked(usageApi.getUsageDetails).mockRejectedValue({ status: 403 });
  render(<RequestCapturePanel active />);
  await start();
  click(/demo-model/);
  await screen.findByText('Summary only. No message content captured.');
  expect(usageApi.getUsageDetails).toHaveBeenCalledOnce();
  expect(screen.queryByTitle(i18n.t('throughput.hint'))).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('keeps a stopped owner session readable, and confirms clear and destroy separately', async () => {
  const server = mockServer();
  server.data.parts = [];
  server.results.items = [{ ...row, truncated: true, omitted_reason: 'memory_budget' }];
  render(<RequestCapturePanel active />);
  await start();
  expect(server.post.mock.calls[0][2]).toMatchObject({
    parts: [],
    stream_events: false,
    limits: { record_kib: 0, in_flight: 0 },
  });
  const key = server.post.mock.calls[0][3]?.headers?.[ownerHeader];
  click('Stop');
  await screen.findByRole('button', { name: /demo-model/ });
  expect(server.post.mock.calls[1][1]).toBe(root + '/session1/stop');
  expect(server.post.mock.calls[1][3]?.headers?.[ownerHeader]).toBe(key);
  click(/demo-model/);
  await screen.findByText('Summary only. No message content captured.');
  expect(screen.getByText(/response.completed/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Diff' })).toBeNull();
  expect(screen.getAllByText(/Budget reached/).length).toBeGreaterThan(0);
  expect(server.paths().some((url) => url.includes('/parts/'))).toBe(false);
  click('Clear records');
  click('Cancel');
  expect(server.remove).not.toHaveBeenCalled();
  click('Clear records');
  click('Permanently delete');
  await screen.findByText('No matching records');
  expect(server.remove.mock.calls[0][1]).toBe(records);
  expect(server.remove.mock.calls[0][2]?.headers?.[ownerHeader]).toBe(key);
  click('Clear and end session');
  click('Permanently delete');
  await screen.findByText('New in-memory capture');
  expect(server.remove.mock.calls[1][1]).toBe(root + '/session1');
  expect(server.remove.mock.calls[1][2]?.params).toBeUndefined();
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBeUndefined();
  server.results.items = [row];
  await start();
  expect(server.post.mock.calls[2][3]?.headers?.[ownerHeader]).not.toBe(key);
});

test('requires a second confirmation to destroy a foreign capture and never fetches records', async () => {
  const server = mockServer();
  server.current.session = { ...session, owned: false };
  render(<RequestCapturePanel active />);
  await screen.findByText(/Only the initiating page/);
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Clear records' })).toBeNull();
  expect(server.paths()).toEqual([root + '/current']);
  click('Stop and clear');
  expect(server.remove).not.toHaveBeenCalled();
  expect(screen.getByText(/another page/)).toBeTruthy();
  click('Permanently delete');
  await screen.findByText('New in-memory capture');
  expect(server.remove.mock.calls[0][2]?.params).toEqual({ confirm: 'destroy' });
  expect(server.remove.mock.calls[0][2]?.headers?.[ownerHeader]).toBeUndefined();
});

test('loads all eight sections on demand, pairs by physical send, and follows event offsets', async () => {
  const server = mockServer();
  const saved = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  render(<RequestCapturePanel active />);
  await start(true);
  click(/demo-model/);
  await screen.findByText('$.service_tier');
  expect(server.paths().filter((path) => path.includes('/parts/'))).toEqual([
    detail + '/parts/client',
    detail + '/parts/second',
  ]);
  click('Raw');
  expect(screen.getByText('{"source":"client"}')).toBeTruthy();
  click('JSON');
  await screen.findByText(/"source": "client",/);
  click(/Attempt 2 · Send 1/);
  await screen.findByText(/"source": "retry"/);
  expect(screen.getByText('retry me')).toBeTruthy();
  expect(server.paths().filter((path) => path === detail + '/parts/client')).toHaveLength(1);
  click(/Attempt 1 · Not sent/);
  expect(screen.getByText('not_dispatched')).toBeTruthy();
  expect(screen.queryByText(/"retry"/)).toBeNull();
  click(/Attempt 2 · Send 1/);
  click('Response');
  expect(screen.getByText(/Client response is shown/)).toBeTruthy();
  expect(server.paths()).not.toContain(detail + '/parts/reply');
  click(/Attempt 2 · Send 2/);
  click('Diff');
  await screen.findByText('$.result');
  click('Headers');
  await screen.findByText('$.via');
  click('Request');
  await screen.findByText('$.x-example');
  click('Events');
  expect(screen.getByText(/response.completed/)).toBeTruthy();
  click('Show chunk');
  await screen.findByText('event chunk');
  const chunks = server.get.mock.calls.filter((call) => call[1].includes('/parts/'));
  expect(chunks.some((call) => call[1].endsWith('/up') && call[2]?.params.offset === 6)).toBe(true);
  expect(new Set(chunks.map((call) => call[1]))).toHaveLength(9);
  expect(chunks.every((call) => call[2]?.params.limit === 65536)).toBe(true);
  click('Download redacted JSON');
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(saved.mock.calls[0][0].filename).toBe('cpa-capture-redacted.json');
  const downloadCall = server.get.mock.calls.find((call) => call[1] === detail + '/export');
  expect(downloadCall?.[2]?.responseType).toBe('blob');
  expect(downloadCall?.[2]?.timeout).toBe(0);
  expect(downloadCall?.[2]?.headers?.[ownerHeader]).toBe(
    server.post.mock.calls[0][3]?.headers?.[ownerHeader]
  );
});

test('rejects interrupted exports and checks only the bounded tail of a complete blob', async () => {
  const server = mockServer();
  const saved = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  render(<RequestCapturePanel active />);
  await start(true);
  click(/demo-model/);
  await screen.findByText('$.service_tier');
  for (const body of [
    '{"content":{"part":"cut',
    '{"content":{}}',
    '{"content":{"complete":true}}',
    '{"content":{"part":{},"complete":true}',
    '{"other":{},"complete":true}',
    '{"content":{},"complete":false}',
    '{"content":{},"complete":"true"}',
    '{"content":{},"complete":true',
    '{"content":{},"complete":true}trailing',
  ]) {
    server.read.mockResolvedValueOnce(new Blob([body], { type: 'application/json' }));
    click('Download redacted JSON');
    await screen.findByText('Export interrupted. No file saved.');
    expect(saved).not.toHaveBeenCalled();
  }
  const payload = '{"content":{"part":"' + 'x'.repeat(128 * 1024) + '"}\n, "complete" : true }\r\n';
  server.read.mockResolvedValueOnce(new Blob([payload], { type: 'text/html' }));
  click('Download redacted JSON');
  await screen.findByText('Export interrupted. No file saved.');
  expect(saved).not.toHaveBeenCalled();
  const blob = new Blob([payload], { type: 'application/json' });
  const whole = vi.spyOn(blob, 'text');
  const slice = vi.spyOn(blob, 'slice');
  server.read.mockResolvedValueOnce(blob);
  click('Download redacted JSON');
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(saved.mock.calls[0][0].blob).toBe(blob);
  expect(whole).not.toHaveBeenCalled();
  expect(slice.mock.results[0].value.size).toBeLessThanOrEqual(4096);
  expect(screen.queryByText(/Export interrupted/)).toBeNull();
});

test('cancels an export without closing details or interfering with a new download', async () => {
  const server = mockServer();
  const saved = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  render(<RequestCapturePanel active />);
  await start(true);
  click(/demo-model/);
  await screen.findByText('$.service_tier');
  const pending: ((blob: Blob) => void)[] = [];
  const delay = () => new Promise<Blob>((resolve) => pending.push(resolve));
  server.read.mockImplementationOnce(delay).mockImplementationOnce(delay);
  click('Download redacted JSON');
  const first = server.get.mock.lastCall?.[2]?.signal;
  click('Cancel export');
  expect(first?.aborted).toBe(true);
  click('Download redacted JSON');
  const second = server.get.mock.lastCall?.[2]?.signal;
  const blob = new Blob(['{"content":{},"complete":true}']);
  await act(async () => pending[0](blob));
  expect(saved).not.toHaveBeenCalled();
  expect(second?.aborted).toBe(false);
  expect(screen.getByText('$.service_tier')).toBeTruthy();
  await act(async () => pending[1](blob));
  expect(saved).toHaveBeenCalledTimes(1);
  expect(button('Download redacted JSON')).toBeTruthy();
});

test('keeps an export through a transient poll failure and cancels it when ownership is lost', async () => {
  const server = mockServer();
  const saved = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  render(<RequestCapturePanel active />);
  await start(true);
  click(/demo-model/);
  await screen.findByText('$.service_tier');
  vi.useFakeTimers();
  await act(async () => {
    click('Refresh capture status');
  });
  const { signal, complete } = pendingExport(server);
  server.read.mockRejectedValueOnce({ status: 502 });
  await advance(1000);
  expect(signal?.aborted).toBe(false);
  expect(button('Cancel export')).toBeTruthy();
  await advance(32000);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(signal?.aborted).toBe(false);
  server.current.session = { ...session, owned: false };
  await advance(1000);
  expect(signal?.aborted).toBe(true);
  expect(screen.queryByText('$.service_tier')).toBeNull();
  await complete();
  expect(saved).not.toHaveBeenCalled();
});

test.each(['2025-12-01T00:00:00Z', '2026-02-01T00:00:00Z'])(
  'expires an early stop offline without renewing on polls or assuming clock sync (%s)',
  async (clientTime) => {
    const server = mockServer({ ...session, retention_seconds: 12 });
    const saved = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
    server.results.items = [{ ...row, duration_ms: 400 }];
    await openCaptureAt(clientTime);
    const pending = pendingExport(server);
    server.current.session = {
      ...session,
      running: false,
      stopped_at: '2026-01-01T00:00:00.400Z',
      retention_seconds: 12,
    };
    await advance(11000);
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    server.read.mockRejectedValue({ status: 503 });
    await act(async () => click('Refresh capture status'));
    await advance(1399);
    expect(pending.signal?.aborted).toBe(false);
    expect(screen.getByText('$.service_tier')).toBeTruthy();
    await advance(1);
    expect(pending.signal?.aborted).toBe(true);
    expect(screen.queryByText('$.service_tier')).toBeNull();
    expect(screen.queryByRole('button', { name: /demo-model/ })).toBeNull();
    await pending.complete();
    expect(saved).not.toHaveBeenCalled();
    await act(async () => click('Refresh capture status'));
    expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBeUndefined();
  }
);

test('does not reuse an expired owner key when background timers were suspended', async () => {
  const server = mockServer({ ...session, retention_seconds: 5 });
  await openCaptureAt('2025-12-01T00:00:00Z');
  server.current.session = {
    ...session,
    running: false,
    stopped_at: '2026-01-01T00:00:01Z',
    retention_seconds: 5,
  };
  await advance(1000);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  fireEvent(document, new Event('visibilitychange'));
  const before = server.get.mock.calls.length;
  vi.setSystemTime(new Date('2025-12-01T00:00:07Z'));
  hidden.mockReturnValue(false);
  await act(async () => {
    fireEvent(document, new Event('visibilitychange'));
  });
  expect(server.paths().slice(before)).toEqual([root + '/current']);
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBeUndefined();
  expect(screen.getByText(/Only the initiating page/)).toBeTruthy();
});

test('rejects an export that settles past the deadline before the timer runs', async () => {
  const server = mockServer({
    ...session,
    running: false,
    stopped_at: session.started_at,
    retention_seconds: 5,
  });
  const saved = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  await openCaptureAt('2025-12-01T00:00:00Z');
  const pending = pendingExport(server);
  vi.setSystemTime(new Date('2025-12-01T00:00:06Z'));
  await pending.complete();
  expect(saved).not.toHaveBeenCalled();
  expect(screen.queryByText('$.service_tier')).toBeNull();
});

test('keeps the selected content and export throughout a slow stop and its refresh', async () => {
  const server = mockServer();
  const saved = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  render(<RequestCapturePanel active />);
  await start(true);
  click(/demo-model/);
  await screen.findByText('$.service_tier');
  const pending = pendingExport(server);
  let stop!: () => void;
  server.post.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        stop = () => {
          server.current.session = { ...session, running: false, stopped_at: session.started_at };
          resolve({ ...server.current });
        };
      })
  );
  click('Stop');
  expect(pending.signal?.aborted).toBe(false);
  expect(screen.getByText('$.service_tier')).toBeTruthy();
  await act(async () => stop());
  expect(button('Cancel export')).toBeTruthy();
  expect(server.paths().filter((path) => path === detail)).toHaveLength(1);
  await pending.complete();
  expect(saved).toHaveBeenCalledTimes(1);
  expect(screen.getByText('$.service_tier')).toBeTruthy();
});

test('uses the stop response deadline even if the next status read never settles', async () => {
  const server = mockServer({ ...session, mode: 'continuous', retention_seconds: 3 });
  server.results.items = [{ ...row, state: 'streaming' }];
  await openCaptureAt('2025-12-01T00:00:00Z');
  await advance(500);
  const pending = pendingExport(server);
  server.post.mockResolvedValueOnce({
    ...server.current,
    session: {
      ...server.current.session,
      running: false,
      stopped_at: '2026-01-01T00:00:00.500Z',
    },
  });
  server.read.mockImplementation(() => new Promise(() => {}));
  await act(async () => click('Stop'));
  const status = server.get.mock.lastCall?.[2]?.signal;
  await advance(2999);
  expect(screen.getByText('$.service_tier')).toBeTruthy();
  expect(pending.signal?.aborted).toBe(false);
  await advance(1);
  expect(status?.aborted).toBe(true);
  expect(pending.signal?.aborted).toBe(true);
  expect(screen.queryByText('$.service_tier')).toBeNull();
});

test('reads bounded chunks without diffing truncated content and aborts closed downloads', async () => {
  const server = mockServer();
  const saved = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  const read = server.read.getMockImplementation()!;
  server.data.parts[0].retained_bytes = 200000;
  let finish!: (blob: Blob) => void;
  server.read.mockImplementation(async (url, offset) => {
    if (url === detail + '/parts/client')
      return offset === 0
        ? { text: 'first-safe-chunk', next_offset: 65534, truncated: false }
        : { text: 'last-safe-chunk', truncated: true, omitted_reason: 'queue_full' };
    if (url === detail + '/export')
      return new Promise<Blob>((resolve) => {
        finish = resolve;
      });
    return read(url, offset);
  });
  render(<RequestCapturePanel active />);
  await start(true);
  click(/demo-model/);
  await screen.findByText('first-safe-chunk');
  expect(screen.queryByText('$.service_tier')).toBeNull();
  click('Next chunk');
  await screen.findByText('last-safe-chunk');
  expect(screen.queryByText('first-safe-chunk')).toBeNull();
  expect(screen.getByText('Processing queue full')).toBeTruthy();
  expect(server.read).toHaveBeenCalledWith(detail + '/parts/client', 65534);
  click('Download redacted JSON');
  const signal = server.get.mock.lastCall?.[2]?.signal;
  click('Close details');
  expect(signal?.aborted).toBe(true);
  await act(async () => finish(new Blob(['x'])));
  expect(saved).not.toHaveBeenCalled();
});

test('follows a growing SSE part beyond the directory size and rejects stale cursors', async () => {
  const server = mockServer();
  const read = server.read.getMockImplementation()!;
  const stream = part('up', 'upstream.response.body', 2);
  server.data.parts = [
    { ...stream, content_type: 'text/event-stream', retained_bytes: 40000, observed_bytes: 40000 },
    {
      ...part('reply', 'client.response.body'),
      retained_bytes: 0,
      omitted_reason: 'memory_budget',
    },
  ];
  const url = detail + '/parts/up';
  server.read.mockImplementation(async (path, offset) => {
    if (path !== url) return read(path, offset);
    return { text: offset ? 'new events' : 'first events', next_offset: 65536 };
  });
  render(<RequestCapturePanel active />);
  await start(true);
  click(/demo-model/);
  await screen.findByText('first events');
  expect(server.paths()).not.toContain(detail + '/parts/reply');
  expect(screen.getByText(/Budget reached/)).toBeTruthy();
  click('Next chunk');
  await screen.findByText('new events');
  expect(server.read).toHaveBeenCalledWith(url, 65536);
  expect(screen.queryByRole('button', { name: 'Next chunk' })).toBeNull();
  click('Previous chunk');
  await screen.findByText('first events');
  expect(
    server.read.mock.calls.filter(([path]) => path === url).map(([, offset]) => offset)
  ).toEqual([0, 65536, 0]);
});

test('pauses in the background and off-tab, revalidates on return and forgets ownership on connection change', async () => {
  const server = mockServer();
  const view = render(<RequestCapturePanel active={false} />);
  expect(server.get).not.toHaveBeenCalled();
  view.rerender(<RequestCapturePanel active />);
  await start(true);
  const key = server.post.mock.calls[0][3]?.headers?.[ownerHeader];
  click(/demo-model/);
  await screen.findByText('$.service_tier');
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  fireEvent(document, new Event('visibilitychange'));
  expect(screen.queryByText('$.service_tier')).toBeNull();
  const before = server.paths().length;
  vi.useFakeTimers();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3100);
  });
  expect(server.get).toHaveBeenCalledTimes(before);
  hidden.mockReturnValue(false);
  await act(async () => {
    fireEvent(document, new Event('visibilitychange'));
  });
  expect(server.paths().slice(before)).toEqual([root + '/current', records]);
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBe(key);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2100);
  });
  expect(server.paths().slice(before + 2)).toEqual([
    root + '/current',
    records,
    root + '/current',
    records,
  ]);
  view.rerender(<RequestCapturePanel active={false} />);
  const off = server.paths().length;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(server.get).toHaveBeenCalledTimes(off);
  act(() => useAuthStore.setState({ apiBase: 'http://other.invalid' }));
  await act(async () => {
    view.rerender(<RequestCapturePanel active />);
  });
  expect(server.paths().slice(off)).toEqual([root + '/current']);
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBeUndefined();
  expect(screen.getByText(/Only the initiating page/)).toBeTruthy();
});

test('cancels pending reads on clear and discards late data even when the adapter ignores abort', async () => {
  const server = mockServer();
  const read = server.read.getMockImplementation()!;
  let finish!: (chunk: { text: string }) => void;
  server.read.mockImplementation((url, offset) =>
    url.endsWith('/parts/client')
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : read(url, offset)
  );
  render(<RequestCapturePanel active />);
  await start(true);
  click(/demo-model/);
  await waitFor(() => expect(server.paths()).toContain(detail + '/parts/client'));
  const signal = server.get.mock.calls.find((call) => call[1].endsWith('/parts/client'))?.[2]
    ?.signal;
  click('Clear records');
  click('Permanently delete');
  await screen.findByText('Waiting for a match');
  expect(signal?.aborted).toBe(true);
  await act(async () => finish({ text: 'stale-content' }));
  expect(screen.queryByText('stale-content')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Download redacted JSON' })).toBeNull();
});

test('a 403 revokes the owner key and a later refresh cannot restore the old details', async () => {
  const server = mockServer();
  render(<RequestCapturePanel active />);
  await start(true);
  click(/demo-model/);
  await screen.findByText('$.service_tier');
  server.read.mockRejectedValueOnce({ status: 403, message: 'should not be shown' });
  click('Response');
  await screen.findByText(/Access denied/);
  expect(screen.queryByText('$.service_tier')).toBeNull();
  expect(screen.queryByText('should not be shown')).toBeNull();
  click('Refresh capture status');
  await screen.findByText(/Only the initiating page/);
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBeUndefined();
});

test('a 410 closes an expired record without revoking the session needed to stop capture', async () => {
  const server = mockServer();
  render(<RequestCapturePanel active />);
  await start(true);
  server.read.mockRejectedValueOnce({ status: 410 });
  click(/demo-model/);
  await screen.findByText('Record expired or removed.');
  await screen.findByRole('button', { name: 'Stop' });
  expect(server.paths().filter((url) => url.includes('/parts/'))).toHaveLength(0);
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBe(
    server.post.mock.calls[0][3]?.headers?.[ownerHeader]
  );
});

test('detects an instance change and never forwards the previous key again', async () => {
  const server = mockServer();
  render(<RequestCapturePanel active />);
  await start(true);
  server.current.instance_id = 'beta';
  click('Refresh capture status');
  await screen.findByText(/Instance or session changed/);
  expect(screen.queryByRole('button', { name: /demo-model/ })).toBeNull();
  click('Refresh capture status');
  await screen.findByText(/Only the initiating page/);
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBeUndefined();
});

test('backs off transient status and list failures, then reflects the server stop', async () => {
  const server = mockServer();
  render(<RequestCapturePanel active />);
  await start();
  vi.useFakeTimers();
  await act(async () => {
    click('Refresh capture status');
  });
  const before = server.get.mock.calls.length;
  server.read
    .mockRejectedValueOnce({ code: 'ECONNABORTED' })
    .mockRejectedValueOnce({ status: 429 })
    .mockResolvedValueOnce({ ...server.current })
    .mockRejectedValueOnce({ status: 503 });
  await advance(1000);
  expect(screen.getByRole('alert').textContent).toMatch(/Capture unavailable/);
  expect(button('Stop')).toBeTruthy();
  await advance(1999);
  expect(server.get).toHaveBeenCalledTimes(before + 1);
  await advance(1);
  expect(screen.getByRole('alert').textContent).toMatch(/Too many reads/);
  await advance(4000);
  expect(server.paths().slice(before)).toEqual([
    root + '/current',
    root + '/current',
    root + '/current',
    records,
  ]);
  server.current.session = { ...session, running: false };
  await advance(7999);
  expect(button('Stop')).toBeTruthy();
  await advance(1);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  expect(button(/demo-model/)).toBeTruthy();
  expect(server.post).toHaveBeenCalledTimes(1);
});

test('bounds backoff and cancels a scheduled retry when the panel is hidden', async () => {
  const server = mockServer();
  server.read.mockRejectedValue({ status: 504 });
  vi.useFakeTimers();
  const view = render(<RequestCapturePanel active />);
  await advance(59999);
  expect(server.get).toHaveBeenCalledTimes(5);
  await advance(1);
  expect(server.get).toHaveBeenCalledTimes(6);
  view.rerender(<RequestCapturePanel active={false} />);
  await advance(120000);
  expect(server.get).toHaveBeenCalledTimes(6);
});

test('checks stopped status less often and lists only changed versions, queries or refreshes', async () => {
  const server = mockServer();
  render(<RequestCapturePanel active />);
  await start();
  vi.useFakeTimers();
  const before = server.get.mock.calls.length;
  await act(async () => {
    click('Stop');
  });
  await advance(3100);
  expect(server.paths().slice(before)).toEqual([root + '/current', records]);
  await advance(16900);
  expect(server.paths().slice(before)).toEqual([
    root + '/current',
    records,
    root + '/current',
    root + '/current',
  ]);
  server.current.session = { ...session, running: false, version: 2 };
  server.results.version = 2;
  server.results.items = [];
  server.results.total = 0;
  await advance(10000);
  expect(screen.getByText('No matching records')).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByLabelText('Failed only'));
  });
  expect(server.get.mock.lastCall?.[2]?.params).toEqual({ limit: 50, offset: 0, failed: true });
  await act(async () => {
    click('Refresh capture status');
  });
  await advance(20000);
  expect(
    server
      .paths()
      .slice(before)
      .filter((url) => url === records)
  ).toHaveLength(4);
  server.current.session = null;
  await advance(10000);
  expect(screen.getByText('New in-memory capture')).toBeTruthy();
  const ended = server.get.mock.calls.length;
  await advance(30000);
  expect(server.get).toHaveBeenCalledTimes(ended);
});

test.each([
  [404, /does not support/],
  [405, /does not support/],
  [501, /does not support/],
  [401, /Access denied/],
  [403, /Access denied/],
  [409, /Instance or session changed/],
  [410, /Record expired or removed/],
] as const)(
  'stops polling unsupported, forbidden or invalidated sessions (%s)',
  async (status, message) => {
    const server = mockServer();
    server.read.mockRejectedValue({ status });
    vi.useFakeTimers();
    await act(async () => {
      render(<RequestCapturePanel active />);
    });
    expect(screen.getByText(message)).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(server.get).toHaveBeenCalledTimes(1);
    expect(server.post).not.toHaveBeenCalled();
  }
);

function CaptureTabs() {
  const [params, navigate] = useSearchParams();
  return (
    <>
      <button onClick={() => navigate({ tab: 'files', request_id: 'file-id' })}>Files tab</button>
      <button onClick={() => navigate({ tab: 'capture' })}>Capture tab</button>
      <button onClick={() => navigate({ tab: 'capture', model: 'new-model' })}>New link</button>
      <RequestCapturePanel active={params.get('tab') === 'capture'} />
    </>
  );
}

test('retains the original scope and draft when tab navigation removes the deep link', async () => {
  const server = mockServer();
  render(
    <MemoryRouter
      initialEntries={['/logs?tab=capture&model=seed&auth_index=channel&request_id=old-id']}
    >
      <CaptureTabs />
    </MemoryRouter>
  );
  await screen.findByDisplayValue('seed');
  click('Files tab');
  click('Capture tab');
  await screen.findByRole('button', { name: 'Credential' });
  expect(button('Credential').textContent).toContain('channel');
  expect(screen.getByDisplayValue('seed')).toBeTruthy();
  edit('Client model', 'edited');
  edit('Request path', '/v1/responses');
  click('Files tab');
  expect(screen.queryByDisplayValue('edited')).toBeNull();
  click('Capture tab');
  await screen.findByDisplayValue('edited');
  expect(button('Credential').textContent).toContain('channel');
  expect(screen.getByDisplayValue('/v1/responses')).toBeTruthy();
  expect(screen.getByText(/old-id/)).toBeTruthy();
  await start();
  expect(server.post.mock.calls[0][2]).toMatchObject({
    filters: { client_models: ['edited'], credential_refs: ['channel'], paths: ['/v1/responses'] },
  });
  click('Stop and clear');
  click('Permanently delete');
  await screen.findByDisplayValue('seed');
  expect(screen.queryByDisplayValue('edited')).toBeNull();
  click('New link');
  await screen.findByDisplayValue('new-model');
  expect(screen.getByLabelText('Credential').textContent).toBe('All');
  expect(screen.queryByText(/old-id/)).toBeNull();
  edit('Client model', 'other-draft');
  click('Files tab');
  act(() => useAuthStore.setState({ apiBase: 'http://other.invalid' }));
  click('Capture tab');
  await screen.findByText('New in-memory capture');
  expect((screen.getByLabelText('Client model') as HTMLInputElement).value).toBe('');
});

test('keeps an unsubmitted draft across tab changes without restoring the historical ID on a new session', async () => {
  const server = mockServer();
  const panel = (active: boolean) => (
    <MemoryRouter initialEntries={['/logs?tab=capture&request_id=old-id&model=seed']}>
      <RequestCapturePanel active={active} />
    </MemoryRouter>
  );
  const view = render(panel(true));
  await screen.findByText('New in-memory capture');
  edit('Client model', 'edited');
  view.rerender(panel(false));
  view.rerender(panel(true));
  await screen.findByText('New in-memory capture');
  expect((screen.getByLabelText('Client model') as HTMLInputElement).value).toBe('edited');
  await start();
  view.rerender(panel(false));
  view.rerender(panel(true));
  await screen.findByRole('button', { name: /demo-model/ });
  expect(server.get.mock.lastCall?.[2]?.params).toEqual({ limit: 50, offset: 0 });
  expect((screen.getByLabelText('Full request ID') as HTMLInputElement).value).toBe('');
});

test('filters by exact ID and failure, pages summaries and never reopens a displaced selection', async () => {
  const server = mockServer();
  server.results.total = 90;
  render(<RequestCapturePanel active />);
  await start(true);
  click('Next page');
  await screen.findByRole('button', { name: /demo-model/ });
  expect(server.get.mock.lastCall?.[2]?.params).toEqual({ limit: 50, offset: 50 });
  fireEvent.click(screen.getByLabelText('Failed only'));
  await screen.findByRole('button', { name: /demo-model/ });
  expect(server.get.mock.lastCall?.[2]?.params).toEqual({ limit: 50, offset: 0, failed: true });
  edit('Full request ID', 'sk-placeholder');
  expect((button('Find') as HTMLButtonElement).disabled).toBe(true);
  edit('Full request ID', 'abc-123');
  click('Find');
  await screen.findByRole('button', { name: /demo-model/ });
  expect(server.get.mock.lastCall?.[2]?.params).toEqual({
    limit: 50,
    offset: 0,
    failed: true,
    request_id: 'abc-123',
  });
  click(/demo-model/);
  await screen.findByText('$.service_tier');
  server.results.items = [];
  server.results.total = 0;
  click('Refresh capture status');
  await screen.findByText(/Request left this page/);
  expect(screen.queryByText('$.service_tier')).toBeNull();
  server.results.items = [row];
  click('Refresh capture status');
  await screen.findByRole('button', { name: /demo-model/ });
  expect(server.paths().filter((path) => path === detail)).toHaveLength(1);
});

test('preserves the selection when a shrinking page count moves the record back', async () => {
  const server = mockServer({ ...session, mode: 'continuous' });
  server.results.total = 51;
  const read = server.read.getMockImplementation()!;
  server.read.mockImplementation(async (url, offset) => {
    if (url === records && offset && server.results.total <= offset)
      return { ...server.results, items: [] };
    return read(url, offset);
  });
  await openCaptureAt('2026-02-01T00:00:00Z');
  await act(async () => click('Next page'));
  expect(screen.queryByText('$.service_tier')).toBeNull();
  await act(async () => click(/demo-model/));
  const pending = pendingExport(server);
  server.results.total = 50;
  server.results.version++;
  await advance(1000);
  expect(server.get.mock.lastCall?.[2]?.params?.offset).toBe(0);
  expect(screen.getByText('$.service_tier')).toBeTruthy();
  expect(pending.signal?.aborted).toBe(false);
  await act(async () => fireEvent.click(screen.getByLabelText('Failed only')));
  expect(pending.signal?.aborted).toBe(true);
});

test('keeps an off-page export until an ID check confirms eviction', async () => {
  const server = mockServer({ ...session, mode: 'continuous' });
  const saved = vi.spyOn(download, 'downloadBlob').mockImplementation(() => {});
  await openCaptureAt('2026-02-01T00:00:00Z');
  const pending = pendingExport(server);
  const reads = (path: string) => server.paths().filter((url) => url === path).length;
  const key = server.post.mock.calls[0][3]?.headers?.[ownerHeader];
  server.results.items = Array.from({ length: 50 }, (_, i) => ({
    ...row,
    id: 'new-' + i,
    model: 'new-model',
  }));
  server.results.total = 51;
  server.results.version++;
  await advance(1000);
  expect(reads(detail)).toBe(2);
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBe(key);
  expect(screen.getByText('$.service_tier')).toBeTruthy();
  expect(pending.signal?.aborted).toBe(false);
  await advance(2000);
  expect(reads(detail)).toBe(2);
  expect(reads(detail + '/parts/client')).toBe(1);
  const read = server.read.getMockImplementation()!;
  server.read.mockImplementation(async (url, offset) => {
    if (url === detail) throw { status: 410 };
    return read(url, offset);
  });
  server.results.version++;
  await advance(1000);
  expect(reads(detail)).toBe(3);
  expect(pending.signal?.aborted).toBe(true);
  expect(screen.queryByText('$.service_tier')).toBeNull();
  expect(button('Stop')).toBeTruthy();
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBe(key);
  await pending.complete();
  expect(saved).not.toHaveBeenCalled();
});

test('retries a temporary off-page failure and drops the key on a forbidden ID check', async () => {
  const server = mockServer({ ...session, mode: 'continuous' });
  await openCaptureAt('2026-02-01T00:00:00Z');
  const pending = pendingExport(server);
  server.results.items = [{ ...row, id: 'new' }];
  server.results.total = 51;
  const read = server.read.getMockImplementation()!;
  let status = 503;
  server.read.mockImplementation(async (url, offset) => {
    if (url === detail) throw { status };
    return read(url, offset);
  });
  await advance(1000);
  expect(screen.getByText('$.service_tier')).toBeTruthy();
  expect(pending.signal?.aborted).toBe(false);
  status = 403;
  await advance(1000);
  expect(pending.signal?.aborted).toBe(true);
  expect(screen.queryByText('$.service_tier')).toBeNull();
  await act(async () => click('Refresh capture status'));
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBeUndefined();
});

test('lets a slow ID check finish across updates and cancels it on a deliberate switch', async () => {
  const server = mockServer({ ...session, mode: 'continuous' });
  await openCaptureAt('2026-02-01T00:00:00Z');
  const pending = pendingExport(server);
  const other = { ...row, id: 'record2', request_id: 'def-456', model: 'different-model' };
  server.results.items = [other];
  server.results.total = 51;
  const read = server.read.getMockImplementation()!;
  const checks: ((data: Directory) => void)[] = [];
  server.read.mockImplementation(async (url, offset) => {
    if (url === detail) return new Promise<Directory>((resolve) => checks.push(resolve));
    if (url === records + '/record2') return { record: other, parts: [] };
    return read(url, offset);
  });
  await advance(1000);
  const check = server.get.mock.lastCall?.[2]?.signal;
  server.results.version++;
  await advance(1000);
  expect(check?.aborted).toBe(false);
  expect(checks).toHaveLength(1);
  await act(async () => checks[0](directory()));
  await advance(1000);
  expect(checks).toHaveLength(2);
  const next = server.get.mock.lastCall?.[2]?.signal;
  expect(pending.signal?.aborted).toBe(false);
  await act(async () => click(/different-model/));
  expect(next?.aborted).toBe(true);
  expect(pending.signal?.aborted).toBe(true);
  await act(async () => checks[1](directory()));
  expect(screen.getByText('def-456', { selector: 'code' })).toBeTruthy();
  expect(screen.queryByText('$.service_tier')).toBeNull();
});

test('expires a completed record offline while preserving its running session', async () => {
  const server = mockServer({ ...session, mode: 'continuous', retention_seconds: 3 });
  await openCaptureAt('2026-02-01T00:00:00Z');
  const pending = pendingExport(server);
  server.read.mockRejectedValue({ status: 503 });
  await advance(3122);
  expect(pending.signal?.aborted).toBe(false);
  await advance(1);
  expect(screen.queryByText('$.service_tier')).toBeNull();
  expect(pending.signal?.aborted).toBe(true);
  expect(button('Stop')).toBeTruthy();
});

test('keeps only the viewing capability when returning from usage in the same tab', async () => {
  const server = mockServer();
  const initial = render(<RequestCapturePanel active />);
  await start(true);
  const key = server.post.mock.calls[0][3]?.headers?.[ownerHeader];
  expect(key).toHaveLength(64);
  initial.unmount();
  const second = render(<RequestCapturePanel active />);
  await screen.findByRole('button', { name: /demo-model/ });
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBe(key);
  expect(server.post).toHaveBeenCalledTimes(1);
  second.unmount();
  act(() =>
    useAuthStore.setState((state) => ({ connectionGeneration: state.connectionGeneration + 1 }))
  );
  render(<RequestCapturePanel active />);
  await screen.findByText(/Only the initiating page/);
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBeUndefined();
});

test('logout and a new login generation drop access even at the same origin', async () => {
  const server = mockServer();
  render(<RequestCapturePanel active />);
  await start(true);
  click(/demo-model/);
  await screen.findByText('$.service_tier');
  act(() => useAuthStore.setState({ isAuthenticated: false }));
  expect(screen.queryByText('$.service_tier')).toBeNull();
  act(() =>
    useAuthStore.setState((state) => ({
      isAuthenticated: true,
      connectionGeneration: state.connectionGeneration + 1,
    }))
  );
  await screen.findByText(/Only the initiating page/);
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBeUndefined();
  expect(server.paths().filter((path) => path === records)).toHaveLength(1);
});

test('a policy change revokes read access, while HTTP 200 with failed stream state stays visible as a failure', async () => {
  const server = mockServer();
  server.results.items = [{ ...row, state: 'failed', error: 'terminal failure' }];
  render(<RequestCapturePanel active />);
  await start(true);
  expect(screen.getByText('200 Failed')).toBeTruthy();
  click(/demo-model/);
  await screen.findByText('$.service_tier');
  server.current.allowed = false;
  click('Refresh capture status');
  await screen.findByText('Capture is disabled on this server.');
  expect(screen.queryByText('$.service_tier')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  server.current.allowed = true;
  click('Refresh capture status');
  await screen.findByText(/Only the initiating page/);
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBeUndefined();
});

const preview = {
  snapshot: 'fixture',
  priorities: [],
  as_of: '2026-01-01T00:00:00Z',
  providers: [],
  first_priority: null,
  total: 0,
  candidates: 0,
  available: 0,
  models: ['directory-model'],
  keys: [
    { id: keyId, name: 'Client A' },
    { id: 'b'.repeat(32), name: 'Client B' },
    { id: 'c'.repeat(32), name: 'Client B' },
    { id: 'd'.repeat(32) },
    { id: 'not-a-public-id', name: 'Ignored' },
  ],
};

const openFilters = () =>
  fireEvent.click(screen.getByText('Upstream model, credential, API key and path'));

test('loads public key names and models on demand without listing credentials or keys', async () => {
  const server = mockServer();
  const unpaged = vi.spyOn(authFilesApi, 'list');
  const paged = vi.spyOn(authFilesApi, 'listPaged');
  render(<RequestCapturePanel active />);
  await screen.findByText('New in-memory capture');
  openFilters();
  expect(server.post).not.toHaveBeenCalled();
  server.post.mockResolvedValueOnce(preview);
  click('Load models and API key names');
  const input = screen.getByLabelText('Client model') as HTMLInputElement;
  await waitFor(() =>
    expect(Array.from(input.list?.options ?? [], (option) => option.value)).toContain(
      'directory-model'
    )
  );
  fireEvent.focus(screen.getByLabelText('API key'));
  expect(button('Client A')).toBeTruthy();
  expect(button('…dddddd')).toBeTruthy();
  expect(screen.queryByText(/Ignored/)).toBeNull();
  expect(document.body.textContent).not.toContain(keyId);
  expect(server.post).toHaveBeenCalledTimes(1);
  expect(server.post.mock.calls[0][0]).toBe(server.get.mock.calls[0][0]);
  expect(server.post.mock.calls[0][1]).toBe('/routing/diagnostics');
  expect(server.post.mock.calls[0][3]?.headers?.[ownerHeader]).toBeUndefined();
  expect(unpaged).not.toHaveBeenCalled();
  expect(paged).not.toHaveBeenCalled();
  expect(server.paths()).toEqual([root + '/current']);
});

test('disambiguates same-name selections from different pages without extra fetches', async () => {
  const server = mockServer();
  const first = 'a'.repeat(16);
  const second = 'b'.repeat(16);
  const account = { name: 'Studio', provider: 'codex', priority: 1 };
  server.credentials[first] = account;
  for (let i = 1; i < 20; i++)
    server.credentials['user-' + i] = { ...account, name: 'Account ' + i };
  server.credentials[second] = account;
  render(<RequestCapturePanel active />);
  await screen.findByText('New in-memory capture');
  openFilters();
  click('Credential');
  const picker = within(await screen.findByRole('dialog'));
  fireEvent.click(await picker.findByRole('button', { name: /Studio/, pressed: false }));
  fireEvent.click(picker.getByRole('button', { name: i18n.t('pagination.next') }));
  fireEvent.click(await picker.findByRole('button', { name: /Studio · …bbbbbb/, pressed: false }));
  expect(picker.getByRole('button', { name: 'Studio · …aaaaaa' })).toBeTruthy();
  expect(picker.getByRole('button', { name: 'Studio · …bbbbbb' })).toBeTruthy();
  expect(server.lookup).toHaveBeenCalledTimes(2);
  fireEvent.click(picker.getByRole('button', { name: 'Confirm' }));
  await waitFor(() => expect(button('Credential').title).toBe([first, second].join(', ')));
  expect(server.lookup.mock.calls[2][2]).toEqual({ indexes: [first, second] });
});

test('keeps duplicate labels distinct, reviews the full selection and submits only exact IDs', async () => {
  const server = mockServer();
  const first = 'a'.repeat(16);
  const second = 'b'.repeat(16);
  server.credentials[first] = { name: 'Team', provider: 'codex', priority: 1 };
  server.credentials[second] = { name: 'Team', provider: 'codex', priority: 1 };
  server.post.mockResolvedValueOnce(preview);
  render(<RequestCapturePanel active />);
  await screen.findByText('New in-memory capture');
  openFilters();
  expect(server.lookup).not.toHaveBeenCalled();
  click('Credential');
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(await dialog.findByRole('button', { name: /Team · …aaaaaa/, pressed: false }));
  fireEvent.click(dialog.getByRole('button', { name: /Team · …bbbbbb/, pressed: false }));
  expect(server.lookup.mock.calls.map((call) => call[2])).toEqual([
    { page: 1, page_size: 20, search: '' },
  ]);
  fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }));
  await waitFor(() => expect(button('Credential').textContent).toContain('Team · …bbbbbb'));
  expect(server.lookup.mock.calls.map((call) => call[2])).toEqual([
    { page: 1, page_size: 20, search: '' },
    { indexes: [first, second] },
  ]);
  const input = screen.getByLabelText('API key');
  fireEvent.focus(input);
  await screen.findByRole('button', { name: 'Client A' });
  edit('API key', 'client b');
  expect(screen.queryByRole('button', { name: 'Client A' })).toBeNull();
  expect((button(/Capture next/) as HTMLButtonElement).disabled).toBe(true);
  click('Client B · …bbbbbb');
  edit('API key', 'cccccc');
  click('Client B · …cccccc');
  click('Remove Client B · …bbbbbb');
  edit('API key', 'Client A');
  click('Client A');
  click('Compare requests');
  click(/Capture next/);
  expect(button(/Confirm capture/)).toBeTruthy();
  const scope = () => screen.getByText('Current filters').parentElement?.textContent;
  await waitFor(() => expect(scope()).toContain('Credential Team · …aaaaaa, Team · …bbbbbb'));
  expect(scope()).toContain('API key Client B · …cccccc, Client A');
  expect(scope()).not.toContain('…abcdef');
  expect(scope()).not.toContain(first);
  expect(scope()).not.toContain(keyId);
  click('Remove Client B · …cccccc');
  expect(screen.queryByRole('button', { name: /Confirm capture/ })).toBeNull();
  edit('API key', 'd'.repeat(32));
  click(/Capture next/);
  click(/Confirm capture/);
  await screen.findByRole('button', { name: /demo-model/ });
  expect(server.post.mock.calls[1][2]).toMatchObject({
    filters: { credential_refs: [first, second], key_refs: [keyId, 'd'.repeat(32)] },
  });
  click('Scope and limits');
  expect(scope()).toContain('API key Client A, …dddddd');
  await waitFor(() => expect(scope()).toContain('Credential Team · …aaaaaa, Team · …bbbbbb'));
  click(/demo-model/);
  await screen.findByText('API key filter Client A, …dddddd');
  expect(server.post.mock.calls.map((call) => call[1])).toEqual(['/routing/diagnostics', root]);
  expect(server.paths()).not.toContain('/api-keys');
});

test('keeps cross-page choices during search and discards unconfirmed edits', async () => {
  const server = mockServer();
  const first = '1111111111111111';
  const last = '2222222222222222';
  const common = { provider: 'codex', priority: 1 };
  server.credentials[first] = { ...common, name: '', file: 'first.json' };
  for (let i = 0; i < 19; i++) {
    server.credentials['fixture-' + i] = { ...common, name: 'Account ' + i };
  }
  server.credentials[last] = { ...common, name: 'Remote team', email: 'remote@example.test' };
  render(<RequestCapturePanel active />);
  await screen.findByText('New in-memory capture');
  openFilters();
  click('Credential');
  const picker = within(await screen.findByRole('dialog'));
  fireEvent.click(await picker.findByRole('button', { name: /first\.json/, pressed: false }));
  fireEvent.click(picker.getByRole('button', { name: i18n.t('pagination.next') }));
  fireEvent.click(await picker.findByRole('button', { name: /Remote team/, pressed: false }));
  fireEvent.change(picker.getByRole('searchbox'), { target: { value: 'remote@example.test' } });
  await picker.findByRole('button', { name: /Remote team/, pressed: true });
  expect(server.lookup.mock.calls.map((call) => call[2])).toEqual([
    { page: 1, page_size: 20, search: '' },
    { page: 2, page_size: 20, search: '' },
    { page: 1, page_size: 20, search: 'remote@example.test' },
  ]);
  fireEvent.click(picker.getByRole('button', { name: 'Confirm' }));
  await waitFor(() => expect(button('Credential').textContent).toContain('first.json'));
  expect(button('Credential').textContent).toContain('Remote team');
  click('Credential');
  const reopened = within(await screen.findByRole('dialog'));
  fireEvent.click(await reopened.findByRole('button', { name: /first\.json/, pressed: true }));
  fireEvent.click(reopened.getByRole('button', { name: 'Cancel' }));
  await start();
  expect(server.post.mock.calls[0][2]).toMatchObject({
    filters: { credential_refs: [first, last] },
  });
  expect(server.paths()).not.toContain('/auth-files');
  for (const [connection, , , config] of server.lookup.mock.calls) {
    expect(connection).toEqual(server.get.mock.calls[0][0]);
    expect(config?.headers?.[ownerHeader]).toBeUndefined();
  }
});

test('keeps a deep-linked credential when an older server cannot resolve names', async () => {
  const server = mockServer();
  const index = '1234567890abcdef';
  server.lookup.mockRejectedValue({ status: 404 });
  render(
    <MemoryRouter initialEntries={['/logs?tab=capture&auth_index=' + index]}>
      <RequestCapturePanel active />
    </MemoryRouter>
  );
  await screen.findByRole('button', { name: 'Credential' });
  expect(button('Credential').textContent).toContain('…abcdef');
  click('Compare requests');
  click(/Capture next/);
  expect(screen.getByText('Current filters').parentElement?.textContent).toContain(
    'Credential …abcdef'
  );
  expect(document.body.textContent).not.toContain(index);
  click(/Confirm capture/);
  await screen.findByRole('button', { name: /demo-model/ });
  expect(server.post.mock.calls[0][2]).toMatchObject({ filters: { credential_refs: [index] } });
  expect(server.paths()).not.toContain('/auth-files');
});

test('accepts public ID lists when the preview fails and rejects a mixed paste', async () => {
  const server = mockServer();
  server.post.mockRejectedValueOnce(new Error('offline'));
  render(<RequestCapturePanel active />);
  await screen.findByText('New in-memory capture');
  openFilters();
  click('Load models and API key names');
  await screen.findByText(/Choices unavailable/);
  edit('API key', keyId + ', sk-placeholder');
  expect((button(/Capture next/) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  edit('API key', [keyId, 'd'.repeat(32), keyId].join(', '));
  expect(button('Remove …abcdef')).toBeTruthy();
  expect(document.body.textContent).not.toContain(keyId);
  await start();
  expect(server.post.mock.calls[1][2]).toMatchObject({
    filters: { key_refs: [keyId, 'd'.repeat(32)] },
  });
});

test('ignores stale routing choices and keeps the exact key when names and tails match', async () => {
  const server = mockServer();
  let finish!: (value: typeof preview) => void;
  server.post.mockImplementationOnce(
    () =>
      new Promise<typeof preview>((resolve) => {
        finish = resolve;
      })
  );
  const view = render(<RequestCapturePanel active />);
  await screen.findByText('New in-memory capture');
  openFilters();
  fireEvent.focus(screen.getByLabelText('API key'));
  const signal = server.post.mock.calls[0][3]?.signal;
  view.rerender(<RequestCapturePanel active={false} />);
  expect(signal?.aborted).toBe(true);
  view.rerender(<RequestCapturePanel active />);
  await screen.findByText('New in-memory capture');
  openFilters();
  const other = 'ffff' + keyId.slice(4);
  server.post.mockResolvedValueOnce({
    ...preview,
    keys: [
      { id: keyId, name: 'Shared' },
      { id: other, name: 'Shared' },
    ],
  });
  fireEvent.focus(screen.getByLabelText('API key'));
  await screen.findByRole('button', { name: 'Shared · ffff…abcdef' });
  await act(async () => finish(preview));
  expect(screen.queryByRole('button', { name: 'Client A' })).toBeNull();
  expect(button('Shared · 1234…abcdef')).toBeTruthy();
  click('Shared · ffff…abcdef');
  await start();
  expect(server.post.mock.calls[2][2]).toMatchObject({ filters: { key_refs: [other] } });
});

test('reloads only public names on opening a restored session with a key filter', async () => {
  const server = mockServer();
  const view = render(<RequestCapturePanel active />);
  await screen.findByText('New in-memory capture');
  openFilters();
  edit('API key', keyId);
  await start();
  view.unmount();
  render(<RequestCapturePanel active />);
  await screen.findByRole('button', { name: /demo-model/ });
  expect(server.post).toHaveBeenCalledTimes(1);
  server.post.mockResolvedValueOnce(preview);
  click(/demo-model/);
  await screen.findByText('API key filter Client A');
  click('Scope and limits');
  expect(screen.getByText('Current filters').parentElement?.textContent).toContain(
    'API key Client A'
  );
  expect(server.post.mock.calls.map((call) => call[1])).toEqual([root, '/routing/diagnostics']);
  expect(server.post.mock.calls[1][3]?.headers?.[ownerHeader]).toBeUndefined();
  expect(JSON.stringify(server.post.mock.calls[1][2])).not.toContain(keyId);
});

test('resolves summary and retry credentials together and shortens missing names', async () => {
  const server = mockServer();
  const missing = '0123456789abcde0';
  const known = 'abcdef0123456789';
  server.data.attempts[0].auth_index = missing;
  server.data.attempts[1].auth_index = known;
  server.credentials['credential-two'] = { name: 'Second channel', provider: 'codex', priority: 1 };
  server.credentials[known] = {
    name: '',
    email: 'user@example.test',
    provider: 'codex',
    priority: 1,
  };
  render(<RequestCapturePanel active />);
  await start();
  click(/demo-model/);
  await screen.findByText('Credential Second channel');
  expect(button(/Attempt 1 · Not sent/).textContent).toContain('…abcde0');
  expect(button(/Attempt 2 · Send 1/).textContent).toContain('user@example.test');
  expect(button(/Attempt 2 · Send 2/).textContent).toContain('Second channel');
  expect(document.body.textContent).not.toContain(missing);
  expect(document.body.textContent).not.toContain(known);
  expect(server.lookup).toHaveBeenCalledTimes(1);
  const [connection, , body, config] = server.lookup.mock.calls[0];
  expect(body).toEqual({ indexes: [missing, known, 'credential-two'] });
  expect(connection).toEqual(server.get.mock.calls[0][0]);
  expect(config?.headers?.[ownerHeader]).toBeUndefined();
});

test('updates the record limit when the requested budget changes and enforces concurrency', async () => {
  const server = mockServer();
  render(<RequestCapturePanel active />);
  await screen.findByText('New in-memory capture');
  const record = screen.getByLabelText('Per record (KiB)') as HTMLInputElement;
  const flight = screen.getByLabelText('Max in flight') as HTMLInputElement;
  expect(record.max).toBe('1048576');
  expect(flight.max).toBe('100000');
  edit('Per record (KiB)', '2048');
  edit('Memory (MiB)', '1');
  expect(record.max).toBe('1024');
  expect((button(/Capture next/) as HTMLButtonElement).disabled).toBe(true);
  edit('Memory (MiB)', '2');
  expect(record.max).toBe('2048');
  edit('Max in flight', '100001');
  expect((button(/Capture next/) as HTMLButtonElement).disabled).toBe(true);
  edit('Max in flight', '100000');
  await start();
  expect(server.post.mock.calls[0][2]).toMatchObject({
    limits: { memory_mib: 2, record_kib: 2048, in_flight: 100000 },
  });
});

test('applies a lower server record cap to the field and keeps zero as the default', async () => {
  const server = mockServer();
  server.current.limits.max_record_kib = 32;
  render(<RequestCapturePanel active />);
  await screen.findByText('New in-memory capture');
  const record = screen.getByLabelText('Per record (KiB)') as HTMLInputElement;
  expect(record.max).toBe('32');
  expect(record.value).toBe('0');
  edit('Per record (KiB)', '33');
  expect((button(/Capture next/) as HTMLButtonElement).disabled).toBe(true);
  edit('Per record (KiB)', '32');
  await start();
  expect(server.post.mock.calls[0][2]).toMatchObject({ limits: { record_kib: 32 } });
});

test('distinguishes start and expiry across local calendar days and exposes full timestamps', async () => {
  const server = mockServer();
  const started = new Date(2026, 5, 12, 12).toISOString();
  const expires = new Date(2026, 5, 13, 12).toISOString();
  server.current.session = { ...session, started_at: started, expires_at: expires, owned: false };
  render(<RequestCapturePanel active />);
  await screen.findByText('Capturing');
  click('Scope and limits');
  const start = screen.getByTitle(started);
  const end = screen.getByTitle(expires);
  expect(start.textContent).toContain('2026');
  expect(end.textContent).toContain('2026');
  expect(start.textContent).not.toBe(end.textContent);
  expect(start.getAttribute('datetime')).toBe(started);
  expect(end.getAttribute('datetime')).toBe(expires);
});

test('preserves draft content across all four translations without restarting a session', async () => {
  const server = mockServer();
  render(<RequestCapturePanel active />);
  await screen.findByText('New in-memory capture');
  edit('Client model', 'kept-model');
  for (const [locale, name] of [
    ['zh-CN', '仅元数据'],
    ['zh-TW', '僅中繼資料'],
    ['ru', 'Только метаданные'],
    ['en', 'Metadata only'],
  ]) {
    await act(async () => {
      await i18n.changeLanguage(locale);
    });
    expect(button(name).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByDisplayValue('kept-model')).toBeTruthy();
  }
  expect(server.post).not.toHaveBeenCalled();
  expect(server.get).toHaveBeenCalledTimes(1);
});

test('retiring the transport aborts pending reads before the store switches connections', async () => {
  const server = mockServer();
  render(<RequestCapturePanel active />);
  await start(true);
  server.read.mockImplementationOnce(() => new Promise(() => {}));
  click(/demo-model/);
  const signal = server.get.mock.lastCall?.[2]?.signal;
  act(() => apiClient.setConfig({ apiBase: 'http://fixture.invalid', managementKey: '' }, {}));
  expect(signal?.aborted).toBe(true);
  expect(screen.getByText(/Instance or session changed/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
});

test('reconciles a lost creation response without resubmitting the POST', async () => {
  const server = mockServer();
  server.post.mockImplementationOnce(async () => {
    server.current.session = { ...session };
    throw new Error('response lost');
  });
  render(
    <MemoryRouter initialEntries={['/logs?tab=capture&request_id=old-id&model=seed']}>
      <RequestCapturePanel active />
    </MemoryRouter>
  );
  await screen.findByDisplayValue('seed');
  edit('Client model', 'edited');
  await start();
  expect(server.post).toHaveBeenCalledTimes(1);
  expect(server.get.mock.lastCall?.[2]?.headers?.[ownerHeader]).toBe(
    server.post.mock.calls[0][3]?.headers?.[ownerHeader]
  );
  expect(button('Stop')).toBeTruthy();
  expect(screen.queryByText(/Capture unavailable/)).toBeNull();
  expect((screen.getByLabelText('Full request ID') as HTMLInputElement).value).toBe('');
  const listings = server.get.mock.calls.filter(([, url]) => url === records);
  expect(listings.map(([, , config]) => config?.params)).toEqual([{ limit: 50, offset: 0 }]);
  click('Stop and clear');
  click('Permanently delete');
  await screen.findByDisplayValue('seed');
  expect(screen.queryByDisplayValue('edited')).toBeNull();
  expect(screen.queryByText(/old-id/)).toBeNull();
});
