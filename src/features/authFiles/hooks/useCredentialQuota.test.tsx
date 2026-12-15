import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import {
  ANTIGRAVITY_CONFIG,
  CLAUDE_CONFIG,
  CODEX_CONFIG,
  KIMI_CONFIG,
  XAI_CONFIG,
} from '@/components/quota/quotaConfigs';
import { apiCallApi, authFilesApi } from '@/services/api';
import { useAuthStore, useQuotaStore } from '@/stores';
import type { AuthFileItem, CodexQuotaObservation, CodexQuotaWindow } from '@/types';
import * as observation from '@/utils/codexQuotaObservation';
import { buildXaiBillingSummary, formatShanghaiDateTime } from '@/utils/quota';
import { AuthFileQuotaSection } from '../components/AuthFileQuotaSection';
import { useCredentialQuota } from './useCredentialQuota';

const at = '2026-12-01T00:00:00Z';
const start = Date.parse(at);
const minute = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
const base: AuthFileItem = {
  name: 'fixture.json',
  provider: 'codex',
  auth_index: 'index',
  chatgpt_account_id: 'fixture',
  plan_type: 'pro',
};
const signals = {
  'x-codex-primary-window-minutes': '300',
  'x-codex-primary-used-percent': '53',
  'x-codex-primary-reset-after-seconds': '120',
};
const snapshot: CodexQuotaObservation = { source: 'http', observed_at: at, signals };
const file = { ...base, quota_observation: snapshot };
const windowData = (usedPercent: number | null, id = 'five-hour'): CodexQuotaWindow => ({
  id,
  usedPercent,
  label: 'old language',
  resetLabel: '-',
});
const activeQuota = (observedAtMs: number, ...windows: CodexQuotaWindow[]) =>
  CODEX_CONFIG.buildSuccessState({ windows, observedAtMs, planType: 'pro' });
const response = (body: object) => ({ statusCode: 200, header: {}, bodyText: '', body });
const store = useQuotaStore.getState;
const read = (item: AuthFileItem, asOf = start) =>
  renderHook(({ item, asOf }) => useCredentialQuota(item, asOf), { initialProps: { item, asOf } });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  store().clearQuotaCache();
  vi.spyOn(apiCallApi, 'request').mockRejectedValue(new Error('offline'));
  vi.spyOn(authFilesApi, 'downloadJsonObject').mockRejectedValue(new Error('offline'));
});

test('reads passive API quota without fetching or parsing again on traffic renders', async () => {
  const parse = vi.spyOn(observation, 'codexObservedQuotaWindows');
  const api: AuthFileItem = {
    ...file,
    entry_kind: 'api',
    config_ref: { kind: 'codex', id: 'api', revision: '1' },
  };
  const before = store();
  const { result, rerender } = read(api);
  const first = result.current;
  expect(first).toMatchObject([{ label: '5h', value: '47%', remaining: 47 }]);
  expect(first[0].title).toContain(i18n.t('codex_quota.primary_window'));
  expect(first[0].title).toContain('HTTP');
  expect(first[0].title).toContain(formatShanghaiDateTime(at));
  expect(first[0].title).toContain(formatShanghaiDateTime(iso(start + 2 * minute)));
  expect(first[0].stale).toBeFalsy();
  rerender({ item: api, asOf: start });
  expect(result.current).toBe(first);
  rerender({ item: api, asOf: 0 });
  expect(result.current).toEqual([]);
  rerender({ item: { ...api }, asOf: start + 2 * minute });
  expect(result.current[0]).toMatchObject({ value: '47%', stale: true });
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  expect(result.current[0].title).toContain('5 小时限额');
  expect(parse).toHaveBeenCalledTimes(1);
  expect(store()).toBe(before);
  expect(apiCallApi.request).not.toHaveBeenCalled();
  expect(authFilesApi.downloadJsonObject).not.toHaveBeenCalled();
});

