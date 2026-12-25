import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmationModal } from '@/components/common/ConfirmationModal';
import { MainLayout } from '@/components/layout/MainLayout';
import { RoutingPage } from '@/features/routing/RoutingPage';
import type { Credential, CredentialPage, Preview, RoutingLayer } from '@/domain/routing/types';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { hasPendingEdits } from '@/hooks/useUnsavedChangesGuard';
import i18n from '@/i18n';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';

// Keep the routing and config-field clients, router blockers, dialogs and stores real.
const transport = vi.hoisted(() => ({
  captureConnection: vi.fn(),
  postAtConnection: vi.fn(),
  patchAtConnection: vi.fn(),
  getAtConnection: vi.fn(),
  streamSignal: vi.fn(),
  requestRawAtConnection: vi.fn(),
}));
vi.mock('@/router/MainRoutes', () => ({ MainRoutes: () => <RoutingPage /> }));
vi.mock('@/services/api/client', () => ({ apiClient: transport }));
const {
  postAtConnection: post,
  patchAtConnection: patch,
  requestRawAtConnection: field,
} = transport;
const capabilities = { 'routing-board-supported': true, 'config-fields-supported': true };
const connection = { generation: 7, apiBase: 'https://board.invalid' };
const client = { id: '21ae43b407abf173cffe9245fefef968', name: 'Studio' };
const query = { model: '', provider: '', key_id: '', binding: '', websocket: false };
const first = { priority: 10, page: 1, page_size: 25, state: '', search: '' };
const t = (key: string, args?: Record<string, string | number>) =>
  i18n.t('route_board.' + key, args);
const button = (name: string | RegExp, root: HTMLElement = document.body) =>
  within(root).getByRole<HTMLButtonElement>('button', { name });
const click = (name: string | RegExp, root?: HTMLElement) => fireEvent.click(button(name, root));
const apiName = (row: Credential) => row.name + ' · ' + row.auth_index.slice(-8);
const select = (row: Credential) =>
  screen.getByRole<HTMLInputElement>('checkbox', {
    name: t('select', { name: row.kind === 'api' ? apiName(row) : row.name }),
  });
const review = (count = 1) => t('review', { count });
const commit = (count = 1) => t('commit', { count });
const change = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });
const dialog = () => screen.getByRole('dialog');
const level = (priority: number) =>
  screen.getByRole('button', {
    name: (_, el) =>
      el instanceof HTMLElement &&
      el.hasAttribute('aria-expanded') &&
      within(el).queryAllByText(String(priority)).length > 0,
  });
const ready = async (count = 1) => {
  await waitFor(() => expect(button(review(count)).disabled).toBe(false));
};
// A failed edit starts a readback. The alert may already be visible while
// the refresh action is intentionally unavailable.
async function retryFailedReview() {
  const retry = await waitFor(() => button(t('retry'), screen.getByRole('alert')));
  fireEvent.click(retry);
}
const guardActive = () => {
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(hasPendingEdits());
  return unload.defaultPrevented;
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function credential(id: number, name: string, overrides: Partial<Credential> = {}): Credential {
  return {
    auth_index: id.toString(16).padStart(16, '0'),
    revision: id.toString(16).padStart(32, 'a'),
    name,
    provider: 'codex',
    kind: 'file',
    priority: 10,
    weight: 2,
    websocket: false,
    candidate: true,
    active: 0,
    concurrency_limit: 4,
    window_used: 0,
    request_limit: 60,
    window_minutes: 1,
    sessions: 0,
    rpm_60s: 0,
    request_source: 'global',
    concurrency_source: 'global',
    ...overrides,
  };
}
const atlas = credential(1, 'atlas.json', { websocket: true, sessions: 1 });
const ocean = credential(2, 'Ocean API', { kind: 'api' });
const quota = credential(3, 'quota.json', {
  reason: 'quota',
  candidate: false,
  revision: undefined,
});
const delta = credential(4, 'delta.json');
const backup = credential(5, 'backup.json', { priority: -1, candidate: false });
const rows = [atlas, ocean, quota];
const revision = ({ auth_index, revision }: Credential) => ({ auth_index, revision });

function layer(priority: number, overrides: Partial<RoutingLayer> = {}): RoutingLayer {
  return {
    priority,
    strategy: 'round-robin',
    strategy_source: 'global',
    service_tier: '',
    tier_source: 'payload',
    override: false,
    max_retry_credentials: 0,
    request_limit: 60,
    window_minutes: 1,
    concurrency_limit: 4,
    spillover: false,
    queue: { enabled: false, 'wait-timeout-seconds': 0, 'max-waiting': 0 },
    queued: 0,
    active: 0,
    total: 1,
    available: 1,
    candidates: 0,
    sessions: 0,
    concurrency_slots: 4,
    unlimited_concurrency: 0,
    requests_remaining: 60,
    unlimited_requests: 0,
    rpm_60s: 0,
    reasons: {},
    ...overrides,
  };
}
const main = layer(10, {
  strategy: 'weighted-round-robin',
  strategy_source: 'priority',
  override: true,
  total: 3,
  available: 2,
  candidates: 2,
  sessions: 1,
  reasons: { quota: 1 },
});
const fallback = layer(-1);
function page(items: Credential[], overrides: Partial<CredentialPage> = {}): CredentialPage {
  return { priority: 10, page: 1, page_size: 25, total: items.length, items, ...overrides };
}
function overview(overrides: Partial<Preview> = {}): Preview {
  return {
    snapshot: 'overview-1',
    as_of: '2026-12-01T12:00:00Z',
    providers: ['codex', 'gemini'],
    models: ['demo-alpha', 'demo-beta'],
    model: '',
    client_tier: false,
    keys: [client],
    strategy: 'round-robin',
    affinity: true,
    strict: false,
    across_priorities: false,
    websocket_preferred: false,
    first_priority: 10,
    candidates: 2,
    total: 4,
    available: 3,
    priorities: [main, fallback],
    ...overrides,
  };
}
const comparisonTag = '"routing-compare"';
function comparison(before: Partial<Preview> = {}, after: Partial<Preview> = {}) {
  const snapshot = { snapshot: '', config_etag: comparisonTag };
  return {
    ...overview({ ...snapshot, ...after }),
    before: overview({ ...snapshot, models: [], providers: [], keys: [], ...before }),
  };
}
const expectDiagnostic = (expected: object) =>
  expect(post).toHaveBeenLastCalledWith(connection, '/routing/diagnostics', expected, {
    signal: expect.any(AbortSignal),
  });

let router: ReturnType<typeof createMemoryRouter>;
function mount(search = '') {
  router = createMemoryRouter(
    [
      { path: '/routing', element: <RoutingPage /> },
      { path: '/config', element: <h1>Config destination</h1> },
      { path: '/auth-files', element: <h1>Credentials destination</h1> },
    ],
    { initialEntries: ['/routing' + search] }
  );
  render(
    <>
      <RouterProvider router={router} />
      <ConfirmationModal />
    </>
  );
}
async function openRows(items = rows) {
  post.mockResolvedValue(overview({ page: page(items) }));
  mount('?priority=10');
  await screen.findByTitle(items[0].name);
}
async function stageWeight(value = 5, count = 1) {
  click(count === 1 ? t('adjust_name', { name: atlas.name }) : t('adjust'));
  const input = within(dialog()).getByRole('textbox', { name: t('weight') });
  change(input, String(value));
  fireEvent.keyDown(input, { key: 'Enter' });
  await ready(count);
}
async function openReview(count = 1) {
  post.mockResolvedValueOnce(comparison());
  click(review(count));
  await waitFor(() => expect(button(commit(count), dialog()).disabled).toBe(false));
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  Object.values(transport).forEach((fn) => fn.mockReset());
  useConfigStore.getState().clearCache();
  transport.captureConnection.mockReturnValue(connection);
  transport.streamSignal.mockReturnValue(new AbortController().signal);
  post.mockResolvedValue(overview());
  useAuthStore.setState({
    connectionStatus: 'connected',
    connectionGeneration: connection.generation,
    serverIdMismatch: false,
    apiBase: connection.apiBase,
  });
  useConfigStore.setState({ config: { raw: capabilities } });
  transport.getAtConnection.mockResolvedValue({ ...capabilities, 'management-ui': {} });
  field.mockImplementation(async (_connection, request) => {
    if (request.method !== 'GET' || request.url !== '/config') {
      throw new Error('Unexpected config request');
    }
    return {
      status: 200,
      data: { ...capabilities, 'management-ui': {} },
      headers: { etag: '"reloaded"' },
    };
  });
});
afterEach(() => {
  router?.dispose();
  useNotificationStore.getState().clearAll();
  useNotificationStore.getState().hideConfirmation();
});

function expectConfigReload(calls: number) {
  expect(field).toHaveBeenCalledTimes(calls);
  expect(field).toHaveBeenLastCalledWith(connection, {
    method: 'GET',
    url: '/config',
    signal: expect.any(AbortSignal),
  });
  expect(useConfigStore.getState().config?.sourceETag).toBe('"reloaded"');
}

