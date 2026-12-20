import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { CodexAnalyticsPage } from '@/pages/CodexAnalyticsPage';
import { authFilesApi, fetchCodexAnalytics } from '@/services/api';
import type {
  AuthFilesResponse,
  CodexAnalyticsSeriesDataset,
  CodexAnalyticsViewModel,
} from '@/types';

const session = vi.hoisted(() => ({
  connectionGeneration: 1,
  connectionStatus: 'connected',
  resolvedTheme: 'light',
}));
vi.mock('@/stores', () => {
  const select = (selector: (state: typeof session) => unknown) => selector(session);
  return { useAuthStore: select, useThemeStore: select };
});
vi.mock('@/services/api', () => ({
  authFilesApi: { listPaged: vi.fn() },
  fetchCodexAnalytics: vi.fn(),
}));
vi.mock('react-i18next', async (importOriginal) => {
  const t = (key: string) => key;
  return {
    ...(await importOriginal<typeof import('react-i18next')>()),
    useTranslation: () => ({ t }),
  };
});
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

const series = (key: string, label = key): CodexAnalyticsSeriesDataset => ({
  key,
  label,
  values: [1],
  total: 1,
  color: '#446688',
});
const report = (startDate: string, endDate: string): CodexAnalyticsViewModel => ({
  startDate,
  endDate,
  labels: [startDate],
  totals: {
    credits: 25,
    users: 1,
    threads: 1,
    turns: 3,
    cachedTextInputTokens: 2,
    uncachedTextInputTokens: 3,
    textOutputTokens: 4,
    textTotalTokens: 9,
  },
  clientCreditSeries: [series('shared', 'Editor'), series('other', 'Terminal')],
  clientTokenSeries: [series('shared', 'Editor tokens'), series('other', 'Terminal tokens')],
  clientThreadSeries: [series('new', 'New threads')],
  clientTurnSeries: [],
  surfacePercentSeries: [],
  modelTurnSeries: [series('model-one'), series('model-two')],
  modelThreadSeries: [],
  modelPercentSeries: [],
  modelActualCreditSeries: [],
  tokenBreakdownSeries: [series('text_output_tokens')],
  clientSeries: [],
  surfaceSeries: [],
  modelCreditSeries: [series('legacy credits')],
  skillInvocationSeries: [series('skill-A'), series('skill-B')],
  pluginInvocationSeries: [],
});
const primary = { name: 'primary.json', provider: 'codex', auth_index: 'first' };
const linked = { name: 'linked.json', provider: 'codex', auth_index: 'linked' };
const list = vi.mocked(authFilesApi.listPaged);
const fetchReport = vi.mocked(fetchCodexAnalytics);
const page = (search = '') => (
  <MemoryRouter initialEntries={['/quota/codex-analytics' + search]}>
    <CodexAnalyticsPage />
  </MemoryRouter>
);
const key = (value: string) => `codex_analytics.${value}`;
const image = (value: string) => screen.getByRole('img', { name: key(value) });
const button = (name: string) => screen.getByRole('button', { name });
const selectMetric = (chart: string, metric: string) => {
  const group = within(screen.getByRole('group', { name: key(chart + '_metric_label') }));
  fireEvent.click(group.getByRole('button', { name: key('metric_' + metric) }));
};

