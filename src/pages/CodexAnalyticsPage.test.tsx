import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { authFilesApi, fetchCodexAnalytics } from '@/services/api';
import { useAuthStore } from '@/stores';
import type { AuthFileItem, CodexAnalyticsSeriesDataset, CodexAnalyticsViewModel } from '@/types';
import { CodexAnalyticsPage } from './CodexAnalyticsPage';

vi.mock('@/services/api/codexAnalytics', () => ({ fetchCodexAnalytics: vi.fn() }));
vi.mock('react-chartjs-2', () => {
  function Chart(props: { 'aria-label': string; data: { datasets: { label: string }[] } }) {
    return (
      <div role="img" aria-label={props['aria-label']}>
        {props.data.datasets.map((item) => item.label).join(',')}
      </div>
    );
  }
  return { Bar: Chart, Line: Chart };
});

const t = (key: string) => i18n.t(`codex_analytics.${key}`);
const file = (index: string): AuthFileItem => ({
  name: `demo-${index}.json`,
  provider: 'codex',
  auth_index: index,
});
const series = (key: string): CodexAnalyticsSeriesDataset => ({
  key,
  label: key,
  total: 5,
  values: [2, 3],
  color: '#328479',
});

function fixture(startDate: string, endDate: string): CodexAnalyticsViewModel {
  return {
    startDate,
    endDate,
    labels: [startDate, endDate],
    totals: {
      users: 1,
      threads: 2,
      turns: 7,
      credits: 50,
      uncachedTextInputTokens: 30,
      cachedTextInputTokens: 20,
      textOutputTokens: 40,
      textTotalTokens: 90,
    },
    clientCreditSeries: [series('Editor'), series('Terminal')],
    clientTokenSeries: [series('Editor tokens')],
    clientTurnSeries: [series('Editor turns')],
    clientThreadSeries: [series('Editor threads')],
    surfacePercentSeries: [series('Editor share')],
    modelTurnSeries: [series('Model turns')],
    modelActualCreditSeries: [],
    modelThreadSeries: [series('Model threads')],
    modelPercentSeries: [series('Model share')],
    tokenBreakdownSeries: [series('text_output_tokens')],
    skillInvocationSeries: [series('Test skill')],
    pluginInvocationSeries: [series('Test plugin')],
    clientSeries: [],
    surfaceSeries: [],
    modelCreditSeries: [],
  };
}

const withoutTrends = (startDate: string, endDate: string) => {
  const result = fixture(startDate, endDate);
  for (const [key, value] of Object.entries(result)) {
    if (key !== 'labels' && Array.isArray(value)) value.length = 0;
  }
  return result;
};

beforeEach(async () => {
  await i18n.changeLanguage('en');
  localStorage.clear();
  useAuthStore.setState({ connectionStatus: 'connected' });
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(authFilesApi, 'list').mockRejectedValue(new Error('Unexpected unpaged request'));
  vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({ files: [file('one'), file('two')] });
  vi.mocked(fetchCodexAnalytics)
    .mockReset()
    .mockImplementation(async ({ startDate, endDate }) => fixture(startDate, endDate));
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const mount = (search = '') =>
  render(
    <MemoryRouter initialEntries={['/quota/codex-analytics' + search]}>
      <CodexAnalyticsPage />
    </MemoryRouter>
  );
const button = (name: string) => screen.getByRole('button', { name });
const group = (key: string) => within(screen.getByRole('group', { name: t(key) }));
const chart = (key: string) => screen.getByRole('img', { name: t(key) });

const initialPage = {
  files: [file('one')],
  total: 21,
  pagination: { enabled: true, page: 1, page_size: 20, total_pages: 2 },
};
const searchFor = (value: string) =>
  fireEvent.change(screen.getByRole('searchbox', { name: t('auth_search') }), { target: { value } });

test('searches by email, filename and legacy index without changing the active report', async () => {
  const ids = ['aa00112233445566', 'bb00112233445566'];
  const files = ids.map((id) => ({
    ...file(id),
    name: 'team.json',
    email: 'dev@example.invalid',
  }));
  vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [...files, file('other')] });
  mount();
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  const trigger = button(t('auth_label'));
  expect(trigger.textContent).toContain('dev@example.invalid');
  expect(trigger.textContent).toContain('team.json');
  expect(screen.getByTitle(new RegExp(ids[0]))).toBeTruthy();
  expect(document.body.textContent).not.toContain(ids[0]);
  for (const term of ['DEV@EXAMPLE', 'team.json', ids[1]]) {
    searchFor(term);
    fireEvent.click(trigger);
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(term === ids[1] ? 1 : 2);
    expect(new Set(options.map((option) => option.textContent)).size).toBe(options.length);
    expect(document.body.textContent).not.toContain(ids[1]);
    fireEvent.keyDown(trigger, { key: 'Escape' });
  }
  expect(fetchCodexAnalytics).toHaveBeenCalledOnce();
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('option', { name: /team\.json.*bb00…5566/ }));
  await waitFor(() =>
    expect(fetchCodexAnalytics).toHaveBeenLastCalledWith(
      expect.objectContaining({ authIndex: ids[1] })
    )
  );
  expect(localStorage.getItem('cli-proxy-codex-analytics-auth-v1')).toBe(ids[1]);
  expect(authFilesApi.listPaged).toHaveBeenCalledOnce();
  expect(authFilesApi.list).not.toHaveBeenCalled();
});