describe('routing diagnostics', () => {
  it('navigates priorities from the keyboard without changing the draft or fetching closed rows', async () => {
    mount();
    await screen.findByRole('heading', { name: t('levels') });
    const high = level(10);
    high.focus();
    expect(high.getAttribute('aria-label')).toContain(t('layer', { priority: 10 }));
    fireEvent.keyDown(high, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(level(-1));
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(document.activeElement).toBe(high);
    expect(post.mock.calls).toHaveLength(1);
    post.mockResolvedValueOnce({ page: page(rows) });
    fireEvent.keyDown(high, { key: 'ArrowRight' });
    await screen.findByTitle(atlas.name);
    expect(high.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(select(atlas));
    fireEvent.keyDown(select(atlas), { key: 'Escape' });
    expect(select(atlas).checked).toBe(false);
    fireEvent.keyDown(high, { key: 'ArrowLeft' });
    expect(high.getAttribute('aria-expanded')).toBe('false');
    expect(guardActive()).toBe(false);
  });

  it('jumps within a large layer without loading intermediate pages', async () => {
    const total = 25000;
    post.mockResolvedValue(
      overview({ priorities: [{ ...main, total }], page: page(rows, { total }) })
    );
    mount('?priority=10');
    await screen.findByTitle(atlas.name);
    const box = screen.getAllByLabelText(i18n.t('pagination.jump_page'))[0];
    change(box, '1.2');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(post.mock.calls).toHaveLength(1);
    change(box, '551');
    post.mockResolvedValueOnce({
      snapshot: 'overview-1',
      page: page([delta], { total, page: 551 }),
    });
    fireEvent.keyDown(box, { key: 'Enter' });
    await screen.findByTitle(delta.name);
    expectDiagnostic({ ...first, page: 551, snapshot: 'overview-1' });
    expect(post.mock.calls).toHaveLength(2);
    expect(
      screen.getAllByLabelText(i18n.t('pagination.page_of', { page: 551, total: 1000 })).length
    ).toBe(2);
  });
  it('keeps pooled model selection distinct from default payload rules', async () => {
    const pooled = layer(10, { tier_applicable: 1, tier_counts: { pool: 1 }, candidates: 1 });
    post.mockResolvedValue(overview({ priorities: [pooled, { ...fallback, tier_applicable: 0 }] }));
    mount();
    await screen.findByText(t('by_pool'));
    expect(level(10).getAttribute('aria-label')).toContain(t('by_pool'));
    expect(within(level(-1)).getByText('—')).toBeTruthy();
    expect(screen.queryByText(t('request_rules'))).toBeNull();
  });

  it('redirects unsupported installations to routing settings without probing a write path', async () => {
    useConfigStore.setState({ config: { raw: {} } });
    mount();
    await screen.findByRole('heading', { name: 'Config destination' });
    expect(router.state.location.search).toContain('section=config-routing');
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(field).not.toHaveBeenCalled();
  });

  it('loads just the overview, selects a model by keyboard and drills into its candidates', async () => {
    const initial = deferred<Preview>();
    post.mockReturnValueOnce(initial.promise);
    mount();
    expect(screen.getByRole('status', { name: t('loading') })).toBeTruthy();
    expectDiagnostic(query);
    await act(async () => initial.resolve(overview()));
    expect(screen.getByRole('heading', { name: t('levels') })).toBeTruthy();
    expect(level(10).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTitle(atlas.name)).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);

    const input = screen.getByRole('combobox', { name: t('model') });
    fireEvent.focus(input);
    change(input, 'demo-b');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const option = screen.getByRole('option', { name: 'demo-beta', selected: true });
    expect(input.getAttribute('aria-activedescendant')).toBe(option.id);
    post.mockResolvedValueOnce(overview({ model: 'demo-beta', snapshot: 'model-snapshot' }));
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => expectDiagnostic({ ...query, model: 'demo-beta' }));
    await screen.findByRole('heading', { name: t('first_priority', { priority: 10 }) });

    post.mockResolvedValueOnce({ snapshot: 'model-snapshot', page: page([atlas, ocean]) });
    click(t('candidates', { count: 2 }));
    await screen.findByTitle(atlas.name);
    expectDiagnostic({ snapshot: 'model-snapshot', ...first, state: 'candidate' });
    expect(screen.queryByTitle(quota.name)).toBeNull();
    fireEvent.click(screen.getByTitle(ocean.name));
    const href = screen.getByRole('link', { name: t('open_credential') }).getAttribute('href')!;
    const target = new URL(href, connection.apiBase);
    expect(target.pathname).toBe('/auth-files');
    expect(Object.fromEntries(target.searchParams)).toEqual({
      source: 'api',
      provider: ocean.provider,
      auth_index: ocean.auth_index,
    });
    expect(patch).not.toHaveBeenCalled();
  });

  it('resets page filters and selection when changing provider, transport or client key', async () => {
    await openRows();
    post.mockResolvedValueOnce({ page: page([quota]) });
    click(t('reason.quota') + ' 1');
    await waitFor(() => expect(screen.queryByTitle(atlas.name)).toBeNull());
    expectDiagnostic({ snapshot: 'overview-1', ...first, state: 'quota' });
    await screen.findByTitle(quota.name);
    expect(select(quota).disabled).toBe(true);
    expect(button(t('adjust_name', { name: quota.name })).disabled).toBe(true);

    click(t('provider'));
    fireEvent.click(await screen.findByRole('option', { name: 'codex' }));
    await screen.findByTitle(atlas.name);
    expectDiagnostic({ ...query, ...first, provider: 'codex' });
    fireEvent.click(select(atlas));
    expect(button(t('selected', { count: 1 }))).toBeTruthy();
    post.mockResolvedValueOnce(overview({ websocket_preferred: true, page: page(rows) }));
    click('WebSocket');
    await screen.findByText(t('notice.prefer_ws'));
    expect(screen.queryByRole('button', { name: t('selected', { count: 1 }) })).toBeNull();
    expect(select(atlas).checked).toBe(false);

    click(t('more'));
    click(t('client'));
    post.mockResolvedValueOnce(
      overview({
        key_block: 'key_concurrency',
        key_queue: true,
        first_priority: null,
        candidates: 0,
        page: page(rows.map((r) => ({ ...r, candidate: false }))),
      })
    );
    fireEvent.click(await screen.findByRole('option', { name: /Studio/ }));
    await screen.findByRole('heading', { name: t('key_hold') });
    expectDiagnostic({ ...query, ...first, provider: 'codex', websocket: true, key_id: client.id });
    expect(screen.getByRole('status').textContent).toContain(t('notice.key_concurrency'));
    expect(screen.getByRole('status').textContent).toContain(t('key_wait'));
    expect(screen.queryByRole('button', { name: t('candidates', { count: 2 }) })).toBeNull();
    const calls = post.mock.calls.length;
    click(t('criteria_count', { count: 1 }));
    expect(screen.queryByLabelText(t('client'))).toBeNull();
    expect(post.mock.calls).toHaveLength(calls);
    expect(screen.getByRole('status').textContent).toContain(t('notice.key_concurrency'));
    click(t('criteria_count', { count: 1 }));
    expect(button(t('client')).textContent).toContain('Studio');
    click(t('reset'));
    await screen.findByRole('heading', { name: t('levels') });
    expectDiagnostic({ ...query, ...first });
    expect(button('HTTP').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('routing snapshots and request scope', () => {
  it('replays the full scope on snapshot expiry, ignores a superseded response and retries reads only', async () => {
    const scope = { ...query, model: 'demo-alpha', provider: 'codex', ...first };
    const delayed = deferred<{ page: CredentialPage }>();
    post
      .mockResolvedValueOnce(overview({ page: page(rows) }))
      .mockReturnValueOnce(delayed.promise)
      .mockRejectedValueOnce({ status: 409, data: { code: 'routing_snapshot_expired' } })
      .mockResolvedValueOnce(overview({ snapshot: 'fresh', page: page([atlas]) }));
    mount('?model=demo-alpha&provider=codex&priority=10');
    await screen.findByTitle(atlas.name);
    expectDiagnostic(scope);
    click(t('reason.quota') + ' 1');
    const obsolete = post.mock.lastCall![3].signal as AbortSignal;
    expectDiagnostic({ ...first, snapshot: 'overview-1', state: 'quota' });
    click(t('reason.quota') + ' 1');
    await screen.findByTitle(atlas.name);
    expect(post.mock.calls.slice(-2).map((call) => call[2])).toEqual([
      { snapshot: 'overview-1', ...first },
      scope,
    ]);
    expect(obsolete.aborted).toBe(true);
    await act(async () => delayed.resolve({ page: page([quota]) }));
    expect(screen.queryByTitle(quota.name)).toBeNull();
    expect(screen.getByTitle(atlas.name)).toBeTruthy();

    post.mockRejectedValueOnce({ status: 503 });
    change(screen.getByRole('searchbox', { name: t('search') }), 'atl');
    const error = await screen.findByRole('alert');
    expectDiagnostic({ snapshot: 'fresh', ...first, search: 'atl' });
    expect(error.textContent).toContain(t('errors.network'));
    expect(screen.queryByTitle(atlas.name)).toBeNull();
    post.mockResolvedValueOnce(overview({ snapshot: '', page: page([atlas]) }));
    click(t('retry'), error);
    await screen.findByTitle(atlas.name);
    expectDiagnostic({ ...scope, search: 'atl' });
    post.mockResolvedValueOnce(overview({ snapshot: '', page: page(rows) }));
    change(screen.getByRole('searchbox', { name: t('search') }), '');
    await screen.findByTitle(ocean.name);
    expectDiagnostic(scope);
    expect(patch).not.toHaveBeenCalled();
  });

  it('searches bindings across pages, ignores late results and previews the chosen same-name account', async () => {
    const get = transport.getAtConnection;
    const item = {
      auth_index: atlas.auth_index,
      session_id: 'alpha.session.2a',
      kind: 'session',
      provider: 'codex',
      model: 'demo-alpha',
      expires_at: '2030-01-01T00:00:00Z',
    };
    const other = { ...item, auth_index: ocean.auth_index, session_id: 'beta.session.2a' };
    const one = { ...atlas, name: 'Team', file: 'alpha.json' };
    const two = { ...ocean, name: 'Team', file: 'beta.json' };
    const names = { [item.auth_index]: one, [other.auth_index]: two };
    const scoped = {
      page: 1,
      page_size: 12,
      items: [item],
      names: { [item.auth_index]: one },
      total: 1,
    };
    const delayed = deferred<typeof scoped>();
    get
      .mockResolvedValueOnce(scoped)
      .mockReturnValueOnce(delayed.promise)
      .mockResolvedValueOnce({ ...scoped, total: 14 })
      .mockResolvedValueOnce({ page: 2, page_size: 12, items: [item, other], names, total: 14 });
    await openRows();
    fireEvent.click(screen.getByTitle(atlas.name));
    click(t('pick_binding'));
    const picker = within(dialog());
    await picker.findByText('Account · Team');
    const input = picker.getByRole('textbox');
    change(input, 'eXaMpLe');
    click('Search', dialog());
    const pending = get.mock.lastCall?.[2];
    expect(pending.params).toEqual({
      page: 1,
      page_size: 12,
      auth_index: atlas.auth_index,
      search: 'eXaMpLe',
    });
    change(input, '#42');
    click('Clear account filter', dialog());
    expect(pending.signal.aborted).toBe(true);
    await picker.findByText('1 / 2');
    click(i18n.t('pagination.next'), dialog());
    await picker.findByText('Team · beta.json');
    expect(get.mock.lastCall?.[2].params).toEqual({ page: 2, page_size: 12, search: '#42' });
    await act(async () => delayed.resolve(scoped));
    expect(picker.getByText('Team · alpha.json')).toBeTruthy();
    expect(dialog().innerHTML).not.toMatch(/alpha\.session|beta\.session/);
    click(/Team · beta\.json.*Session #42/, dialog());
    await screen.findByTitle(atlas.name);
    expectDiagnostic({
      ...query,
      ...first,
      binding: other.session_id,
      provider: item.provider,
      model: item.model,
    });
    expect(button('Team · beta.json · Session #42')).toBeTruthy();
    expect(router.state.location.search).toBe('?priority=10');
    expect(document.body.innerHTML).not.toContain(other.session_id);
    click(t('clear_binding'));
    expect(screen.queryByText(/Session #42/)).toBeNull();
    expectDiagnostic({ ...query, ...first, provider: item.provider, model: item.model });
  });

  it('uses the credential binding scope, disables history and recovers from a revoked session', async () => {
    const session = {
      session_id: 'fixture.session.0123456789',
      auth_index: atlas.auth_index,
      kind: 'session',
      model: 'demo-alpha',
      provider: 'mixed',
      expires_at: '2030-01-01T00:00:00Z',
    };
    transport.getAtConnection.mockResolvedValueOnce({
      enabled: true,
      page: 1,
      page_size: 12,
      total: 2,
      names: { [atlas.auth_index]: atlas },
      items: [session, { ...session, session_id: 'fixture.history.9876543210', kind: 'history' }],
    });
    post.mockResolvedValue(overview({ model: session.model, page: page(rows) }));
    mount('?model=demo-alpha&provider=codex&priority=10');
    fireEvent.click(await screen.findByTitle(atlas.name));
    click(t('pick_binding'));
    const choice = await within(dialog()).findByRole('button', {
      name: /atlas\.json.*Session #4886718345/,
    });
    expect(transport.getAtConnection).toHaveBeenCalledWith(
      connection,
      '/routing/session-bindings',
      {
        params: { auth_index: atlas.auth_index, page: 1, page_size: 12 },
        signal: expect.any(AbortSignal),
      }
    );
    expect(button(/History match #654820258320/, dialog()).disabled).toBe(true);
    expect(dialog().innerHTML).not.toContain('fixture.');
    expect(dialog().textContent).not.toContain(atlas.auth_index);
    expect(dialog().textContent).toContain(session.model);
    post.mockRejectedValueOnce({ status: 409, data: { code: 'routing_binding_changed' } });
    fireEvent.click(choice);
    const error = await screen.findByRole('alert');
    expect(error.textContent).toContain(t('errors.binding'));
    expectDiagnostic({ ...query, ...first, model: session.model, binding: session.session_id });
    expect(button(/atlas\.json.*Session #4886718345/)).toBeTruthy();
    expect(document.body.innerHTML).not.toContain(session.session_id);
    expect(router.state.location.search).not.toContain(session.session_id);
    click(t('clear_scope'), error);
    await screen.findByTitle(atlas.name);
    expectDiagnostic({ ...query, ...first, model: session.model });
    expect(screen.queryByText(/Session #4886718345/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('drops a previous login’s selection, pending read and draft when the connection changes', async () => {
    await openRows();
    await stageWeight();
    fireEvent.click(select(ocean));
    const late = deferred<Preview>();
    post.mockReturnValueOnce(late.promise);
    await act(triggerHeaderRefresh);
    const signal = post.mock.lastCall![3].signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    expect(guardActive()).toBe(true);
    const next = { generation: 8, apiBase: 'https://second.invalid' };
    transport.captureConnection.mockReturnValue(next);
    post.mockResolvedValueOnce(overview({ page: page([delta]) }));
    await act(async () =>
      useAuthStore.setState({ apiBase: next.apiBase, connectionGeneration: next.generation })
    );
    await screen.findByTitle(delta.name);
    expect(post).toHaveBeenLastCalledWith(
      next,
      '/routing/diagnostics',
      { ...query, ...first },
      expect.anything()
    );
    expect(signal.aborted).toBe(true);
    await act(async () => late.resolve(overview({ page: page(rows) })));
    expect(screen.queryByTitle(atlas.name)).toBeNull();
    expect(screen.queryByRole('button', { name: review() })).toBeNull();
    expect(screen.queryByRole('button', { name: t('selected', { count: 1 }) })).toBeNull();
    expect(guardActive()).toBe(false);
    expect(patch).not.toHaveBeenCalled();
  });
});

function dragFrom(row: Credential) {
  const name = screen.getByTitle(row.name).closest('button')!;
  const grip = within(name.parentElement!).getByTitle(t('drag'));
  const dataTransfer = {
    types: [] as string[],
    effectAllowed: '',
    dropEffect: '',
    setData: vi.fn((type: string, _value: string) => {
      dataTransfer.types.push(type);
    }),
  };
  fireEvent.dragStart(grip, { dataTransfer });
  return {
    dataTransfer,
    end: () => fireEvent.dragEnd(grip, { dataTransfer }),
    drop(target: HTMLElement) {
      expect(fireEvent.dragOver(target, { dataTransfer })).toBe(false);
      expect(dataTransfer.dropEffect).toBe('move');
      fireEvent.drop(target, { dataTransfer });
    },
  };
}

describe('routing drafts', () => {
  it('drags a selection across pages, excludes read-only rows and stages original revisions only once', async () => {
    const firstPage = [
      atlas,
      quota,
      ...Array.from({ length: 23 }, (_, i) => credential(10 + i, 'fixture-' + i + '.json')),
    ];
    const large = overview({
      priorities: [{ ...main, total: 27, available: 26, candidates: 26 }, fallback],
      candidates: 26,
      total: 28,
      available: 27,
      page: page(firstPage, { total: 27 }),
    });
    post
      .mockResolvedValueOnce(large)
      .mockResolvedValueOnce({ page: page([delta, ocean], { total: 27, page: 2 }) })
      .mockResolvedValueOnce({ page: large.page });
    mount('?priority=10');
    await screen.findByTitle(atlas.name);
    const selectPage = () =>
      screen.getByRole<HTMLInputElement>('checkbox', { name: t('select_page') });
    fireEvent.click(selectPage());
    expect(selectPage().checked).toBe(true);
    expect(select(quota).checked).toBe(false);
    expect(button(t('selected', { count: 24 }))).toBeTruthy();
    fireEvent.click(selectPage());
    fireEvent.click(select(atlas));
    expect(selectPage().indeterminate).toBe(true);
    fireEvent.click(screen.getAllByRole('button', { name: i18n.t('pagination.next') })[0]);
    await screen.findByTitle(delta.name);
    expectDiagnostic({ ...first, snapshot: 'overview-1', page: 2 });
    expect(screen.queryByTitle(atlas.name)).toBeNull();
    expect(selectPage().checked).toBe(false);
    fireEvent.click(select(delta));
    fireEvent.click(screen.getAllByRole('button', { name: i18n.t('pagination.previous') })[0]);
    await screen.findByTitle(atlas.name);
    expect(select(atlas).checked).toBe(true);
    expect(selectPage().indeterminate).toBe(true);
    expect(button(t('selected', { count: 2 }))).toBeTruthy();

    const canceled = dragFrom(atlas);
    expect(screen.getByText(t('drop_here'))).toBeTruthy();
    canceled.end();
    expect(screen.queryByText(t('drop_here'))).toBeNull();
    const destination = level(-1);
    fireEvent.drop(destination, { dataTransfer: { types: ['text/plain'] } });
    expect(guardActive()).toBe(false);
    expect(post).toHaveBeenCalledTimes(3);

    const moved = [atlas, delta].map((row) => ({ ...row, priority: -1, candidate: false }));
    post.mockResolvedValueOnce(
      overview({
        snapshot: 'draft-2',
        page: page([...moved, backup], { priority: -1 }),
        priorities: [
          { ...main, total: 25, available: 24, candidates: 24 },
          { ...fallback, total: 3, available: 3 },
        ],
        total: 28,
        available: 27,
        candidates: 24,
      })
    );
    const drag = dragFrom(atlas);
    expect(drag.dataTransfer.setData.mock.calls).toEqual([
      ['application/x-cpa-credential', 'move'],
    ]);
    drag.drop(destination);
    await screen.findByTitle(backup.name);
    expectDiagnostic({
      ...query,
      ...first,
      priority: -1,
      draft: [atlas, delta].map((row) => ({ ...revision(row), priority: -1 })),
    });
    expect(level(-1).getAttribute('aria-expanded')).toBe('true');
    expect(select(delta).checked).toBe(false);
    expect(button(review(2)).disabled).toBe(false);
    expect(guardActive()).toBe(true);
    expect(patch).not.toHaveBeenCalled();
  });

  it('validates numeric boundaries and re-edits a draft against its original weight and revision', async () => {
    await openRows();
    click(t('adjust_name', { name: atlas.name }));
    const move = within(dialog());
    const priority = move.getByRole('textbox', { name: t('to_priority') });
    const weight = move.getByRole('textbox', { name: t('weight') });
    const preview = button(t('preview_change'), dialog());
    expect(preview.disabled).toBe(true);
    change(priority, '2147483648');
    change(weight, '1000001');
    expect(priority.getAttribute('aria-invalid')).toBe('true');
    expect(weight.getAttribute('aria-invalid')).toBe('true');
    expect(preview.disabled).toBe(true);
    fireEvent.keyDown(weight, { key: 'Enter' });
    expect(post).toHaveBeenCalledTimes(1);
    change(priority, '10');
    change(weight, '0');
    expect(move.getByText(t('weight_zero'))).toBeTruthy();
    const zero = { ...atlas, weight: 0, candidate: false, reason: 'weight_zero' as const };
    post.mockResolvedValueOnce(
      overview({
        snapshot: 'simulated',
        page: page([zero, ocean, quota]),
        candidates: 1,
        available: 2,
        priorities: [
          { ...main, candidates: 1, available: 1, reasons: { quota: 1, weight_zero: 1 } },
          fallback,
        ],
      })
    );
    fireEvent.click(preview);
    await ready();
    expectDiagnostic({ ...query, ...first, draft: [{ ...revision(atlas), weight: 0 }] });
    expect(screen.getByText(t('summary', { count: 2, total: 4 }))).toBeTruthy();
    expect(screen.getByText(t('draft'))).toBeTruthy();
    click(t('adjust_name', { name: atlas.name }));
    const next = within(dialog()).getByRole<HTMLInputElement>('textbox', { name: t('weight') });
    expect(next.value).toBe('0');
    change(next, '2');
    click(t('preview_change'), dialog());
    await screen.findByTitle(atlas.name);
    expectDiagnostic({ ...query, ...first });
    expect(guardActive()).toBe(false);
    expect(screen.queryByRole('button', { name: review() })).toBeNull();
    expect(patch).not.toHaveBeenCalled();
  });

  it('keeps draft scope on refresh, respects text undo and supports undo, redo and selective reversion', async () => {
    await openRows();
    fireEvent.click(select(atlas));
    fireEvent.click(select(ocean));
    await stageWeight(8, 2);
    const expected = {
      ...query,
      ...first,
      draft: [atlas, ocean].map((row) => ({ ...revision(row), weight: 8 })),
    };
    expectDiagnostic(expected);
    await act(triggerHeaderRefresh);
    await ready(2);
    expectDiagnostic(expected);
    const search = screen.getByRole('searchbox', { name: t('search') });
    expect(fireEvent.keyDown(search, { key: 'z', ctrlKey: true })).toBe(true);
    expect(button(review(2))).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    await screen.findByTitle(atlas.name);
    expectDiagnostic({ ...query, ...first });
    expect(guardActive()).toBe(false);
    click(t('redo'));
    await ready(2);
    expectDiagnostic(expected);
    await openReview(2);
    const previousReads = post.mock.calls.length;
    post.mockResolvedValueOnce(comparison());
    click(t('revert_one', { name: atlas.name }), dialog());
    await waitFor(() => expect(button(commit(), dialog()).disabled).toBe(false));
    expect(post).toHaveBeenCalledTimes(previousReads + 1);
    expectDiagnostic({ ...query, compare: true, draft: [{ ...revision(ocean), weight: 8 }] });
    expect(within(dialog()).queryByText(atlas.name)).toBeNull();
    expect(within(dialog()).getByText(ocean.name)).toBeTruthy();
    click(i18n.t('common.cancel'), dialog());
    await ready();
    expectDiagnostic({ ...query, ...first, draft: [{ ...revision(ocean), weight: 8 }] });
    click(t('undo'));
    await ready(2);
    expectDiagnostic(expected);
    expect(patch).not.toHaveBeenCalled();
  });
});

describe('review and guarded writes', () => {
  it('cancels without writing, waits for a clean baseline and sends a single confirmed file patch', async () => {
    await openRows();
    click(t('adjust_name', { name: atlas.name }));
    change(within(dialog()).getByRole('textbox', { name: t('weight') }), '7');
    click(i18n.t('common.cancel'), dialog());
    expect(guardActive()).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
    await stageWeight();
    const slow = deferred<Preview>();
    post.mockReturnValueOnce(slow.promise);
    click(review());
    expectDiagnostic({ ...query, compare: true, draft: [{ ...revision(atlas), weight: 5 }] });
    expect(button(commit(), dialog()).disabled).toBe(true);
    const readSignal = post.mock.lastCall![3].signal as AbortSignal;
    click(i18n.t('common.cancel'), dialog());
    expect(readSignal.aborted).toBe(true);
    await act(async () => slow.resolve(overview()));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(guardActive()).toBe(true);

    post.mockRejectedValueOnce({ status: 502 });
    click(review());
    await within(dialog()).findByRole('alert');
    expect(button(commit(), dialog()).disabled).toBe(true);
    click(i18n.t('common.cancel'), dialog());
    await openReview();
    expect(within(dialog()).getByText(t('before'))).toBeTruthy();
    expect(within(dialog()).getByText(t('after'))).toBeTruthy();
    expect(patch).not.toHaveBeenCalled();

    const write = deferred<{ items: { auth_index: string; status: number }[] }>();
    patch.mockReturnValueOnce(write.promise);
    const save = button(commit(), dialog());
    fireEvent.click(save);
    expect(save.disabled).toBe(true);
    expect(button(i18n.t('common.cancel'), dialog()).disabled).toBe(true);
    fireEvent.click(save);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith(
      connection,
      '/routing/credentials',
      {
        kind: 'file',
        changes: [{ ...revision(atlas), weight: 5 }],
      },
      expect.objectContaining({ timeout: 90000 })
    );
    expect(guardActive()).toBe(true);
    await act(async () =>
      write.resolve({ items: [{ auth_index: atlas.auth_index, status: 200 }] })
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(guardActive()).toBe(false);
    expectDiagnostic({ ...query, ...first });
    expect(screen.queryByRole('button', { name: review() })).toBeNull();
    expect(transport.getAtConnection).not.toHaveBeenCalled();
  });

  it('stops after an API revision conflict, preserves both kinds and never auto-retries a mutation', async () => {
    await openRows();
    fireEvent.click(select(atlas));
    fireEvent.click(select(ocean));
    await stageWeight(3, 2);
    await openReview(2);
    patch.mockRejectedValueOnce({ status: 409, data: { code: 'routing_changed' } });
    click(commit(2), dialog());
    const error = await within(dialog()).findByRole('alert');
    expect(error.textContent).toContain(t('errors.conflict'));
    expect(button(commit(2), dialog()).disabled).toBe(true);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch.mock.calls[0][2]).toEqual({
      kind: 'api',
      changes: [{ ...revision(ocean), weight: 3 }],
    });
    expectDiagnostic({
      ...query,
      ...first,
      draft: [atlas, ocean].map((row) => ({ ...revision(row), weight: 3 })),
    });
    expect(guardActive()).toBe(true);
    click(i18n.t('common.cancel'), dialog());
    await retryFailedReview();
    await ready(2);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(transport.getAtConnection).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('handles a mixed 207 by keeping only unwritten rows through review and explicit retry', async () => {
    await openRows([atlas, ocean, delta]);
    for (const row of [atlas, ocean, delta]) fireEvent.click(select(row));
    await stageWeight(4, 3);
    await openReview(3);
    const apiWrite = deferred<{ status: string; config_etag: string }>();
    patch.mockReturnValueOnce(apiWrite.promise).mockResolvedValueOnce({
      items: [
        { auth_index: delta.auth_index, status: 500, code: 'routing_write_failed' },
        { auth_index: atlas.auth_index, status: 200 },
      ],
    });
    click(commit(3), dialog());
    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch.mock.calls[0][2]).toEqual({
      kind: 'api',
      changes: [{ ...revision(ocean), weight: 4 }],
    });
    await act(async () => apiWrite.resolve({ status: 'ok', config_etag: '"after-api"' }));
    const error = await screen.findByRole('alert');
    expect(error.textContent).toContain(t('errors.partial'));
    expect(patch).toHaveBeenCalledTimes(2);
    expect(patch.mock.calls[0][3].headers['If-Match']).toBe(comparisonTag);
    expect(patch.mock.calls[1][3].headers['If-Match']).toBe('"after-api"');
    expect(patch.mock.calls[1][2]).toEqual({
      kind: 'file',
      changes: [atlas, delta].map((row) => ({ ...revision(row), weight: 4 })),
    });
    expectConfigReload(1);
    const remaining = [{ ...revision(delta), weight: 4 }];
    expectDiagnostic({ ...query, ...first, draft: remaining });
    expect(guardActive()).toBe(true);
    expect(screen.queryByRole('button', { name: t('undo') })).toBeNull();

    click(t('retry'), error);
    await ready();
    expectDiagnostic({ ...query, ...first, draft: remaining });
    await openReview();
    expect(within(dialog()).getByText(delta.name)).toBeTruthy();
    expect(within(dialog()).queryByText(ocean.name)).toBeNull();
    expect(within(dialog()).queryByText(atlas.name)).toBeNull();
    expect(patch).toHaveBeenCalledTimes(2);
    patch.mockResolvedValueOnce({ items: [{ auth_index: delta.auth_index, status: 200 }] });
    click(commit(), dialog());
    await waitFor(() => expect(guardActive()).toBe(false));
    expect(patch).toHaveBeenCalledTimes(3);
    expect(patch.mock.calls[2][2]).toEqual({ kind: 'file', changes: remaining });
    expectDiagnostic({ ...query, ...first });
  });

  it('guards navigation, cancellation and discard without persisting a draft', async () => {
    await openRows();
    await stageWeight();
    const settings = screen.getByRole('link', { name: t('settings') });
    fireEvent.click(settings);
    const prompt = await screen.findByRole('dialog', {
      name: i18n.t('common.unsaved_changes_title'),
    });
    click(i18n.t('common.stay'), prompt);
    expect(router.state.location.pathname).toBe('/routing');
    expect(guardActive()).toBe(true);
    click(t('discard'));
    click(i18n.t('common.cancel'), dialog());
    expect(guardActive()).toBe(true);
    click(t('discard'));
    click(t('discard'), dialog());
    await screen.findByTitle(atlas.name);
    expect(guardActive()).toBe(false);
    expectDiagnostic({ ...query, ...first });
    await stageWeight();
    fireEvent.click(settings);
    click(i18n.t('common.leave'), await screen.findByRole('dialog'));
    await screen.findByRole('heading', { name: 'Config destination' });
    expect(guardActive()).toBe(false);
    expect(patch).not.toHaveBeenCalled();
  });
});

describe('global routing strategy', () => {
  const fieldRead = (value: string) => ({
    status: 200,
    data: { path: 'routing/strategy', value },
    headers: { etag: '"version-1"' },
  });
  async function chooseRandom() {
    mount();
    const edit = await screen.findByRole('button', {
      name: t('global') + ' ' + t('strategy.round-robin'),
    });
    fireEvent.click(edit);
    const modal = screen.getByRole('dialog', { name: t('global_strategy') });
    fireEvent.click(within(modal).getByText(t('strategy.random')));
    return button(t('apply_strategy'), modal);
  }
  it('waits for the matching field version, uses If-Match and blocks an unreviewed 412 retry', async () => {
    const reading = deferred<ReturnType<typeof fieldRead>>();
    field
      .mockResolvedValueOnce({ status: 200, data: capabilities })
      .mockReturnValueOnce(reading.promise)
      .mockRejectedValueOnce({ status: 412, data: { code: 'config_changed' } });
    const save = await chooseRandom();
    expect(save.disabled).toBe(true);
    await act(async () => reading.resolve(fieldRead('round-robin')));
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    const error = await within(dialog()).findByRole('alert');
    expect(error.textContent).toContain(t('errors.conflict'));
    expect(save.disabled).toBe(true);
    expect(field.mock.calls.map(([, req]) => [req.method, req.url])).toEqual([
      ['GET', '/config'],
      ['GET', '/config/routing/strategy'],
      ['PUT', '/config/routing/strategy'],
    ]);
    expect(field).toHaveBeenLastCalledWith(
      connection,
      expect.objectContaining({
        headers: expect.objectContaining({ 'If-Match': '"version-1"' }),
        data: JSON.stringify('random'),
      })
    );
    click(i18n.t('common.cancel'), dialog());
    expect(field).toHaveBeenCalledTimes(3);
    expect(transport.getAtConnection).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it('accepts the default when the field is absent and refreshes config and diagnostics after a confirmed write', async () => {
    field
      .mockResolvedValueOnce({ status: 200, data: capabilities })
      .mockResolvedValueOnce({
        status: 404,
        data: { code: 'not_found' },
        headers: { etag: '"defaults"' },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: { status: 'ok', applied: true },
        headers: { etag: '"saved"' },
      });
    const save = await chooseRandom();
    await waitFor(() => expect(save.disabled).toBe(false));
    post.mockResolvedValueOnce(
      overview({
        strategy: 'random',
        snapshot: 'refreshed',
        priorities: [main, { ...fallback, strategy: 'random' }],
      })
    );
    fireEvent.click(save);
    await screen.findByRole('button', { name: t('global') + ' ' + t('strategy.random') });
    expect(field).toHaveBeenNthCalledWith(
      3,
      connection,
      expect.objectContaining({
        method: 'PUT',
        url: '/config/routing/strategy',
        headers: expect.objectContaining({ 'If-Match': '"defaults"' }),
        data: JSON.stringify('random'),
      })
    );
    expectConfigReload(4);
    expectDiagnostic(query);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(patch).not.toHaveBeenCalled();
  });

  it('requires a fresh overview if a peer has already changed the global strategy', async () => {
    field
      .mockResolvedValueOnce({ status: 200, data: capabilities })
      .mockResolvedValueOnce(fieldRead('fill-first'));
    const save = await chooseRandom();
    const error = await within(dialog()).findByRole('alert');
    expect(error.textContent).toContain(t('errors.conflict'));
    expect(save.disabled).toBe(true);
    expect(field).toHaveBeenCalledTimes(2);
    expect(patch).not.toHaveBeenCalled();
  });
});

describe('routing safety limits', () => {
  it('keeps a draft for review when the server identity changes but blocks credential submission', async () => {
    await openRows();
    await stageWeight();
    await openReview();
    act(() => useAuthStore.setState({ serverIdMismatch: true }));
    const submit = screen.queryByRole('button', { name: commit() });
    if (submit) fireEvent.click(submit);
    expect(patch).not.toHaveBeenCalled();
    expect(guardActive()).toBe(true);
    if (screen.queryByRole('dialog')) click(i18n.t('common.cancel'), dialog());
    expect(select(atlas).disabled).toBe(true);
    expect(button(t('adjust_name', { name: atlas.name })).disabled).toBe(true);
    expect(guardActive()).toBe(true);
  });

  it('keeps the previous 200 selections intact when the next page would overflow the server batch', async () => {
    const inventory = Array.from({ length: 201 }, (_, i) =>
      credential(i + 1, 'batch-' + i + '.json')
    );
    const getPage = (n: number) =>
      page(inventory.slice((n - 1) * 25, n * 25), { total: 201, page: n });
    post.mockResolvedValueOnce(
      overview({
        priorities: [layer(10, { total: 201, candidates: 201, available: 201 })],
        total: 201,
        candidates: 201,
        available: 201,
        page: getPage(1),
      })
    );
    mount('?priority=10');
    for (let n = 1; n <= 8; n++) {
      await screen.findByTitle(inventory[(n - 1) * 25].name);
      fireEvent.click(screen.getByLabelText(t('select_page')));
      post.mockResolvedValueOnce({ snapshot: 'overview-1', page: getPage(n + 1) });
      fireEvent.click(screen.getAllByLabelText(i18n.t('pagination.next'))[0]);
    }
    const extra = inventory[200];
    await screen.findByTitle(extra.name);
    expectDiagnostic({ ...first, page: 9, snapshot: 'overview-1' });
    fireEvent.click(select(extra));
    expect(select(extra).checked).toBe(false);
    expect(button(t('selected', { count: 200 }))).toBeTruthy();
    expect(useNotificationStore.getState().notifications).toContainEqual(
      expect.objectContaining({
        type: 'warning',
        message: t('maximum', { count: 200 }),
      })
    );
    click(t('adjust'));
    expect(within(dialog()).getByText(t('selected', { count: 200 }))).toBeTruthy();
    click(i18n.t('common.cancel'), dialog());
    expect(guardActive()).toBe(false);
    expect(patch).not.toHaveBeenCalled();
  });

  it('retains the draft but blocks commit after a revision conflict during preview until the edit is removed', async () => {
    await openRows();
    post.mockRejectedValueOnce({ status: 409, data: { code: 'routing_changed' } });
    click(t('adjust_name', { name: atlas.name }));
    const target = within(dialog()).getByRole('textbox', { name: t('to_priority') });
    change(target, '-1');
    click(t('preview_change'), dialog());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(t('errors.conflict'));
    expectDiagnostic({
      ...query,
      ...first,
      priority: -1,
      draft: [{ ...revision(atlas), priority: -1 }],
    });
    expect(guardActive()).toBe(true);
    const reads = post.mock.calls.length;
    click(review());
    await within(dialog()).findByRole('alert');
    expect(post).toHaveBeenCalledTimes(reads);
    expect(button(commit(), dialog()).disabled).toBe(true);
    post.mockResolvedValueOnce(overview({ page: page([backup], { priority: -1 }) }));
    click(t('revert_one', { name: atlas.name }), dialog());
    await screen.findByTitle(backup.name);
    expectDiagnostic({ ...query, ...first, priority: -1 });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(guardActive()).toBe(false);
    expect(patch).not.toHaveBeenCalled();
  });
});

describe('routing consistency across interactions', () => {
  it('retains the draft on the same connection during Refresh all', async () => {
    Object.assign(transport, {
      get: vi.fn().mockResolvedValue({ ready: true, status: 'ready', issues: [] }),
    });
    post.mockResolvedValue(overview({ page: page(rows) }));
    router = createMemoryRouter([{ path: '/routing', element: <MainLayout /> }], {
      initialEntries: ['/routing?priority=10'],
    });
    render(
      <>
        <RouterProvider router={router} />
        <ConfirmationModal />
      </>
    );
    await screen.findByTitle(atlas.name);
    await stageWeight();
    const delayed = deferred<Record<string, unknown>>();
    transport.getAtConnection.mockReturnValueOnce(delayed.promise);
    const refresh = screen.queryByRole('button', { name: i18n.t('header.refresh_all') });
    expect(refresh).toBeNull();
    click(t('refresh'));
    const guarded = guardActive();
    await act(async () => delayed.resolve({ ...capabilities, 'management-ui': {} }));
    const retained = guardActive();
    expect({ guarded, retained, preview: post.mock.lastCall?.[2]?.draft }).toEqual({
      guarded: true,
      retained: true,
      preview: [{ ...revision(atlas), weight: 5 }],
    });
  });
  it('user can undo a last manual reversal', async () => {
    await openRows();
    await stageWeight();
    await openReview();
    click(t('revert_one', { name: atlas.name }), dialog());
    await screen.findByTitle(atlas.name);
    expect(screen.queryByRole('button', { name: t('undo') })).not.toBeNull();
  });
  it('prevents edits while disconnected in an already-open review', async () => {
    await openRows();
    await stageWeight();
    await openReview();
    act(() => useAuthStore.setState({ connectionStatus: 'disconnected' }));
    expect(button(commit(), dialog()).disabled).toBe(true);
  });
  it('can change condition via query-only navigation', async () => {
    await openRows();
    await act(async () => {
      await router.navigate('/routing?model=demo-beta&priority=-1');
    });
    expect(screen.getByRole<HTMLInputElement>('combobox').value).toEqual('demo-beta');
  });
  it('chooses only a coherent bound-session model', async () => {
    transport.getAtConnection.mockResolvedValueOnce({
      total: 1,
      page: 1,
      page_size: 12,
      items: [
        {
          session_id: 'test-1234567890',
          model: 'demo-beta',
          provider: 'codex',
          auth_index: atlas.auth_index,
          expires_at: '2030-01-01T00:00:00Z',
          kind: 'session',
        },
      ],
    });
    post.mockResolvedValue(overview({ page: page(rows) }));
    mount('?priority=10&model=demo-alpha');
    await screen.findByTitle(atlas.name);
    click(t('more'));
    click(t('pick_binding'));
    const choice = await within(dialog()).findByRole('button', { name: /demo-beta/ });
    expect(dialog().innerHTML).not.toContain('test-1234567890');
    fireEvent.click(choice);
    await waitFor(() => expect(post.mock.lastCall?.[2].model).toBe('demo-beta'));
    expect(post.mock.calls.slice(1).map(([, , q]) => [q.binding, q.model])).toEqual([
      ['test-1234567890', 'demo-beta'],
    ]);
  });

  it('a newer field alias cannot silently replace the strategy originally reviewed', async () => {
    field.mockResolvedValueOnce({ status: 200, data: capabilities }).mockResolvedValueOnce({
      status: 200,
      data: { path: 'routing/strategy', value: 'ff' },
      headers: { etag: '"new"' },
    });
    mount();
    fireEvent.click(
      await screen.findByRole('button', { name: t('global') + ' ' + t('strategy.round-robin') })
    );
    fireEvent.click(within(dialog()).getByText(t('strategy.random')));
    await act(async () => {
      await Promise.resolve();
    });
    expect(button(t('apply_strategy'), dialog()).disabled).toBe(true);
  });
  it('rejects a changed strategy after loss of the original field', async () => {
    field.mockResolvedValueOnce({ status: 200, data: capabilities }).mockResolvedValueOnce({
      status: 404,
      data: { code: 'not_found' },
      headers: { etag: '"new"' },
    });
    post.mockResolvedValue(overview({ strategy: 'fill-first' }));
    mount();
    fireEvent.click(
      await screen.findByRole('button', { name: t('global') + ' ' + t('strategy.fill-first') })
    );
    fireEvent.click(within(dialog()).getByText(t('strategy.random')));
    await act(async () => {
      await Promise.resolve();
    });
    expect(button(t('apply_strategy'), dialog()).disabled).toBe(true);
  });
  it('cannot notify the new connection about a partial write from the previous one', async () => {
    await openRows();
    fireEvent.click(select(atlas));
    fireEvent.click(select(ocean));
    await stageWeight(3, 2);
    await openReview(2);
    const pending = deferred<void>();
    patch
      .mockResolvedValueOnce({ status: 'ok', config_etag: '"updated"' })
      .mockImplementationOnce(async () => {
        await pending.promise;
        throw Object.assign(new Error('retired'), { code: 'stale_connection' });
      });
    click(commit(2), dialog());
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    const next = { generation: 8, apiBase: 'https://second.invalid' };
    transport.captureConnection.mockReturnValue(next);
    act(() => useAuthStore.setState({ connectionGeneration: 8, apiBase: next.apiBase }));
    await act(async () => pending.resolve());
    expect({
      reads: transport.getAtConnection.mock.calls,
      notes: useNotificationStore.getState().notifications.map((n) => n.message),
    }).toEqual({ reads: [], notes: [] });
  });
  it('avoids closing over old revisions when a paged snapshot expires', async () => {
    await openRows();
    fireEvent.click(select(atlas));
    post
      .mockRejectedValueOnce({ status: 409, data: { code: 'routing_snapshot_expired' } })
      .mockResolvedValueOnce(
        overview({
          snapshot: 'replacement',
          page: page([{ ...atlas, revision: 'changed', weight: 8 }]),
        })
      );
    change(screen.getByRole('searchbox'), 'atlas');
    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    await screen.findByTitle(atlas.name);
    if (select(atlas).checked) {
      click(t('adjust'));
      expect(
        within(dialog()).getByRole<HTMLInputElement>('textbox', { name: t('weight') }).value
      ).toEqual('8');
    }
  });
  it('unexpected page cannot appear editable under a different level', async () => {
    post.mockResolvedValueOnce(overview({ page: page([backup], { priority: -1 }) }));
    mount('?priority=10');
    await act(async () => {
      await Promise.resolve();
    });
    const visible = screen.queryByRole<HTMLInputElement>('checkbox', {
      name: t('select', { name: backup.name }),
    });
    expect(!visible || visible.disabled).toBe(true);
  });
  it('ambiguity in read-only indexes does not open two panels with the same HTML ID', async () => {
    const first = { ...atlas, revision: undefined };
    const second = { ...ocean, auth_index: first.auth_index, revision: undefined };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await openRows([first, second]);
      fireEvent.click(screen.getByTitle(first.name));
      const ids = [...document.querySelectorAll('[id]')].map((node) => node.id);
      expect({
        expanded: screen.getAllByRole('link', { name: t('open_credential') }).length,
        duplicate: ids.length - new Set(ids).size,
      }).toEqual({ expanded: 1, duplicate: 0 });
    } finally {
      log.mockRestore();
    }
  });
  it('cancelling a second preview remains possible during a slow diagnostic read', async () => {
    await openRows();
    fireEvent.click(select(atlas));
    fireEvent.click(select(ocean));
    await stageWeight(5, 2);
    await openReview(2);
    const delayed = deferred<ReturnType<typeof comparison>>();
    post.mockReturnValueOnce(delayed.promise);
    click(t('revert_one', { name: apiName(ocean) }), dialog());
    expect(post.mock.lastCall?.[2].compare).toBe(true);
    const signal = post.mock.lastCall?.[3].signal;
    expect(button(i18n.t('common.cancel'), dialog()).disabled).toBe(false);
    click(i18n.t('common.cancel'), dialog());
    expect(signal.aborted).toBe(true);
    await act(async () => delayed.resolve(comparison()));
    expect(screen.queryByRole('dialog')).toBeNull();
    await ready();
  });
});

describe('atomic live routing review', () => {
  const blockedLayer = { ...main, candidates: 0 };
  const noSelection = {
    first_priority: null,
    candidates: 0,
    priorities: [blockedLayer, fallback],
  };
  const fullKey = {
    ...noSelection,
    key: { active: 1, queued: 1, concurrency_limit: 1, rpm_limit: 0, window_used: 0 },
    key_block: 'key_concurrency',
    key_queue: true,
  } as const;

  it('gets both live results from one request even within a second and with the same config tag', async () => {
    const original = overview({ config_etag: comparisonTag, page: page(rows) });
    post.mockResolvedValue(original);
    mount('?priority=10');
    await screen.findByTitle(atlas.name);
    await stageWeight();
    const load = deferred<ReturnType<typeof comparison>>();
    post.mockReturnValueOnce(load.promise);
    const reads = post.mock.calls.length;
    click(review());
    expectDiagnostic({ ...query, compare: true, draft: [{ ...revision(atlas), weight: 5 }] });
    const modal = within(dialog());
    expect(modal.getByRole('status').textContent).toBe(t('review_loading'));
    expect(dialog().querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(button(commit(), dialog()).disabled).toBe(true);
    expect(button(i18n.t('common.cancel'), dialog()).disabled).toBe(false);
    const busy = {
      as_of: '2026-12-01T12:00:00.181Z',
      first_priority: -1,
      available: 1,
      candidates: 1,
      priorities: [
        { ...blockedLayer, available: 0, reasons: { concurrency: 3 } },
        { ...fallback, candidates: 1 },
      ],
    };
    await act(async () => load.resolve(comparison(busy, busy)));
    expect(post).toHaveBeenCalledTimes(reads + 1);
    expect(modal.getAllByText(t('layer', { priority: -1 }))).toHaveLength(2);
    expect(modal.queryByText(t('layer', { priority: 10 }))).toBeNull();
    expect(button(commit(), dialog()).disabled).toBe(false);
    expect(modal.queryByRole('status')).toBeNull();
    expect(patch).not.toHaveBeenCalled();
  });

  it('rejects incomplete, inconsistent or unsynchronized pairs on every retry without reusing a prior proposal', async () => {
    await openRows();
    await stageWeight();
    await openReview();
    click(i18n.t('common.cancel'), dialog());
    const invalid = [
      overview({ config_etag: comparisonTag }),
      { ...comparison(), before: null },
      comparison({ config_etag: undefined }),
      comparison({}, { config_etag: undefined }),
      comparison({ config_etag: '"other"' }),
      comparison({ as_of: '2026-12-01T12:00:00.000000001Z' }),
      comparison({ snapshot: 'old-snapshot' }),
      comparison({ keys: [client] }),
      comparison({ page: page(rows) }),
      comparison({ model: 'other' }),
      comparison({ available: 7 }),
      comparison({ priorities: [{ ...main, candidates: 1 }, fallback] }),
      comparison({}, { first_priority: null }),
      comparison({}, { priorities: [] }),
      comparison({}, { bound_index: atlas.auth_index }),
      comparison({}, { key: fullKey.key }),
      comparison({}, { key_block: 'key_concurrency' }),
      comparison({}, { affinity: false }),
    ];
    for (const [index, pair] of invalid.entries()) {
      const n = post.mock.calls.length;
      post.mockResolvedValueOnce(pair);
      if (index === 0) click(review());
      else click(t('retry'), dialog());
      expect((await within(dialog()).findByRole('alert')).textContent).toContain(
        t('errors.protocol')
      );
      expect(post).toHaveBeenCalledTimes(n + 1);
      expect(post.mock.lastCall?.[2].compare).toBe(true);
      expect(button(commit(), dialog()).disabled).toBe(true);
      expect(within(dialog()).queryByText(t('after'))).toBeNull();
    }
    post.mockResolvedValueOnce(comparison());
    click(t('retry'), dialog());
    await waitFor(() => expect(button(commit(), dialog()).disabled).toBe(false));
    expect(patch).not.toHaveBeenCalled();
  });

  it('shows readable session and client labels while comparing with their original IDs', async () => {
    await openRows();
    click('WebSocket');
    await screen.findByTitle(atlas.name);
    click(t('more'));
    click(t('client'));
    fireEvent.click(await screen.findByRole('option', { name: /Studio/ }));
    const session = 'fixture-hidden-prefix.session.ffffffffffffffff';
    transport.getAtConnection.mockResolvedValueOnce({
      page: 1,
      page_size: 12,
      total: 1,
      names: { [atlas.auth_index]: { ...atlas, name: 'West studio' } },
      items: [
        {
          auth_index: atlas.auth_index,
          session_id: session,
          kind: 'session',
          provider: 'codex',
          model: 'demo-beta',
          expires_at: '2026-12-13T20:15:00Z',
        },
      ],
    });
    click(t('pick_binding'));
    const label = 'West studio · Session #18446744073709551615';
    fireEvent.click(
      await within(dialog()).findByRole('button', {
        name: /West studio.*Session #18446744073709551615/,
      })
    );
    await screen.findByTitle(atlas.name);
    expect(button(label)).toBeTruthy();
    expect(document.body.innerHTML).not.toContain(session);
    expect(router.state.location.search).toBe('?priority=10');
    await stageWeight();
    const conditions = { ...fullKey, model: 'demo-beta', bound_index: atlas.auth_index };
    post.mockResolvedValueOnce(comparison(conditions, conditions));
    click(review());
    const modal = within(dialog());
    await modal.findByText(t('after'));
    expect(post.mock.lastCall?.[2]).toMatchObject({
      compare: true,
      websocket: true,
      key_id: client.id,
      binding: session,
      provider: 'codex',
      model: 'demo-beta',
    });
    expect(modal.getAllByText(t('key_hold'))).toHaveLength(2);
    expect(modal.getAllByText(t('notice.key_concurrency'), { exact: false })).toHaveLength(1);
    expect(modal.queryByText(t('none'))).toBeNull();
    for (const part of ['Studio', 'WebSocket', label, 'demo-beta'])
      expect(dialog().textContent).toContain(part);
    expect(dialog().textContent).not.toContain(atlas.auth_index);
    expect(JSON.stringify(post.mock.lastCall?.[2])).not.toMatch(/West studio|18446744073709551615/);
    expect(dialog().innerHTML).not.toContain(client.id);
    expect(dialog().innerHTML).not.toContain(session);
    expect(button(commit(), dialog()).disabled).toBe(false);
  });

  it('reports the strict binding gate even when credentials are otherwise available', async () => {
    await openRows();
    const session = 'demo-opaque-2051021712';
    transport.getAtConnection.mockResolvedValueOnce({
      page: 1,
      page_size: 12,
      total: 1,
      items: [
        {
          auth_index: atlas.auth_index,
          session_id: session,
          kind: 'session',
          provider: 'codex',
          model: 'demo-alpha',
          expires_at: '2026-12-13T20:15:00Z',
        },
      ],
    });
    click(t('more'));
    click(t('pick_binding'));
    fireEvent.click(await within(dialog()).findByRole('button', { name: /demo-alpha/ }));
    await screen.findByTitle(atlas.name);
    await stageWeight();
    const blocked = {
      ...noSelection,
      model: 'demo-alpha',
      strict: true,
      binding_state: 'strict_blocked',
      bound_index: atlas.auth_index,
    } as const;
    post.mockResolvedValueOnce(comparison(blocked, blocked));
    click(review());
    await within(dialog()).findByText(t('after'));
    expect(within(dialog()).getAllByText(t('strict_hold'))).toHaveLength(2);
    expect(within(dialog()).getAllByText(t('notice.strict_blocked'))).toHaveLength(1);
  });
});

describe('routing recovery and keyboard controls', () => {
  it.each(['first request', 'second request'])(
    'releases an in-flight %s when the same generation reports another instance',
    async (when) => {
      await openRows();
      fireEvent.click(select(atlas));
      fireEvent.click(select(ocean));
      await stageWeight(4, 2);
      await openReview(2);
      const result = deferred<unknown>();
      const mixed = when === 'second request';
      if (mixed) patch.mockResolvedValueOnce({ status: 'ok', config_etag: '"after-api"' });
      patch.mockReturnValueOnce(result.promise);
      click(commit(2), dialog());
      await waitFor(() => expect(patch).toHaveBeenCalledTimes(mixed ? 2 : 1));
      expect(button(i18n.t('common.cancel'), dialog()).disabled).toBe(true);
      const reads = post.mock.calls.length;
      act(() => {
        window.dispatchEvent(new Event('server-identity-mismatch'));
      });
      expect(useAuthStore.getState().connectionGeneration).toBe(connection.generation);
      expect(button(commit(2), dialog()).disabled).toBe(true);
      expect(button(i18n.t('common.cancel'), dialog()).disabled).toBe(false);
      expect(within(dialog()).getByRole('alert').textContent).toContain(t('uncertain_save'));
      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await act(async () =>
        result.resolve(
          mixed
            ? { items: [{ auth_index: atlas.auth_index, status: 200 }] }
            : { status: 'ok', config_etag: '"new"' }
        )
      );
      expect(button(review(2))).toBeTruthy();
      expect(guardActive()).toBe(true);
      expect(select(atlas).disabled).toBe(true);
      expect(screen.getByRole('alert').textContent).toContain(t('uncertain_save'));
      expect(screen.queryByRole('button', { name: t('retry') })).toBeNull();
      expect(post).toHaveBeenCalledTimes(reads);
      expect(patch).toHaveBeenCalledTimes(mixed ? 2 : 1);
      expect(transport.getAtConnection).not.toHaveBeenCalled();
      expect(useNotificationStore.getState().notifications).toHaveLength(0);
    }
  );

  it('retires an awaiting comparison on instance mismatch without discarding the unsaved list', async () => {
    await openRows();
    await stageWeight();
    const slow = deferred<ReturnType<typeof comparison>>();
    post.mockReturnValueOnce(slow.promise);
    click(review());
    const signal = post.mock.lastCall?.[3].signal;
    act(() => useAuthStore.setState({ serverIdMismatch: true }));
    expect(signal.aborted).toBe(true);
    await act(async () => slow.resolve(comparison()));
    expect(within(dialog()).queryByText(t('after'))).toBeNull();
    expect(button(commit(), dialog()).disabled).toBe(true);
    click(i18n.t('common.cancel'), dialog());
    expect(guardActive()).toBe(true);
    expect(patch).not.toHaveBeenCalled();
  });

  it('never carries an old per-item error into a removed then recreated adjustment', async () => {
    await openRows();
    await stageWeight(5);
    await openReview();
    patch.mockResolvedValueOnce({
      items: [{ auth_index: atlas.auth_index, status: 500, code: 'fixture_hidden' }],
    });
    click(commit(), dialog());
    await within(dialog()).findByRole('alert');
    expect(within(dialog()).getAllByText(t('errors.partial'))).toHaveLength(2);
    expect(dialog().innerHTML).not.toContain('fixture_hidden');
    click(t('revert_one', { name: atlas.name }), dialog());
    await screen.findByTitle(atlas.name);
    expect(guardActive()).toBe(false);
    await stageWeight(6);
    await openReview();
    expect(within(dialog()).queryByText(t('errors.partial'))).toBeNull();
    expect(button(commit(), dialog()).disabled).toBe(false);
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it('returns focus on cancel, hands off between Undo and Redo, and focuses the next remaining edit', async () => {
    await openRows();
    const edit = button(t('adjust_name', { name: atlas.name }));
    edit.focus();
    fireEvent.click(edit);
    const target = within(dialog()).getByRole('textbox', { name: t('to_priority') });
    await waitFor(() => expect(document.activeElement).toBe(target));
    click(i18n.t('common.cancel'), dialog());
    expect(document.activeElement).toBe(edit);
    fireEvent.click(select(atlas));
    fireEvent.click(select(ocean));
    await stageWeight(8, 2);
    button(t('undo')).focus();
    click(t('undo'));
    expect(document.activeElement).toBe(button(t('redo')));
    await screen.findByTitle(atlas.name);
    click(t('redo'));
    expect(document.activeElement).toBe(button(t('undo')));
    await ready(2);
    button(review(2)).focus();
    await openReview(2);
    const drop = button(t('revert_one', { name: atlas.name }), dialog());
    drop.focus();
    post.mockResolvedValueOnce(comparison());
    fireEvent.click(drop);
    await waitFor(() => expect(button(commit(), dialog()).disabled).toBe(false));
    expect(document.activeElement).toBe(
      button(t('revert_one', { name: apiName(ocean) }), dialog())
    );
    click(i18n.t('common.cancel'), dialog());
    expect(document.activeElement).not.toBe(document.body);
  });

  it('hides the last decision during typing, invalid input and a slow model change but keeps a paged summary', async () => {
    post.mockResolvedValue(overview({ model: 'demo-alpha' }));
    mount('?model=demo-alpha');
    const firstText = t('first_priority', { priority: 10 });
    await screen.findByRole('heading', { name: firstText });
    const model = screen.getByRole('combobox', { name: t('model') });
    const delayed = deferred<Preview>();
    post.mockReturnValueOnce(delayed.promise);
    change(model, 'demo-beta');
    expect(screen.queryByText(firstText)).toBeNull();
    expect(screen.getByText(t('loading'))).toBeTruthy();
    await waitFor(() => expect(post.mock.lastCall?.[2].model).toBe('demo-beta'));
    expect(screen.queryByRole('button', { name: t('candidates', { count: 2 }) })).toBeNull();
    const retired = post.mock.lastCall![3].signal;
    change(model, '模'.repeat(180));
    expect(retired.aborted).toBe(true);
    await act(async () => delayed.resolve(overview({ model: 'demo-beta' })));
    expect(screen.getByRole('alert').textContent).toContain(t('errors.query'));
    expect(screen.queryByText(firstText)).toBeNull();
    expect(screen.queryByRole('button', { name: t('candidates', { count: 2 }) })).toBeNull();
    expect(post).toHaveBeenCalledTimes(2);
    change(model, 'demo-alpha');
    fireEvent.keyDown(model, { key: 'Enter' });
    await screen.findByRole('heading', { name: firstText });
    const slowPage = deferred<{ page: CredentialPage }>();
    post.mockReturnValueOnce(slowPage.promise);
    fireEvent.click(level(10));
    expect(screen.getByRole('heading', { name: firstText })).toBeTruthy();
    expect(button(t('candidates', { count: 2 })).disabled).toBe(true);
    await act(async () => slowPage.resolve({ page: page(rows) }));
    expect(button(t('candidates', { count: 2 })).disabled).toBe(false);
  });
});

describe('routing scope, capacity and channel identity', () => {
  it('edits an explicitly null global strategy without counting only the filtered layers', async () => {
    const etag = '"field-default"';
    post.mockResolvedValue(
      overview({
        config_etag: etag,
        providers: ['codex'],
        priorities: [{ ...fallback, candidates: 1 }],
        first_priority: -1,
        total: 1,
        available: 1,
        candidates: 1,
      })
    );
    field
      .mockResolvedValueOnce({ status: 200, data: capabilities })
      .mockResolvedValueOnce({
        status: 200,
        data: { path: 'routing/strategy', value: null },
        headers: { etag },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: { status: 'ok', applied: true },
        headers: { etag: '"saved"' },
      });
    mount('?provider=codex');
    fireEvent.click(
      await screen.findByRole('button', { name: t('global') + ' ' + t('strategy.round-robin') })
    );
    expectDiagnostic({ ...query, provider: 'codex' });
    const modal = within(dialog());
    fireEvent.click(modal.getByText(t('strategy.random')));
    expect(modal.getByText(t('applies'), { exact: false })).toBeTruthy();
    const submit = button(t('apply_strategy'), dialog());
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(field).toHaveBeenNthCalledWith(
      3,
      connection,
      expect.objectContaining({
        url: '/config/routing/strategy',
        method: 'PUT',
        data: JSON.stringify('random'),
        headers: expect.objectContaining({ 'If-Match': etag }),
      })
    );
    expectConfigReload(4);
  });

  it.each([
    ['round-robin', '"another"'],
    ['unsupported', '"original"'],
  ])('blocks an unreviewed strategy value %s at %s', async (value, etag) => {
    post.mockResolvedValue(overview({ config_etag: '"original"' }));
    field.mockResolvedValueOnce({ status: 200, data: capabilities }).mockResolvedValueOnce({
      status: 200,
      data: { path: 'routing/strategy', value },
      headers: { etag },
    });
    mount();
    fireEvent.click(
      await screen.findByRole('button', { name: t('global') + ' ' + t('strategy.round-robin') })
    );
    fireEvent.click(within(dialog()).getByText(t('strategy.random')));
    expect((await within(dialog()).findByRole('alert')).textContent).toContain(
      t('errors.conflict')
    );
    expect(button(t('apply_strategy'), dialog()).disabled).toBe(true);
    expect(field).toHaveBeenCalledTimes(2);
  });

  it('uses the layer-wide override count even when the page contains a single credential', async () => {
    const layer = {
      ...main,
      request_limit: 60,
      window_minutes: 5,
      concurrency_limit: 8,
      limit_overrides: 51,
      total: 76,
    };
    const special = {
      ...atlas,
      request_limit: 2,
      window_minutes: 5,
      concurrency_limit: 1,
      request_source: 'subscription',
      concurrency_source: 'subscription',
    } as const;
    post.mockResolvedValue(
      overview({ priorities: [layer, fallback], page: page([special], { total: 76 }) })
    );
    mount('?priority=10');
    await screen.findByTitle(atlas.name);
    expect(screen.getByText(t('limit_overrides', { count: 51 }))).toBeTruthy();
    expect(screen.getByText(t('request_limit', { limit: 60, minutes: 5 }))).toBeTruthy();
    expect(screen.getByText(t('slot_limit', { count: 8 }))).toBeTruthy();
    fireEvent.click(screen.getByTitle(atlas.name));
    expect(
      screen.getByText(t('request_use', { used: 0, limit: 2, remaining: 2, minutes: 5 }), {
        exact: false,
      })
    ).toBeTruthy();
    expect(screen.getByText('0 / 1 · ' + t('source.subscription'))).toBeTruthy();
  });

  it('keeps same-name channels distinct across pages, extending colliding suffixes in edit and review', async () => {
    const a = credential(1, 'codex-apikey', { kind: 'api', auth_index: 'a000000011223344' });
    const b = credential(2, a.name, { kind: 'api', auth_index: 'b000000011223344' });
    const snapshot = overview({
      page: page([a], { total: 26 }),
      priorities: [{ ...main, total: 26 }],
    });
    post.mockResolvedValue(snapshot);
    mount('?priority=10');
    await screen.findByTitle(a.name);
    fireEvent.click(select(a));
    post.mockResolvedValueOnce({
      snapshot: snapshot.snapshot,
      page: page([b], { page: 2, total: 26 }),
    });
    fireEvent.click(screen.getAllByRole('button', { name: i18n.t('pagination.next') })[0]);
    const distinct = (row: Credential) => row.name + ' · ' + row.auth_index.slice(0, 4) + '…3344';
    const check = await screen.findByRole('checkbox', { name: t('select', { name: distinct(b) }) });
    expect(document.body.textContent).not.toContain(b.auth_index);
    click(t('adjust_name', { name: distinct(b) }));
    expect(within(dialog()).getByText(distinct(b))).toBeTruthy();
    click(i18n.t('common.cancel'), dialog());
    fireEvent.click(check);
    post.mockResolvedValueOnce({ ...snapshot, page: page([b], { page: 2, total: 26 }) });
    await stageWeight(8, 2);
    await openReview(2);
    expect(button(t('revert_one', { name: distinct(a) }), dialog())).toBeTruthy();
    expect(button(t('revert_one', { name: distinct(b) }), dialog())).toBeTruthy();
    expect(dialog().textContent).not.toContain(a.auth_index);
    expect(dialog().textContent).not.toContain(b.auth_index);
    expect(post.mock.lastCall?.[2].draft).toEqual(
      [a, b].map((row) => ({ ...revision(row), weight: 8 }))
    );
    expect(dialog().innerHTML).not.toContain(a.revision);
    expect(dialog().innerHTML).not.toContain(b.revision);
  });

  it.each(['uncached', 'expired'])(
    'clears and announces a selection on %s page replacement without clearing its draft',
    async (kind) => {
      const snapshot = kind === 'uncached' ? '' : 'cached';
      const overview1 = overview({ snapshot, page: page([atlas, ocean], { total: 160001 }) });
      post.mockResolvedValue(overview1);
      mount('?priority=10');
      await screen.findByTitle(atlas.name);
      await stageWeight();
      fireEvent.click(select(ocean));
      expect(button(t('selected', { count: 1 }))).toBeTruthy();
      if (!snapshot) expect(screen.getByRole('note').textContent).toBe(t('page_only'));
      else post.mockRejectedValueOnce({ status: 409, data: { code: 'routing_snapshot_expired' } });
      post.mockResolvedValueOnce({ ...overview1, page: page([delta], { page: 2, total: 160001 }) });
      fireEvent.click(screen.getAllByRole('button', { name: i18n.t('pagination.next') })[0]);
      await screen.findByTitle(delta.name);
      expect(screen.getByText(t('selection_reset', { count: 1 }))).toBeTruthy();
      expect(screen.queryByRole('button', { name: t('selected', { count: 1 }) })).toBeNull();
      expect(guardActive()).toBe(true);
      expect(button(review())).toBeTruthy();
      fireEvent.click(select(delta));
      expect(screen.queryByText(t('selection_reset', { count: 1 }))).toBeNull();
      click(t('adjust'));
      expect(within(dialog()).getByText(delta.name)).toBeTruthy();
      expect(within(dialog()).queryByText(ocean.name)).toBeNull();
    }
  );
});

describe('routing refresh races', () => {
  it.each(['dialog', 'drag'])(
    'retires a stale %s on a fresh snapshot, even when the clock is unchanged',
    async (kind) => {
      await openRows();
      fireEvent.click(select(atlas));
      const gesture = kind === 'drag' ? dragFrom(atlas) : null;
      if (!gesture) click(t('adjust'));
      const before = post.mock.calls.length;
      post.mockResolvedValueOnce(
        overview({ snapshot: 'changed', page: page([{ ...atlas, revision: 'revision-2' }]) })
      );
      await act(triggerHeaderRefresh);
      await screen.findByText(t('selection_reset', { count: 1 }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(select(atlas).checked).toBe(false);
      if (gesture) {
        const destination = level(-1).parentElement!;
        expect(fireEvent.dragOver(destination, { dataTransfer: gesture.dataTransfer })).toBe(true);
        fireEvent.drop(destination, { dataTransfer: gesture.dataTransfer });
        gesture.end();
      }
      expect(post).toHaveBeenCalledTimes(before + 1);
      expect(screen.queryByRole('button', { name: review() })).toBeNull();
      expect(guardActive()).toBe(false);
      expect(patch).not.toHaveBeenCalled();
    }
  );

  it('clears errors for changed edits only and does not revive the removed error on undo', async () => {
    await openRows([atlas, delta]);
    fireEvent.click(select(atlas));
    fireEvent.click(select(delta));
    await stageWeight(6, 2);
    await openReview(2);
    patch.mockResolvedValueOnce({
      items: [atlas, delta].map((row) => ({ auth_index: row.auth_index, status: 500 })),
    });
    click(commit(2), dialog());
    await within(dialog()).findByRole('alert');
    click(i18n.t('common.cancel'), dialog());
    await retryFailedReview();
    await ready(2);
    click(t('adjust_name', { name: atlas.name }));
    change(within(dialog()).getByRole('textbox', { name: t('weight') }), '7');
    click(t('preview_change'), dialog());
    await ready(2);
    click(t('undo'));
    await ready(2);
    await openReview(2);
    expect(within(dialog()).getAllByText(t('errors.partial'))).toHaveLength(1);
    const line = within(dialog()).getByText(t('errors.partial')).parentElement!;
    expect(line.textContent).toContain(delta.name);
    expect(line.textContent).not.toContain(atlas.name);
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it('cannot commit an earlier pair during a same-generation reconnect', async () => {
    await openRows();
    await stageWeight();
    await openReview();
    const resumed = deferred<ReturnType<typeof comparison>>();
    act(() => useAuthStore.setState({ connectionStatus: 'disconnected' }));
    post.mockReturnValueOnce(resumed.promise);
    act(() => useAuthStore.setState({ connectionStatus: 'connected' }));
    expect(button(commit(), dialog()).disabled).toBe(true);
    expect(within(dialog()).getByRole('status').textContent).toBe(t('review_loading'));
    expect(post.mock.lastCall?.[2]).toMatchObject({ compare: true });
    await act(async () => resumed.resolve(comparison()));
    await waitFor(() => expect(button(commit(), dialog()).disabled).toBe(false));
    expect(patch).not.toHaveBeenCalled();
  });
});

describe('routing limits and diagnostic controls', () => {
  it('distinguishes unlimited defaults from the effective limits of the current page', async () => {
    const overridden = {
      ...main,
      request_limit: 0,
      concurrency_limit: 0,
      limit_overrides: 2,
    };
    post.mockResolvedValue(overview({ priorities: [overridden, fallback], page: page([atlas]) }));
    mount('?priority=10');
    await screen.findByTitle(atlas.name);
    expect(screen.getByText(t('default_requests_unlimited'))).toBeTruthy();
    expect(screen.getByText(t('default_slots_unlimited'))).toBeTruthy();
    expect(screen.getByText(t('limit_overrides', { count: 2 }))).toBeTruthy();
    expect(screen.getByText(t('left', { count: main.requests_remaining }))).toBeTruthy();
    const input = screen.getByRole('searchbox', { name: t('search') });
    change(input, '模'.repeat(100));
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain(t('errors.query'));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('does not allow a global strategy read to keep the page locked after a server switch', async () => {
    const pending = deferred<unknown>();
    field
      .mockResolvedValueOnce({ status: 200, data: capabilities })
      .mockReturnValueOnce(pending.promise);
    mount();
    fireEvent.click(
      await screen.findByRole('button', { name: t('global') + ' ' + t('strategy.round-robin') })
    );
    expect(within(dialog()).getByRole('status').textContent).toBe(t('loading'));
    await waitFor(() => expect(field).toHaveBeenCalledTimes(2));
    act(() => useAuthStore.setState({ serverIdMismatch: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () =>
      pending.resolve({
        status: 200,
        data: { path: 'routing/strategy', value: null },
        headers: { etag: '"default"' },
      })
    );
    expect(field.mock.calls.every(([, req]) => req.method === 'GET')).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain(t('errors.instance'));
    click(t('more'));
    expect(button(t('pick_binding')).disabled).toBe(true);
  });
});