test('uses the main pool clock and a separate source for each window, including true zero', () => {
  const item: AuthFileItem = {
    ...file,
    quota_observation: {
      ...snapshot,
      observed_at: iso(start + 2 * minute),
      pools: [
        { ...snapshot, id: 'codex_code_review', observed_at: iso(start + 2 * minute) },
        {
          ...snapshot,
          id: 'codex',
          source: 'websocket',
          signals: {
            ...signals,
            'x-codex-secondary-used-percent': '100',
            'x-codex-secondary-window-minutes': '10080',
          },
        },
      ],
    },
  };
  store().reconcileFiles([item]);
  const refreshed = activeQuota(
    start + minute,
    windowData(22.45),
    windowData(null, 'weekly'),
    windowData(5, 'code-review-weekly')
  );
  store().setCodexQuota({ [item.name]: refreshed });
  const { result, rerender } = read(item, start + 2 * minute);
  expect(result.current).toMatchObject([
    { label: '5h', remaining: 77.55, value: '77.55%' },
    { label: '7d', remaining: 0, value: '0%' },
  ]);
  expect(result.current[0].title).toContain(formatShanghaiDateTime(iso(start + minute)));
  expect(result.current[0].title).toContain(
    i18n.t('auth_files.quota_source_refresh', {
      defaultValue: i18n.t('codex_quota.refresh_button'),
    })
  );
  expect(result.current[0].title).not.toContain('old language');
  expect(result.current[1].title).toContain('WebSocket');
  expect(result.current[1].title).toContain(formatShanghaiDateTime(at));
  rerender({
    item: { ...file, quota_observation: { ...snapshot, observed_at: iso(start + 3 * minute) } },
    asOf: start + 3 * minute,
  });
  expect(result.current).toMatchObject([{ value: '47%' }]);
  act(() =>
    store().setCodexQuota({
      [item.name]: CODEX_CONFIG.buildResetCreditsSuccessState!(
        { credits: [], availableCount: 0, error: '' },
        refreshed
      ),
    })
  );
  expect(result.current[0].value).toBe('47%');
  expect(store().codexQuota[item.name].observedAtMs).toBe(start + minute);
});

test('compares active refresh and live quota by the observation time of each pool', () => {
  store().reconcileFiles([file]);
  store().setCodexQuota({ [file.name]: activeQuota(start + minute, windowData(10)) });
  const live = (observedAt: number): CodexQuotaObservation => ({
    source: 'http',
    observed_at: iso(start + 4 * minute),
    signals: {},
    pools: [{ id: 'codex', observed_at: iso(observedAt), source: 'websocket', signals }],
  });
  const { result, rerender } = renderHook(
    (input: CodexQuotaObservation | null) =>
      useCredentialQuota(file, start + 4 * minute, { quota_observation: input ?? undefined }),
    { initialProps: live(start) as CodexQuotaObservation | null }
  );
  expect(result.current[0].value).toBe('90%');
  rerender(live(start + 3 * minute));
  expect(result.current[0].value).toBe('47%');
  expect(result.current[0].title).toContain('WebSocket');
  rerender(null);
  expect(result.current[0].value).toBe('90%');
  expect(store().codexQuota[file.name].observedAtMs).toBe(start + minute);
});

test('a newer event advances freshness without replacing the main pool clock', () => {
  store().reconcileFiles([file]);
  store().setCodexQuota({
    [file.name]: activeQuota(start + 1000, { ...windowData(60), resetAtMs: start + 10000 }),
  });
  const { result } = renderHook(() =>
    useCredentialQuota(file, start, {
      quota_observation: {
        source: 'http',
        observed_at: iso(start + 20000),
        signals: {},
        pools: [{ id: 'codex', observed_at: at, source: 'websocket', signals }],
      },
    })
  );
  expect(result.current[0].value).toBe('47%');
  expect(result.current[0].stale).toBeFalsy();
});

test('prefers an unexpired reading and never converts stale data to a full window', () => {
  store().reconcileFiles([base]);
  store().setCodexQuota({
    [base.name]: activeQuota(start + 1000, { ...windowData(100), resetAtMs: start + minute }),
  });
  const { result, rerender } = read(file, start + minute);
  expect(result.current[0].value).toBe('47%');
  rerender({ item: file, asOf: start + 2 * minute });
  expect(result.current[0]).toMatchObject({ value: '0%', remaining: 0, stale: true });
  rerender({
    item: {
      ...base,
      quota_observation: {
        ...snapshot,
        signals: {
          'x-codex-primary-window-minutes': '10080',
          'x-codex-primary-used-percent': '0',
        },
      },
    },
    asOf: start + 7 * 86400000,
  });
  expect(result.current.find((row) => row.label === '7d')).toMatchObject({
    value: '100%',
    stale: true,
  });
});