test('restores an exact saved index beyond page one with a bounded search', async () => {
  const wanted = '0011223344556677';
  localStorage.setItem('cli-proxy-codex-analytics-auth-v1', wanted);
  vi.mocked(authFilesApi.listPaged)
    .mockResolvedValueOnce(initialPage)
    .mockResolvedValueOnce({
      files: [
        { ...file('wrong'), name: wanted },
        { ...file(wanted), name: 'chosen.json' },
      ],
    });
  mount();
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  expect(button(t('auth_label')).textContent).toBe('chosen.json');
  expect(authFilesApi.listPaged).toHaveBeenCalledTimes(2);
  expect(authFilesApi.listPaged).toHaveBeenLastCalledWith(
    expect.objectContaining({
      provider: 'codex',
      source: 'file',
      enabledOnly: true,
      page: 1,
      pageSize: 20,
      search: wanted,
    }),
    undefined,
    expect.any(AbortSignal)
  );
  expect(fetchCodexAnalytics).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ authIndex: wanted })
  );
  expect(authFilesApi.list).not.toHaveBeenCalled();
});

test('resolves exact credential links and never substitutes an unrelated selection', async () => {
  localStorage.setItem('cli-proxy-codex-analytics-auth-v1', 'one');
  const view = mount('?auth_index=two');
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  expect(fetchCodexAnalytics).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ authIndex: 'two' })
  );
  view.unmount();
  mount('?auth_index=demo-one.json');
  expect((await screen.findByRole('alert')).textContent).toContain(t('auth_unavailable'));
  expect(fetchCodexAnalytics).toHaveBeenCalledOnce();
  fireEvent.click(button(t('auth_label')));
  fireEvent.click(screen.getByRole('option', { name: 'demo-one.json' }));
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  expect(fetchCodexAnalytics).toHaveBeenLastCalledWith(
    expect.objectContaining({ authIndex: 'one' })
  );
});

test('pages and cancels stale searches without requesting analytics for unselected matches', async () => {
  let finish!: (value: { files: AuthFileItem[] }) => void;
  const list = vi.mocked(authFilesApi.listPaged)
    .mockResolvedValueOnce(initialPage)
    .mockResolvedValueOnce({
      ...initialPage,
      files: [file('two')],
      pagination: { ...initialPage.pagination, page: 2 },
    })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    )
    .mockResolvedValueOnce({ files: [file('target')] });
  mount();
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  fireEvent.click(button(t('auth_next')));
  await screen.findByText('2 / 2');
  expect(list.mock.calls[1][0].page).toBe(2);
  searchFor('late');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
  const signal = list.mock.calls[2][2];
  searchFor('target');
  expect(signal?.aborted).toBe(true);
  await waitFor(() => expect(list).toHaveBeenCalledTimes(4));
  expect(list.mock.calls[3][0]).toMatchObject({ page: 1, search: 'target' });
  await act(async () => finish({ files: [file('stale')] }));
  expect(button(t('auth_label')).textContent).toBe('demo-one.json');
  fireEvent.click(button(t('auth_label')));
  expect(screen.getByRole('option').textContent).toBe('demo-target.json');
  expect(fetchCodexAnalytics).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('option'));
  await waitFor(() =>
    expect(fetchCodexAnalytics).toHaveBeenLastCalledWith(
      expect.objectContaining({ authIndex: 'target' })
    )
  );
  searchFor('');
  expect(button(t('auth_label')).textContent).toBe('demo-target.json');
  expect(list).toHaveBeenCalledTimes(4);
  expect(authFilesApi.list).not.toHaveBeenCalled();
});

