import type { TFunction } from 'i18next';
import { expect, test, vi } from 'vitest';
import { apiCallApi, authFilesApi } from '@/services/api';
import { CODEX_RATE_LIMIT_RESET_CREDITS_URL } from '@/utils/quota';
import { ANTIGRAVITY_CONFIG, CODEX_CONFIG, XAI_CONFIG } from './quotaConfigs';

const t = ((key: string) => key) as TFunction;
const file = { name: 'fixture.json', auth_index: 'index' };
const result = (body: object) => ({ statusCode: 200, header: {}, body, bodyText: '' });

test('cancel during metadata lookup prevents the next proxied request', async () => {
  const controller = new AbortController();
  const download = vi.spyOn(authFilesApi, 'downloadJsonObject').mockImplementation(async () => {
    controller.abort();
    return { chatgpt_account_id: 'fixture', plan_type: 'pro' };
  });
  const request = vi.spyOn(apiCallApi, 'request').mockResolvedValue(result({}));
  await expect(CODEX_CONFIG.fetchQuota(file, t, controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(download).toHaveBeenCalledWith(file.name, controller.signal);
  expect(request).not.toHaveBeenCalled();
});

test('uses the listed project and does not try another endpoint after cancellation', async () => {
  const controller = new AbortController();
  const download = vi.spyOn(authFilesApi, 'downloadText').mockResolvedValue('{}');
  const request = vi.spyOn(apiCallApi, 'request').mockImplementation(async () => {
    controller.abort();
    return { ...result({}), statusCode: 404 };
  });
  await expect(
    ANTIGRAVITY_CONFIG.fetchQuota({ ...file, project_id: 'listed' }, t, controller.signal)
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0][0].data).toBe(JSON.stringify({ project: 'listed' }));
  expect(request.mock.calls[0][1]?.signal).toBe(controller.signal);
  expect(download).not.toHaveBeenCalled();
});

test('cancelled weekly and settings requests do not trigger a monthly fallback', async () => {
  const controller = new AbortController();
  vi.spyOn(authFilesApi, 'downloadJsonObject').mockResolvedValue({});
  const request = vi.spyOn(apiCallApi, 'request').mockImplementation(async () => {
    await Promise.resolve();
    controller.abort();
    return result({});
  });
  await expect(XAI_CONFIG.fetchQuota(file, t, controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls.every(([, options]) => options?.signal === controller.signal)).toBe(
    true
  );
});

test('a confirmed reset reuses one metadata read for the POST and both follow-up requests', async () => {
  const { signal } = new AbortController();
  const download = vi.spyOn(authFilesApi, 'downloadJsonObject').mockResolvedValue({
    chatgpt_account_id: 'fixture',
    plan_type: 'pro',
  });
  const request = vi
    .spyOn(apiCallApi, 'request')
    .mockImplementation(async ({ url }) =>
      url === CODEX_RATE_LIMIT_RESET_CREDITS_URL
        ? result({ available_count: 0, credits: [] })
        : result({ rate_limit: {} })
    );
  const data = await CODEX_CONFIG.resetQuota!(file, t, 'credit', signal);
  expect(data.resetCreditsData?.availableCount).toBe(0);
  expect(download).toHaveBeenCalledOnce();
  expect(request.mock.calls.map(([payload]) => payload.method)).toEqual(['POST', 'GET', 'GET']);
  expect(request.mock.calls.every(([, options]) => options?.signal === signal)).toBe(true);
  expect(
    request.mock.calls.find(([payload]) => payload.url === CODEX_RATE_LIMIT_RESET_CREDITS_URL)?.[1]
      ?.timeout
  ).toBe(8000);
});

test('failed usage refresh after a successful reset cannot restore the consumed credit or repeat the POST', async () => {
  const request = vi.spyOn(apiCallApi, 'request').mockImplementation(async ({ method, url }) => {
    if (method === 'POST') return result({});
    if (url === CODEX_RATE_LIMIT_RESET_CREDITS_URL)
      return result({ available_count: 0, credits: [] });
    throw new Error('usage unavailable');
  });
  const data = await CODEX_CONFIG.resetQuota!(
    { ...file, chatgpt_account_id: 'fixture', plan_type: 'pro' },
    t,
    'credit'
  );
  expect(request.mock.calls.filter(([payload]) => payload.method === 'POST')).toHaveLength(1);
  const state = CODEX_CONFIG.buildSuccessState(data, {
    status: 'success',
    windows: [],
    resetCreditsAvailableCount: 1,
    resetCredits: [{ id: 'credit', status: 'available', expiresAt: '', grantedAt: '' }],
  });
  expect(state).toMatchObject({
    status: 'error',
    error: 'usage unavailable',
    resetCreditsAvailableCount: 0,
    resetCredits: [],
  });
  expect(
    CODEX_CONFIG.buildSuccessState({ windows: [], planType: 'pro' }, state)
      .resetCreditsAvailableCount
  ).toBe(0);
});