test.each([
  { ...file, quota_observation_enabled: false },
  { ...file, quota_observation: { ...snapshot, observed_at: 'invalid' } },
  {
    ...base,
    quota_observation: {
      ...snapshot,
      signals: { ...signals, 'x-codex-active-limit': 'codex_code_review' },
    },
  },
  {
    ...base,
    quota_observation: {
      ...snapshot,
      signals: { ...signals, 'x-codex-active-limit': 'codex_bengalfox' },
    },
  },
  {
    ...base,
    quota_observation: {
      ...snapshot,
      signals: { 'x-codex-code-review-primary-used-percent': '1' },
    },
  },
  {
    ...base,
    quota_observation: {
      ...snapshot,
      signals: { ...signals, 'x-codex-primary-used-percent': '101' },
    },
  },
])('does not fabricate a main balance for unsupported passive data %#', (item) => {
  store().reconcileFiles([item]);
  store().setCodexQuota({
    [item.name]: activeQuota(
      start,
      windowData(null),
      windowData(30, 'code-review-five-hour'),
      windowData(20, 'spark-weekly-0')
    ),
  });
  expect(read(item).result.current).toEqual([]);
});

test('timestamps the active response before batch publication and excludes inferred or placeholder usage', async () => {
  vi.mocked(apiCallApi.request).mockResolvedValue(
    response({
      rate_limit: {
        allowed: false,
        primary_window: { limit_window_seconds: 604800, used_percent: 61, reset_after_seconds: 60 },
        secondary_window: { limit_window_seconds: 18000, reset_at: start / 1000 + 3600 },
      },
    })
  );
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
  const data = await CODEX_CONFIG.fetchQuota(base, i18n.t);
  clock.mockReturnValue(start + 5 * minute);
  store().bindQuotaFiles([base]);
  store().setCodexQuota({ [base.name]: CODEX_CONFIG.buildSuccessState(data) });
  const { result } = read(base, start + minute);
  expect(result.current).toMatchObject([{ label: '7d', value: '39%', stale: true }]);
  expect(result.current[0].title).toContain(formatShanghaiDateTime(at));
  expect(result.current[0].title).toContain(formatShanghaiDateTime(iso(start + minute)));
  vi.mocked(apiCallApi.request).mockResolvedValue(
    response({
      rate_limit: {
        primary_window: { used_percent: 0, limit_window_seconds: 0, reset_after_seconds: 0 },
      },
    })
  );
  const placeholder = await CODEX_CONFIG.fetchQuota(base, i18n.t);
  act(() => store().setCodexQuota({ [base.name]: CODEX_CONFIG.buildSuccessState(placeholder) }));
  expect(result.current).toEqual([]);
});

test('rejects unbound and replaced accounts, keeps other pages and invalidates old writers on reconnect', () => {
  const old = {
    ...base,
    chatgpt_account_id: undefined,
    id_token: { chatgpt_account_id: 'first' },
    credential_uid: 'uid',
  };
  const next = { ...old, id_token: { chatgpt_account_id: 'second' } };
  const other = { ...base, name: 'other.json' };
  const entry = activeQuota(start, windowData(45));
  store().setCodexQuota({ [old.name]: entry });
  const { result, rerender } = read(old);
  expect(result.current).toEqual([]);
  const isCurrent = store().bindQuotaFiles([old, other]);
  expect(store().codexQuota[old.name]).toBeUndefined();
  act(() => store().setCodexQuota({ [old.name]: entry, [other.name]: entry }));
  expect(result.current[0].remaining).toBe(55);
  for (const item of [next, { ...old, credential_uid: 'new' }, { ...old, auth_index: 'changed' }]) {
    rerender({ item, asOf: start });
    expect(result.current).toEqual([]);
  }
  act(() => {
    store().bindQuotaFiles([next]);
  });
  expect(isCurrent(old)).toBe(false);
  expect(isCurrent(other)).toBe(true);
  expect(store().codexQuota[old.name]).toBeUndefined();
  expect(store().codexQuota[other.name]).toBe(entry);
  const oldSetter = store().setCodexQuota;
  act(() =>
    useAuthStore.setState((state) => ({ connectionGeneration: state.connectionGeneration + 1 }))
  );
  act(() => {
    store().bindQuotaFiles([other]);
  });
  expect(isCurrent(other)).toBe(false);
  act(() => oldSetter({ [other.name]: entry }));
  expect(store().codexQuota).toEqual({});
});