test('checks only one disabled file when an enabled-only server query is empty', async () => {
  const list = vi.mocked(authFilesApi.listPaged)
    .mockResolvedValueOnce({
      files: [],
      total: 0,
      pagination: { enabled: true, page: 1, total_pages: 1 },
    })
    .mockResolvedValueOnce({ files: [{ ...file('off'), disabled: true }] });
  mount();
  await screen.findByText(i18n.t('overview_file_scope.codex_disabled'));
  expect(list.mock.calls[1][0]).toMatchObject({
    disabledOnly: true,
    enabledOnly: false,
    pageSize: 1,
  });
  expect(fetchCodexAnalytics).not.toHaveBeenCalled();
});

test('keeps a selected account distinct from its namesake on another page', async () => {
  const first = { ...file('aa00112233445566'), name: 'team.json' };
  const second: AuthFileItem = { ...file('bb00112233445566'), name: 'team.json' };
  vi.mocked(authFilesApi.listPaged)
    .mockResolvedValueOnce({ ...initialPage, files: [first] })
    .mockResolvedValueOnce({
      ...initialPage,
      files: [second],
      pagination: { ...initialPage.pagination, page: 2 },
    });
  mount();
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  fireEvent.click(button(t('auth_next')));
  await screen.findByText('2 / 2');
  const current = button(t('auth_label'));
  fireEvent.click(current);
  const other = screen.getByRole('option');
  expect(other.textContent).not.toBe(current.textContent);
  expect(fetchCodexAnalytics).toHaveBeenCalledOnce();
  fireEvent.click(other);
  await waitFor(() =>
    expect(fetchCodexAnalytics).toHaveBeenLastCalledWith(
      expect.objectContaining({ authIndex: second.auth_index })
    )
  );
});

test('requires a new choice if the saved ID disappears, even when a filename matches', async () => {
  const id = '0011223344556677';
  localStorage.setItem('cli-proxy-codex-analytics-auth-v1', id);
  vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [{ ...file('new'), name: id }] });
  mount();
  expect((await screen.findByRole('alert')).textContent).toContain(t('auth_unavailable'));
  expect(fetchCodexAnalytics).not.toHaveBeenCalled();
  searchFor('no-match');
  expect(button(t('auth_label')).hasAttribute('disabled')).toBe(true);
  searchFor('new');
  fireEvent.click(button(t('auth_label')));
  fireEvent.click(screen.getByRole('option'));
  await waitFor(() =>
    expect(fetchCodexAnalytics).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ authIndex: 'new' })
    )
  );
});

test('identifies disabled Codex files and links to their management view without another request', async () => {
  vi.mocked(authFilesApi.listPaged).mockResolvedValue({
    files: [
      { ...file('off'), disabled: true },
      { name: 'other.json', provider: 'claude' },
    ],
  });
  mount();
  await screen.findByText(i18n.t('overview_file_scope.codex_disabled'));
  expect(screen.queryByText(t('no_auth_title'))).toBeNull();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(t('title'));
  expect(screen.getAllByText(t('title'))).toHaveLength(1);
  expect(screen.queryByText(t('subtitle'))).toBeNull();
  expect(screen.queryByText(t('no_auth_desc'))).toBeNull();
  expect(screen.getByRole('link', { name: t('back_to_quota') }).getAttribute('href')).toBe(
    '/quota'
  );
  expect(
    screen
      .getByRole('link', { name: i18n.t('overview_file_scope.manage_files') })
      .getAttribute('href')
  ).toBe('/auth-files?provider=codex&source=file');
  expect(authFilesApi.listPaged).toHaveBeenCalledOnce();
  expect(screen.queryByRole('group', { name: t('range_label') })).toBeNull();
  expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
  expect(fetchCodexAnalytics).not.toHaveBeenCalled();
});