beforeEach(() => {
  vi.resetAllMocks();
  session.connectionGeneration = 1;
  localStorage.clear();
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  list.mockResolvedValue({ files: [primary, linked] });
  fetchReport.mockImplementation(async ({ startDate, endDate }) => report(startDate, endDate));
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('keeps applicable legend selections across date changes and drops only a missing series', async () => {
  render(page());
  await screen.findByRole('img', { name: key('surface_usage') });
  fireEvent.click(button('Editor'));
  fireEvent.click(button('skill-B'));
  fireEvent.click(button(key('surface_usage') + ' · common.info'));
  selectMetric('surface', 'tokens');
  expect(image('surface_usage').textContent).toBe('Editor tokens');
  expect(button(key('surface_usage') + ' · common.info').getAttribute('aria-expanded')).toBe(
    'true'
  );

  let finish!: (data: CodexAnalyticsViewModel) => void;
  fetchReport.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  fireEvent.click(button(key('range_7d')));
  expect(screen.queryByRole('img')).toBeNull();
  const { startDate, endDate } = fetchReport.mock.calls[1][0];
  await act(async () => finish(report(startDate, endDate)));
  expect(image('surface_usage').textContent).toBe('Editor tokens');
  expect(image('skills_used').textContent).toBe('skill-B');
  expect(button(key('surface_usage') + ' · common.info').getAttribute('aria-expanded')).toBe(
    'false'
  );
  selectMetric('surface', 'threads');
  expect(image('surface_usage').textContent).toBe('New threads');
  selectMetric('surface', 'credits');
  expect(image('surface_usage').textContent).toBe('Editor,Terminal');
  expect(image('skills_used').textContent).toBe('skill-B');
  expect(fetchReport).toHaveBeenCalledTimes(2);
});

it('shares the refresh lock with the header and keeps the current report after a failed retry', async () => {
  const view = render(page());
  await screen.findByRole('img', { name: key('surface_usage') });
  let reject!: (error: Error) => void;
  fetchReport.mockReturnValueOnce(
    new Promise((_, fail) => {
      reject = fail;
    })
  );
  fireEvent.click(button(key('refresh')));
  expect(button(key('refresh')).hasAttribute('disabled')).toBe(true);
  expect(image('surface_usage').closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true');
  await act(async () => triggerHeaderRefresh());
  expect(fetchReport).toHaveBeenCalledTimes(2);
  await act(async () => reject(new Error('temporary failure')));
  expect(screen.getByRole('alert').textContent).toContain('temporary failure');
  expect(image('surface_usage').closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('false');
  expect(screen.getByText(key('last_updated'))).toBeTruthy();
  view.unmount();
  await triggerHeaderRefresh();
  expect(fetchReport).toHaveBeenCalledTimes(2);
});

it('aborts the previous file lookup on a generation change and resolves the camel-case deep link', async () => {
  let finish!: (value: AuthFilesResponse) => void;
  list.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const view = render(page('?authIndex=linked'));
  const signal = list.mock.calls[0][2];
  session.connectionGeneration += 1;
  view.rerender(page('?authIndex=linked'));
  expect(signal?.aborted).toBe(true);
  await screen.findByRole('img', { name: key('surface_usage') });
  await act(async () => finish({ files: [primary] }));
  expect(fetchReport).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ authIndex: 'linked' })
  );
  expect(localStorage.getItem('cli-proxy-codex-analytics-auth-v1')).toBe('linked');
  expect(list).toHaveBeenCalledTimes(2);
});

it('restores valid metric preferences and ignores unsupported model metrics without extra requests', async () => {
  const surfaceKey = 'cli-proxy-codex-analytics-surface-metric-v1';
  const modelKey = 'cli-proxy-codex-analytics-model-metric-v1';
  localStorage.setItem(surfaceKey, 'tokens');
  localStorage.setItem(modelKey, 'tokens');
  render(page());
  await screen.findByRole('img', { name: key('surface_usage') });
  expect(image('surface_usage').textContent).toBe('Editor tokens,Terminal tokens');
  expect(image('model_usage').textContent).toBe('model-one,model-two');
  expect(localStorage.getItem(modelKey)).toBe('turns');
  selectMetric('model', 'credits');
  expect(screen.getByText(key('model_actual_credits_empty'))).toBeTruthy();
  expect(screen.getByText(key('no_plugin_data'))).toBeTruthy();
  expect(screen.queryByText('legacy credits')).toBeNull();
  expect(localStorage.getItem(modelKey)).toBe('credits');
  expect(fetchReport).toHaveBeenCalledTimes(1);
  expect(list).toHaveBeenCalledTimes(1);
});