test('single-card refresh binds its file and a late success cannot overwrite the replacement', async () => {
  let finish!: () => void;
  vi.spyOn(CODEX_CONFIG, 'fetchQuota').mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ observedAtMs: start, planType: 'pro', windows: [windowData(99)] });
      })
  );
  render(<AuthFileQuotaSection file={base} quotaType="codex" disableControls={false} />);
  fireEvent.click(screen.getByRole('button', { name: i18n.t('codex_quota.refresh_button') }));
  expect(store().identities.has(base.name)).toBe(true);
  const replacement = { ...base, auth_index: 'new-index' };
  act(() => {
    store().bindQuotaFiles([replacement]);
    store().setCodexQuota({ [base.name]: activeQuota(start, windowData(10)) });
  });
  await act(async () => finish());
  expect(read(replacement).result.current[0].value).toBe('90%');
  expect(read(base).result.current).toEqual([]);
});

test('ChatGPT Web shows counts only, with explicit staleness and reset boundary', () => {
  const web: AuthFileItem = {
    name: 'web.json',
    type: 'chatgpt_web',
    image_quota_remaining: 0,
    quota_updated_at: at,
    image_quota_reset_at: iso(start + minute),
  };
  const { result, rerender } = read(web);
  expect(result.current).toMatchObject([{ value: '0' }]);
  expect(result.current[0]).not.toHaveProperty('remaining');
  expect(result.current[0].title).toContain('ChatGPT Web');
  expect(result.current[0].stale).toBeFalsy();
  rerender({ item: web, asOf: start + minute });
  expect(result.current[0].stale).toBe(true);
  rerender({ item: { ...web, image_quota_remaining: 12, quota_stale: true }, asOf: start });
  expect(result.current[0]).toMatchObject({ value: '12', stale: true });
  for (const image_quota_remaining of [null, undefined, -1, NaN, Infinity]) {
    rerender({ item: { ...web, image_quota_remaining, quota_state: 'exhausted' }, asOf: start });
    expect(result.current).toEqual([]);
  }
});

test('Devin already reports remaining percentages and independent daily and weekly resets', () => {
  const devin = {
    name: 'devin',
    type: 'devin',
    quota_signals: {
      daily_quota_remaining_percent: '0%',
      daily_quota_reset_at: at,
      weekly_quota_remaining_percent: '63%',
      weekly_quota_reset_at: iso(start + minute),
    },
  };
  const { result } = read(devin);
  expect(result.current).toMatchObject([
    { label: '1d', remaining: 0, stale: true },
    { label: '7d', remaining: 63 },
  ]);
  expect(result.current[1].stale).toBeFalsy();
});

test('reads the other providers from successful bound entries only and excludes compatibility defaults', () => {
  const claude = { name: 'claude', type: 'claude' };
  const kimi = { name: 'kimi', type: 'kimi' };
  const xai = { name: 'xai', type: 'grok' };
  const antigravity = { name: 'groups', type: 'antigravity' };
  store().reconcileFiles([claude, kimi, xai, antigravity]);
  store().setClaudeQuota({
    claude: CLAUDE_CONFIG.buildSuccessState({
      windows: [windowData(100), windowData(0, 'seven-day'), windowData(30, 'seven-day-opus')],
    }),
  });
  store().setKimiQuota({
    kimi: KIMI_CONFIG.buildSuccessState([
      { id: 'unknown', used: 1, limit: 0 },
      { id: 'summary', labelKey: 'kimi_quota.weekly_limit', used: 2, limit: 5 },
    ]),
  });
  store().setAntigravityQuota({
    groups: ANTIGRAVITY_CONFIG.buildSuccessState(
      [0, 0.321, 1].map((remainingFraction, index) => ({
        id: 'g' + index,
        label: 'Model ' + index,
        models: [],
        remainingFraction,
      }))
    ),
  });
  store().setXaiQuota({
    xai: XAI_CONFIG.buildSuccessState(buildXaiBillingSummary({ isUnifiedBillingUser: true })!),
  });
  expect(read(claude).result.current).toMatchObject([
    { label: '5h', value: '0%' },
    { label: '7d', value: '100%' },
  ]);
  expect(read(kimi).result.current).toMatchObject([{ label: '7d', value: '60%' }]);
  expect(read(antigravity).result.current).toMatchObject([{ remaining: 0 }, { remaining: 32.1 }]);
  const { result } = read(xai);
  expect(result.current).toEqual([]);
  act(() =>
    store().setXaiQuota({
      xai: XAI_CONFIG.buildSuccessState(
        buildXaiBillingSummary({ creditUsagePercent: 0, currentPeriod: { type: 'WEEKLY' } })!
      ),
    })
  );
  expect(result.current).toMatchObject([{ label: '7d', value: '100%' }]);
  act(() => store().setXaiQuota({ xai: { ...store().xaiQuota.xai, status: 'error' } }));
  expect(result.current).toEqual([]);
});