test.each([
  {
    reason: 'an API configuration',
    response: { files: [{ ...file('api'), entry_kind: 'api' as const, disabled: true }] },
  },
  {
    reason: 'a partial page',
    response: {
      files: [{ ...file('off'), disabled: true }],
      total: 2,
      pagination: { enabled: true, page: 1, total_pages: 2 },
    },
  },
])('does not infer that all files are disabled from $reason', async ({ response }) => {
  vi.mocked(authFilesApi.listPaged).mockResolvedValue(response);
  mount();
  await screen.findByText(t('no_auth_title'));
  expect(screen.queryByText(i18n.t('overview_file_scope.codex_disabled'))).toBeNull();
  expect(screen.getByRole('link', { name: i18n.t('nav.auth_files') }).getAttribute('href')).toBe(
    '/auth-files?provider=codex&source=file'
  );
  expect(authFilesApi.listPaged).toHaveBeenCalledOnce();
  expect(fetchCodexAnalytics).not.toHaveBeenCalled();
});

test('uses an enabled Codex file even when other files are disabled', async () => {
  vi.mocked(authFilesApi.listPaged).mockResolvedValue({
    files: [{ ...file('off'), disabled: true }, file('enabled')],
    total: 2,
    pagination: { enabled: true, page: 1, total_pages: 1 },
  });
  mount();
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  expect(screen.queryByText(i18n.t('overview_file_scope.codex_disabled'))).toBeNull();
  expect(authFilesApi.listPaged).toHaveBeenCalledOnce();
  expect(fetchCodexAnalytics).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ authIndex: 'enabled' })
  );
});

