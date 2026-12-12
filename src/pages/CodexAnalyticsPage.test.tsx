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
  vi.spyOn(authFilesApi, 'list').mockResolvedValue({ files: [file('one'), file('two')] });
  vi.mocked(fetchCodexAnalytics)
    .mockReset()
    .mockImplementation(async ({ startDate, endDate }) => fixture(startDate, endDate));
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const mount = () =>
  render(
    <MemoryRouter initialEntries={['/quota/codex-analytics']}>
      <CodexAnalyticsPage />
    </MemoryRouter>
  );
const button = (name: string) => screen.getByRole('button', { name });
const group = (key: string) => within(screen.getByRole('group', { name: t(key) }));
const chart = (key: string) => screen.getByRole('img', { name: t(key) });

test('identifies disabled Codex files and links to their management view without another request', async () => {
  vi.mocked(authFilesApi.list).mockResolvedValue({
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
  expect(authFilesApi.list).toHaveBeenCalledOnce();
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
  vi.mocked(authFilesApi.list).mockResolvedValue(response);
  mount();
  await screen.findByText(t('no_auth_title'));
  expect(screen.queryByText(i18n.t('overview_file_scope.codex_disabled'))).toBeNull();
  expect(screen.getByRole('link', { name: i18n.t('nav.auth_files') }).getAttribute('href')).toBe(
    '/auth-files?provider=codex&source=file'
  );
  expect(authFilesApi.list).toHaveBeenCalledOnce();
  expect(fetchCodexAnalytics).not.toHaveBeenCalled();
});

test('uses an enabled Codex file even when other files are disabled', async () => {
  vi.mocked(authFilesApi.list).mockResolvedValue({
    files: [{ ...file('off'), disabled: true }, file('enabled')],
    total: 2,
    pagination: { enabled: true, page: 1, total_pages: 1 },
  });
  mount();
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  expect(screen.queryByText(i18n.t('overview_file_scope.codex_disabled'))).toBeNull();
  expect(authFilesApi.list).toHaveBeenCalledOnce();
  expect(fetchCodexAnalytics).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ authIndex: 'enabled' })
  );
});

test('distinguishes file lookup errors from an empty list and allows a single retry', async () => {
  vi.mocked(authFilesApi.list).mockRejectedValueOnce(new Error('Fixture unavailable'));
  mount();
  expect(screen.getByRole('status').textContent).toBe(i18n.t('common.loading'));
  expect((await screen.findByRole('alert')).textContent).toContain('Fixture unavailable');
  expect(screen.queryByText(t('no_auth_title'))).toBeNull();
  fireEvent.click(button(i18n.t('common.refresh')));
  await screen.findByText(t('summary_credits'), { selector: 'dt' });
  expect(authFilesApi.list).toHaveBeenCalledTimes(2);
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
  expect(authFilesApi.list).toHaveBeenCalledOnce();
});

test('refreshes an empty credential list from the header and collapses a fully empty range', async () => {
  vi.mocked(authFilesApi.list).mockResolvedValueOnce({ files: [] });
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