test('exposes only real API request and token counts when there are no main percentages', () => {
  const api: AuthFileItem = {
    name: 'api:fixture',
    entry_kind: 'api',
    config_ref: { kind: 'codex', id: 'fixture', revision: '1' },
    quota_observation: {
      ...snapshot,
      signals: {
        'X-RateLimit-Remaining-Requests': '0',
        'X-RateLimit-Reset-Requests': '1m30s',
        'X-RateLimit-Remaining-Tokens': '8123',
        'X-RateLimit-Reset-Tokens': '2m',
      },
    },
  };
  const { result, rerender } = read(api, start + 90000);
  expect(result.current).toMatchObject([
    { id: 'requests', value: '0', stale: true },
    { id: 'tokens', value: '8123' },
  ]);
  expect(result.current[0].title).toContain(formatShanghaiDateTime(iso(start + 90000)));
  expect(result.current[1].stale).toBeFalsy();
  expect(result.current.every((row) => row.remaining === undefined)).toBe(true);
  rerender({
    item: {
      ...api,
      quota_observation: {
        ...snapshot,
        signals: { ...signals, ...api.quota_observation!.signals },
      },
    },
    asOf: start,
  });
  expect(result.current).toMatchObject([{ label: '5h', value: '47%' }]);
  rerender({
    item: {
      ...api,
      quota_observation: {
        ...snapshot,
        signals: {
          'x-ratelimit-remaining-tokens': 'unknown',
          'x-ratelimit-remaining-requests': '-1',
        },
      },
    },
    asOf: start,
  });
  expect(result.current).toEqual([]);
});

test('omits reset-only groups and limit-only rows but keeps reported zero and precise deadlines', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(start);
  const ag = { ...base, provider: 'antigravity', project_id: 'fixture' };
  const kimi = { ...base, name: 'kimi', provider: 'kimi' };
  const claude = { ...base, name: 'claude', provider: 'claude' };
  store().reconcileFiles([ag, kimi, claude]);
  vi.mocked(apiCallApi.request)
    .mockResolvedValueOnce(
      response({
        models: {
          'claude-sonnet-4-6': { quotaInfo: { resetTime: at } },
          'gemini-3-pro-high': { quotaInfo: { remainingFraction: 0, resetTime: at } },
        },
      })
    )
    .mockResolvedValueOnce(
      response({
        usage: { limit: 50 },
        limits: [
          {
            detail: { used: 0, limit: 20, resetIn: 90 },
            window: { duration: 300, timeUnit: 'MINUTES' },
          },
          { detail: { remaining: 0, limit: 20, reset_at: iso(start + 2 * minute) } },
        ],
      })
    )
    .mockResolvedValueOnce(response({ five_hour: { utilization: 53, resets_at: at } }))
    .mockResolvedValueOnce(response({}));
  store().setAntigravityQuota({
    [ag.name]: ANTIGRAVITY_CONFIG.buildSuccessState(
      await ANTIGRAVITY_CONFIG.fetchQuota(ag, i18n.t)
    ),
  });
  store().setKimiQuota({
    kimi: KIMI_CONFIG.buildSuccessState(await KIMI_CONFIG.fetchQuota(kimi, i18n.t)),
  });
  store().setClaudeQuota({
    claude: CLAUDE_CONFIG.buildSuccessState(await CLAUDE_CONFIG.fetchQuota(claude, i18n.t)),
  });
  expect(read(ag).result.current).toMatchObject([{ id: 'gemini-3-pro', value: '0%', stale: true }]);
  const items = read(kimi, start + 90000).result.current;
  expect(items).toMatchObject([{ label: '5h', value: '100%', stale: true }, { value: '0%' }]);
  expect(items[1].stale).toBeFalsy();
  expect(read(claude).result.current).toMatchObject([{ label: '5h', value: '47%', stale: true }]);
  expect(authFilesApi.downloadJsonObject).not.toHaveBeenCalled();
});
