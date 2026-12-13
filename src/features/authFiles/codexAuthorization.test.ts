import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/services/api/client';
import { oauthApi } from '@/services/api/oauth';
import {
  createCodexAuthorization,
  validCodexCallback,
  authorizationResult,
  type AuthorizationView,
} from './codexAuthorization';

const connection = {
  apiBase: 'https://one.invalid',
  managementKey: 'fixture',
  timeout: 1000,
  generation: 1,
  serverId: 'fixture-server',
};
const file = { name: 'demo.json', type: 'codex', codex_reauthorize_supported: true };
const options = { verify: false, verifyModel: '' };
const state = 'codex-recovery-fixture';
const redirect = 'http://localhost:1455/auth/callback';
const url =
  'https://login.invalid/authorize?state=' +
  state +
  '&redirect_uri=' +
  encodeURIComponent(redirect);
const callback = redirect + '?code=fixture-code&state=' + state;
const login = { state, url, status: 'ok' };
const saved = {
  status: 'ok',
  saved: true,
  adopted: true,
  inference_verified: false,
  renewal_verified: false,
  verification_status: 'not_requested',
};

function deferred<T>() {
  let resolve!: (result: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function attempt() {
  let view: AuthorizationView = { phase: 'idle' };
  const publish = vi.fn((next: AuthorizationView) => {
    view = next;
  });
  const refresh = vi.fn();
  const dismiss = vi.fn();
  const run = createCodexAuthorization(connection, publish, refresh, dismiss);
  return { run, refresh, dismiss, publish, view: () => view };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(apiClient, 'captureConnection').mockReturnValue(connection);
  vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue(login);
  vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({ status: 'wait' });
  vi.spyOn(apiClient, 'deleteAtConnection').mockResolvedValue({ status: 'ok', cancelled: true });
  vi.spyOn(oauthApi, 'startAuth').mockRejectedValue(
    new Error('ordinary OAuth should never be started')
  );
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('Codex recovery sessions', () => {
  it('sends a matching callback once, polls on the same connection and stops on completion', async () => {
    const a = attempt();
    await Promise.all([a.run.start(file, options), a.run.start(file, options)]);
    expect(apiClient.postAtConnection).toHaveBeenCalledOnce();
    await a.run.submit(callback.replace(state, 'another-flow'));
    expect(a.view().callback).toBe('wrong_callback');
    expect(apiClient.postAtConnection).toHaveBeenCalledOnce();
    vi.mocked(apiClient.postAtConnection).mockResolvedValue({ status: 'ok' });
    await Promise.all([a.run.submit(callback), a.run.submit(callback)]);
    await a.run.submit(callback);
    expect(apiClient.postAtConnection).toHaveBeenCalledTimes(2);
    expect(apiClient.postAtConnection).toHaveBeenLastCalledWith(connection, '/oauth-callback', {
      provider: 'codex',
      redirect_url: callback,
    });
    expect(a.view().callback).toBe('sent');
    vi.mocked(apiClient.getAtConnection).mockResolvedValueOnce(saved);
    await vi.advanceTimersByTimeAsync(9000);
    expect(apiClient.getAtConnection).toHaveBeenCalledTimes(2);
    expect(apiClient.getAtConnection).toHaveBeenLastCalledWith(connection, '/get-auth-status', {
      params: { state },
    });
    expect(a.view()).toMatchObject({
      phase: 'result',
      result: 'success',
      evidence: { saved: true, adopted: true, renewal_verified: false },
    });
    expect(a.view().url).toBeUndefined();
    expect(a.refresh).toHaveBeenCalledOnce();
    a.run.release();
    expect(apiClient.deleteAtConnection).not.toHaveBeenCalled();
    expect(oauthApi.startAuth).not.toHaveBeenCalled();
  });

  it.each([
    callback.replace('code=', 'error='),
    callback + '&state=second',
    callback + '&code=second',
    callback + '#state=other',
    callback.replace('localhost', 'example.invalid'),
    callback.replace('/auth/', '/wrong/'),
    callback.replace('fixture-code', ''),
    callback.replace('http://', 'javascript:'),
    callback.replace('localhost', 'user:pass@localhost'),
    'sample',
    ' ',
  ])('does not accept a wrong or ambiguous callback %j', (value) => {
    expect(validCodexCallback(value, state, url)).toBe(false);
  });

  it.each([
    { state: '', url },
    { url: 'javascript:alert(1)', state },
    { url: url.replace(state, 'wrong'), state },
    { url: url + '&state=other', state },
    { state, url: 'https://user:secret@login.invalid/' },
  ])('never exposes an invalid login response', async (bad) => {
    vi.mocked(apiClient.postAtConnection).mockResolvedValue(bad);
    const a = attempt();
    await a.run.start(file, options);
    expect(a.view()).toMatchObject({ phase: 'result', result: 'start_failed' });
    expect(a.view().url).toBeUndefined();
    expect(apiClient.getAtConnection).not.toHaveBeenCalled();
    expect(apiClient.deleteAtConnection).toHaveBeenCalledTimes(bad.state ? 1 : 0);
    expect(oauthApi.startAuth).not.toHaveBeenCalled();
  });

  it.each([
    [{ status: 404 }, 'legacy'],
    [{ status: 405 }, 'legacy'],
    [{ status: 404, data: { code: 'credential_not_found' } }, 'changed'],
    [{ status: 400, data: { code: 'codex_reauthorize_unsupported' } }, 'unsupported'],
    [{ status: 409, data: { code: 'credential_identity_unverifiable' } }, 'identity'],
    [{ status: 503, data: { message: 'fixture-private' } }, 'start_failed'],
  ])('reports server start failures without a generic login fallback', async (error, result) => {
    vi.mocked(apiClient.postAtConnection).mockRejectedValueOnce(error);
    const a = attempt();
    await a.run.start(file, options);
    expect(a.view().result).toBe(result);
    expect(JSON.stringify(a.view())).not.toContain('fixture-private');
    expect(oauthApi.startAuth).not.toHaveBeenCalled();
    expect(apiClient.getAtConnection).not.toHaveBeenCalled();
  });

  it('cancels a delayed start on its original connection after the dialog was closed', async () => {
    const late = deferred<typeof login>();
    vi.mocked(apiClient.postAtConnection).mockReturnValueOnce(late.promise);
    const a = attempt();
    const start = a.run.start(file, options);
    await a.run.cancel();
    a.run.release();
    vi.mocked(apiClient.captureConnection).mockReturnValue({ ...connection, generation: 2 });
    late.resolve(login);
    await start;
    expect(apiClient.deleteAtConnection).toHaveBeenCalledExactlyOnceWith(
      connection,
      '/oauth-session',
      { params: { state } }
    );
    expect(a.dismiss).toHaveBeenCalledOnce();
    expect(a.publish).toHaveBeenCalledOnce();
    expect(a.refresh).not.toHaveBeenCalled();
  });

  it.each([
    { generation: 3 },
    { apiBase: 'https://other.invalid' },
    { managementKey: 'other' },
    { serverId: 'new-instance' },
  ])('invalidates old callback and poll continuations after switching %j', async (change) => {
    const a = attempt();
    await a.run.start(file, options);
    const pending = deferred<typeof saved>();
    vi.mocked(apiClient.getAtConnection).mockReturnValueOnce(pending.promise);
    const poll = a.run.check();
    vi.mocked(apiClient.captureConnection).mockReturnValue({ ...connection, ...change });
    await a.run.submit(callback);
    pending.resolve(saved);
    await poll;
    expect(apiClient.postAtConnection).toHaveBeenCalledOnce();
    expect(apiClient.deleteAtConnection).toHaveBeenCalledExactlyOnceWith(
      connection,
      '/oauth-session',
      { params: { state } }
    );
    expect(a.dismiss).toHaveBeenCalledOnce();
    expect(a.refresh).not.toHaveBeenCalled();
    expect(a.view().phase).not.toBe('result');
  });

  it('prevents overlapping polls and ignores late callbacks and checks after cancellation', async () => {
    const a = attempt();
    await a.run.start(file, options);
    const pending = deferred<typeof saved>();
    const submitted = deferred<{ status: string }>();
    vi.mocked(apiClient.getAtConnection).mockReturnValueOnce(pending.promise);
    vi.mocked(apiClient.postAtConnection).mockReturnValueOnce(submitted.promise);
    const submission = a.run.submit(callback);
    const poll = a.run.check();
    await vi.advanceTimersByTimeAsync(30000);
    await a.run.check();
    expect(apiClient.getAtConnection).toHaveBeenCalledOnce();
    await Promise.all([a.run.cancel(), a.run.cancel()]);
    const updates = a.publish.mock.calls.length;
    submitted.resolve({ status: 'ok' });
    pending.resolve(saved);
    await Promise.all([submission, poll]);
    expect(a.publish).toHaveBeenCalledTimes(updates);
    expect(a.refresh).not.toHaveBeenCalled();
    expect(apiClient.deleteAtConnection).toHaveBeenCalledOnce();
    expect(a.dismiss).toHaveBeenCalledOnce();
  });

  it('rechecks a cancellation refused after saving and reports failed verification separately', async () => {
    const a = attempt();
    vi.mocked(apiClient.postAtConnection).mockResolvedValue({ ...login, expires_in: 3 });
    await a.run.start(file, { verify: true, verifyModel: 'text' });
    vi.mocked(apiClient.deleteAtConnection).mockResolvedValueOnce({
      status: 'ok',
      cancelled: false,
    });
    vi.mocked(apiClient.getAtConnection)
      .mockResolvedValueOnce({ ...saved, status: 'wait', verification_status: 'verifying' })
      .mockResolvedValueOnce({ ...saved, verification_status: 'failed' });
    await a.run.cancel();
    await vi.advanceTimersByTimeAsync(0);
    expect(a.view()).toMatchObject({
      phase: 'verifying',
      evidence: { saved: true, adopted: true, verification_status: 'verifying' },
    });
    expect(a.view().url).toBeUndefined();
    await vi.advanceTimersByTimeAsync(3100);
    expect(a.view()).toMatchObject({
      phase: 'result',
      result: 'verify_failed',
      evidence: { saved: true, verification_status: 'failed', renewal_verified: false },
    });
    expect(a.dismiss).not.toHaveBeenCalled();
    expect(a.refresh).toHaveBeenCalledTimes(2);
    a.run.release();
    expect(apiClient.deleteAtConnection).toHaveBeenCalledOnce();
  });

  it('refreshes once during a long verification and keeps the confirmed save on session loss', async () => {
    const a = attempt();
    await a.run.start(file, { verify: true, verifyModel: '' });
    vi.mocked(apiClient.getAtConnection)
      .mockResolvedValueOnce({ ...saved, status: 'wait', verification_status: 'verifying' })
      .mockResolvedValueOnce({ ...saved, status: 'wait', verification_status: 'verifying' })
      .mockResolvedValueOnce({ status: 'error', code: 'oauth_session_expired' });
    await a.run.check();
    await a.run.check();
    expect(a.refresh).toHaveBeenCalledOnce();
    await a.run.check();
    expect(a.view()).toMatchObject({
      phase: 'result',
      result: 'saved_unknown',
      evidence: { saved: true },
    });
    expect(a.refresh).toHaveBeenCalledTimes(2);
    expect(apiClient.deleteAtConnection).not.toHaveBeenCalled();
  });

  it('does not claim that a write failed when its outcome is uncertain', async () => {
    const a = attempt();
    await a.run.start(file, options);
    vi.mocked(apiClient.getAtConnection).mockResolvedValueOnce({
      status: 'error',
      code: 'credential_save_uncertain',
      saved: false,
      adopted: false,
    });
    await a.run.check();
    expect(a.view().result).toBe('uncertain');
    expect(a.view().evidence?.saved).toBeUndefined();
  });

  it('survives callback and cancellation transport errors and supports manual polling after a bounded retry', async () => {
    const a = attempt();
    await a.run.start(file, options);
    vi.mocked(apiClient.postAtConnection).mockRejectedValueOnce(new Error('fixture-code'));
    await a.run.submit(callback);
    expect(a.view().callback).toBe('callback_failed');
    vi.mocked(apiClient.getAtConnection).mockRejectedValue(new Error('fixture-secret'));
    vi.mocked(apiClient.deleteAtConnection).mockRejectedValueOnce(new Error('fixture-private'));
    await a.run.cancel();
    await vi.advanceTimersByTimeAsync(60000);
    expect(a.view()).toMatchObject({ phase: 'waiting', pollFailed: true, cancelFailed: true });
    expect(apiClient.getAtConnection).toHaveBeenCalledTimes(3);
    vi.mocked(apiClient.getAtConnection).mockResolvedValueOnce(saved);
    await a.run.check();
    expect(a.view().result).toBe('success');
    expect(a.refresh).toHaveBeenCalledOnce();
    expect(apiClient.postAtConnection).toHaveBeenCalledTimes(2);
  });

  it('expires only the waiting link, cancels it once and discards delayed polls', async () => {
    const a = attempt();
    vi.mocked(apiClient.postAtConnection).mockResolvedValue({ ...login, expires_in: 2 });
    await a.run.start(file, options);
    const late = deferred<typeof saved>();
    vi.mocked(apiClient.getAtConnection).mockReturnValueOnce(late.promise);
    const check = a.run.check();
    await vi.advanceTimersByTimeAsync(2100);
    late.resolve(saved);
    await check;
    expect(a.view().result).toBe('expired');
    expect(a.refresh).toHaveBeenCalledOnce();
    expect(apiClient.deleteAtConnection).toHaveBeenCalledOnce();
  });

  it.each([
    [{ status: 'ok' }, 'uncertain'],
    [{ status: 'ok', saved: true }, 'saved_unknown'],
    [{ status: 'error', code: 'credential_changed' }, 'changed'],
    [{ status: 'error', code: 'oauth_session_expired' }, 'expired'],
    [
      { status: 'error', code: 'credential_identity_mismatch', saved: false, adopted: false },
      'identity',
    ],
    [{ status: 'error', code: 'credential_save_uncertain', saved: false }, 'uncertain'],
    [
      { status: 'error', code: 'credential_not_adopted', saved: true, adopted: false },
      'not_adopted',
    ],
    [{ status: 'ok', saved: false, adopted: true, inference_verified: true }, 'failed'],
    [
      { status: 'ok', saved: true, adopted: true, verification_status: 'disabled' },
      'verify_unavailable',
    ],
    [
      { status: 'ok', saved: true, adopted: true, verification_status: 'unavailable' },
      'verify_unavailable',
    ],
    [{ status: 'ok', saved: true, adopted: true, verification_status: 'failed' }, 'verify_failed'],
    [
      { status: 'error', saved: true, adopted: true, verification_status: 'failed' },
      'verify_failed',
    ],
    [
      {
        status: 'ok',
        saved: true,
        adopted: true,
        verification_status: 'verified',
        inference_verified: true,
        renewal_verified: false,
      },
      'verified',
    ],
    [{ status: 'ok', saved: true, adopted: true, renewal_verified: true }, 'verify_unknown'],
  ] as const)('keeps the independent outcome of %j', (status, expected) => {
    expect(authorizationResult(status, true)).toBe(expected);
  });
});