test('distinguishes file lookup errors from an empty list and allows a single retry', async () => {
  vi.mocked(authFilesApi.listPaged).mockRejectedValueOnce(new Error('Fixture unavailable'));
  mount();
  expect(screen.getByRole('status').textContent).toBe(i18n.t('common.loading'));
  expect((await screen.findByRole('alert')).textContent).toContain('Fixture unavailable');
  expect(screen.queryByText(t('no_auth_title'))).toBeNull();
  fireEvent.click(button(i18n.t('common.refresh')));
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  expect(authFilesApi.listPaged).toHaveBeenCalledTimes(2);
  expect(fetchCodexAnalytics).toHaveBeenCalledOnce();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('keeps four totals, five trends and source details without refetching for local controls', async () => {
  mount();
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  for (const [key, value] of [
    ['credits', '50'],
    ['turns', '7'],
    ['threads', '2'],
    ['tokens', '90'],
  ]) {
    expect(
      screen.getByText(t('summary_' + key), { selector: 'dt' }).nextElementSibling?.textContent
    ).toBe(value);
  }
  expect(screen.getByText(t('summary_credits_rate'))).toBeTruthy();
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(5);
  expect(screen.getAllByRole('img')).toHaveLength(5);
  const surface = screen.getByRole('region', { name: t('surface_usage') });
  const info = within(surface).getByRole('button', { name: new RegExp(i18n.t('common.info')) });
  const help = screen.getByText(t('surface_metric_credits_unit'));
  expect(help.hidden).toBe(true);
  fireEvent.click(info);
  expect(help.hidden).toBe(false);
  expect(info.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(button('Editor'));
  expect(chart('surface_usage').textContent).toBe('Editor');
  fireEvent.click(button('Editor'));
  expect(chart('surface_usage').textContent).toBe('Editor,Terminal');
  for (const metric of ['tokens', 'turns', 'threads', 'percent', 'credits']) {
    const control = group('surface_metric_label').getByRole('button', {
      name: t('metric_' + metric),
    });
    fireEvent.click(control);
    expect(control.getAttribute('aria-pressed')).toBe('true');
    expect(help.textContent).toBe(t('surface_metric_' + metric + '_unit'));
  }
  fireEvent.click(group('model_metric_label').getByRole('button', { name: t('metric_credits') }));
  expect(screen.getByText(t('model_actual_credits_empty'))).toBeTruthy();
  fireEvent.click(group('model_metric_label').getByRole('button', { name: t('metric_percent') }));
  expect(chart('model_usage').textContent).toBe('Model share');
  expect(fetchCodexAnalytics).toHaveBeenCalledOnce();
});

test('preserves the selected file and sends only valid date ranges for the current filters', async () => {
  localStorage.setItem('cli-proxy-codex-analytics-auth-v1', 'two');
  mount();
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  expect(vi.mocked(fetchCodexAnalytics).mock.calls[0][0].authIndex).toBe('two');
  const auth = button(t('auth_label'));
  expect(document.getElementById(auth.getAttribute('aria-describedby')!)?.textContent).toContain(
    'demo-two.json'
  );
  expect(button(t('range_30d')).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(button(t('range_7d')));
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  const { startDate, endDate } = vi.mocked(fetchCodexAnalytics).mock.calls[1][0];
  expect(Date.parse(endDate) - Date.parse(startDate)).toBe(6 * 86_400_000);
  fireEvent.click(button(t('range_custom')));
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  fireEvent.change(screen.getByLabelText(t('end_date')), { target: { value: '' } });
  expect(screen.getByText(t('invalid_range'))).toBeTruthy();
  expect(button(t('refresh')).hasAttribute('disabled')).toBe(true);
  expect(screen.queryByText(t('summary_credits'), { selector: 'dt' })).toBeNull();
  await act(async () => triggerHeaderRefresh());
  expect(fetchCodexAnalytics).toHaveBeenCalledTimes(3);
  fireEvent.change(screen.getByLabelText(t('start_date')), { target: { value: '2026-01-01' } });
  fireEvent.change(screen.getByLabelText(t('end_date')), { target: { value: '2026-01-05' } });
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  expect(fetchCodexAnalytics).toHaveBeenLastCalledWith(
    expect.objectContaining({
      authIndex: 'two',
      startDate: '2026-01-01',
      endDate: '2026-01-05',
    })
  );
  fireEvent.click(button(t('auth_label')));
  vi.mocked(fetchCodexAnalytics).mockRejectedValueOnce(new Error('Fixture failed'));
  fireEvent.click(screen.getByRole('option', { name: /demo-one/ }));
  await screen.findByRole('alert');
  expect(screen.queryByText(t('summary_credits'), { selector: 'dt' })).toBeNull();
  fireEvent.click(button(t('refresh')));
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  expect(fetchCodexAnalytics).toHaveBeenLastCalledWith(
    expect.objectContaining({ authIndex: 'one' })
  );
  expect(authFilesApi.listPaged).toHaveBeenCalledOnce();
});

test('refreshes an empty credential list from the header and collapses a fully empty range', async () => {
  vi.mocked(authFilesApi.listPaged).mockResolvedValueOnce({ files: [] });
  vi.mocked(fetchCodexAnalytics).mockImplementationOnce(async ({ startDate, endDate }) => {
    return withoutTrends(startDate, endDate);
  });
  mount();
  await screen.findByText(t('no_auth_title'));
  await act(async () => triggerHeaderRefresh());
  await waitFor(() => expect(screen.getAllByText(t('no_data'))).toHaveLength(1));
  expect(screen.getByText(t('summary_tokens'))).toBeTruthy();
  expect(screen.queryByRole('img')).toBeNull();
  expect(button(t('range_7d'))).toBeTruthy();
  expect(fetchCodexAnalytics).toHaveBeenCalledOnce();
});

test('keeps metric choices available when only a different metric has a trend', async () => {
  vi.mocked(fetchCodexAnalytics).mockImplementationOnce(async ({ startDate, endDate }) => {
    const result = withoutTrends(startDate, endDate);
    result.clientTokenSeries = [series('Only tokens')];
    return result;
  });
  mount();
  const controls = within(await screen.findByRole('group', { name: t('surface_metric_label') }));
  fireEvent.click(controls.getByRole('button', { name: t('metric_tokens') }));
  expect(chart('surface_usage').textContent).toBe('Only tokens');
  expect(fetchCodexAnalytics).toHaveBeenCalledOnce();
});
