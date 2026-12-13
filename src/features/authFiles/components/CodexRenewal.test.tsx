import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores';
import { copyToClipboard } from '@/utils/clipboard';
import type { AuthFileItem } from '@/types/authFile';
import { CodexRenewal } from './CodexRenewal';
import { CodexReauthorizationDialog } from './CodexReauthorizationDialog';

vi.mock('@/utils/clipboard', () => ({ copyToClipboard: vi.fn() }));

const connection = {
  apiBase: 'https://one.invalid',
  managementKey: 'fixture',
  timeout: 1000,
  generation: 10,
};
const file: AuthFileItem = {
  name: 'demo.json',
  type: 'codex',
  auth_mode: 'oauth',
  codex_reauthorize_supported: true,
  requires_sign_in: true,
  renewal_state: 'expired_sign_in_required',
};
const state = 'codex-recovery-demo';
const url = 'https://login.invalid/start?state=' + state;
const login = { status: 'ok', state, url };
const result = {
  status: 'ok',
  saved: true,
  adopted: true,
  inference_verified: false,
  renewal_verified: false,
  verification_status: 'not_requested',
};
const t = (key: string) => i18n.t('codex_renewal.' + key);
const button = (key: string) => screen.getByRole('button', { name: t(key) }) as HTMLButtonElement;
const valueFor = (key: string) => screen.getByText(t(key), { selector: 'dt' }).nextElementSibling!;
const click = (key: string) => fireEvent.click(button(key));

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.spyOn(apiClient, 'captureConnection').mockReturnValue(connection);
  vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue(login);
  vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({ status: 'wait' });
  vi.spyOn(apiClient, 'deleteAtConnection').mockResolvedValue({ status: 'ok', cancelled: true });
  vi.mocked(copyToClipboard).mockReset().mockResolvedValue(true);
});

function mountDialog(target = file) {
  const onClose = vi.fn();
  const onRefresh = vi.fn().mockResolvedValue(undefined);
  const props = { file: target, available: true, onClose, onRefresh };
  const display = render(
    <StrictMode>
      <CodexReauthorizationDialog {...props} />
    </StrictMode>
  );
  return { ...display, onClose, onRefresh, props };
}
const open = async () => {
  click('start');
  await screen.findByRole('link', { name: i18n.t('auth_login.codex_open_link') });
};

describe('Codex renewal details', () => {
  it.each([false, true])(
    'keeps the last renewal and a retry visible together (verified=%s)',
    (verified) => {
      const data: AuthFileItem = {
        ...file,
        requires_sign_in: false,
        renewal_state: 'retry_scheduled',
        recovery_stage: 'quota_blocked',
        access_token_expires_at: '2026-12-15T05:10:00.123456789Z',
        renewal_verified_at: '2026-12-11T00:00:00Z',
        last_refresh: '2026-12-12T00:00:00Z',
        next_refresh_after: '2026-12-13T02:00:00Z',
        refresh_error: {
          code: 'refresh_pre_send',
          message: 'Connection failed',
          stage: 'transport',
          http_status: 503,
        },
        adopted: true,
        inference_verified: true,
        renewal_verified: verified,
        metadata: { access_token: 'fixture-sensitive' },
      };
      render(
        <CodexRenewal file={data} actions={{ open: vi.fn(), refresh: vi.fn(), disabled: false }} />
      );
      expect(screen.queryByRole('button', { name: t('reauthorize') })).toBeNull();
      fireEvent.click(screen.getByText(t('title')));
      for (const [key, date] of [
        ['expires', '2026-12-15T05:10:00.123Z'],
        ['last_renewal', '2026-12-11T00:00:00.000Z'],
        ['last_refresh', '2026-12-12T00:00:00.000Z'],
        ['refresh_after', '2026-12-13T02:00:00.000Z'],
      ])
        expect(valueFor(key).querySelector('time')?.dateTime).toBe(date);
      expect(screen.getByText(t('retry_scheduled'))).toBeTruthy();
      expect(valueFor('stage').textContent).toBe(t('quota_blocked'));
      expect(screen.getByText('Connection failed')).toBeTruthy();
      expect(screen.getByText(/HTTP 503.*refresh_pre_send.*transport/)).toBeTruthy();
      const evidence = screen.getAllByRole('listitem');
      expect(evidence.map((item) => item.getAttribute('data-confirmed'))).toEqual([
        'true',
        'true',
        String(verified),
      ]);
      expect(document.body.innerHTML).not.toContain('fixture-sensitive');
    }
  );

  it('does not promote a legacy last_refresh time to a genuine renewal or guess missing fields', () => {
    render(
      <CodexRenewal
        file={{
          ...file,
          codex_reauthorize_supported: undefined,
          last_refresh: '2025-01-02T00:00:00Z',
          requires_sign_in: true,
          renewal_verified: false,
          access_token_expires_at: 'invalid',
          refresh_error: { http_status: 0, message: 'Bearer fixture-secret' },
        }}
        actions={{ open: vi.fn(), refresh: vi.fn(), disabled: false }}
      />
    );
    fireEvent.click(screen.getByText(t('title')));
    expect(valueFor('last_renewal').textContent).toBe(t('unknown'));
    expect(valueFor('last_refresh').querySelector('time')?.dateTime).toBe(
      '2025-01-02T00:00:00.000Z'
    );
    expect(valueFor('expires').textContent).toBe(t('unknown'));
    expect(valueFor('refresh_after').textContent).toBe(t('unknown'));
    expect(screen.getByText(t('legacy'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('reauthorize') })).toBeNull();
    expect(document.body.textContent).not.toMatch(/HTTP 0|Invalid Date|fixture-secret/);
  });

  it('offers a read-only refresh after failure and never triggers automatic renewal or inference', async () => {
    const refresh = vi
      .fn()
      .mockRejectedValueOnce(new Error('fixture-secret'))
      .mockResolvedValueOnce(undefined);
    const start = vi.fn();
    render(
      <CodexRenewal
        file={{ ...file, renewal_state: 'refresh_outcome_unknown', next_action: 'sign_in' }}
        actions={{ open: start, refresh, disabled: false }}
      />
    );
    fireEvent.click(screen.getByText(t('title')));
    expect(screen.getByText(t('unknown_hint'))).toBeTruthy();
    click('refresh');
    await screen.findByText(t('refresh_failed'));
    click('refresh');
    await waitFor(() => expect(screen.queryByText(t('refresh_failed'))).toBeNull());
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(apiClient.postAtConnection).not.toHaveBeenCalled();
    click('reauthorize');
    expect(start).toHaveBeenCalledOnce();
  });
});

describe('targeted Codex dialog', () => {
  it('waits for an explicit start, opens a safe link, handles clipboard failure and defaults to no verification', async () => {
    mountDialog();
    expect(screen.getByText(file.name)).toBeTruthy();
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(t('verify_hint'))).toBeTruthy();
    expect(apiClient.postAtConnection).not.toHaveBeenCalled();
    await open();
    expect(apiClient.postAtConnection).toHaveBeenCalledExactlyOnceWith(
      connection,
      '/auth-files/codex/reauthorize',
      { name: file.name, verify: false },
      { params: { is_webui: true } }
    );
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe(url);
    expect(link.getAttribute('rel')).toContain('noreferrer');
    vi.mocked(copyToClipboard).mockResolvedValueOnce(false);
    const copy = screen.getByRole('button', { name: i18n.t('auth_login.codex_copy_link') });
    fireEvent.click(copy);
    const manual = (await screen.findByLabelText(t('copy_failed'))) as HTMLInputElement;
    expect(manual.value).toBe(url);
    expect(manual.readOnly).toBe(true);
    fireEvent.click(copy);
    await screen.findByText(t('copy_success'));
    expect(copyToClipboard).toHaveBeenLastCalledWith(url);
    expect(screen.queryByLabelText(t('copy_failed'))).toBeNull();
  });

  it('reports saved, adopted, verification and renewal separately when the opted-in probe fails', async () => {
    const { onRefresh } = mountDialog();
    fireEvent.click(screen.getByRole('checkbox'));
    const model = screen.getByLabelText(t('model'));
    fireEvent.change(model, { target: { value: '界'.repeat(90) } });
    expect(button('start').disabled).toBe(true);
    fireEvent.change(model, { target: { value: ' fixture-text ' } });
    await open();
    expect(apiClient.postAtConnection).toHaveBeenCalledWith(
      connection,
      '/auth-files/codex/reauthorize',
      { name: file.name, verify: true, verify_model: 'fixture-text' },
      expect.anything()
    );
    vi.mocked(apiClient.getAtConnection)
      .mockResolvedValueOnce({ ...result, status: 'wait', verification_status: 'verifying' })
      .mockResolvedValueOnce({ ...result, verification_status: 'failed', renewal_verified: true });
    click('check');
    await screen.findByText(t('verifying'));
    expect(valueFor('saved').textContent).toBe(i18n.t('common.yes'));
    expect(valueFor('adoption').textContent).toBe(i18n.t('common.yes'));
    expect(valueFor('verification').textContent).toBe(t('verifying_status'));
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button', { name: t('cancel') })).toBeNull();
    click('check');
    await screen.findByText(t('verify_failed'));
    expect(valueFor('verification').textContent).toBe(t('failed_status'));
    expect(valueFor('inference').textContent).toBe(i18n.t('common.no'));
    expect(valueFor('renewal').textContent).toBe(i18n.t('common.yes'));
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(apiClient.deleteAtConnection).not.toHaveBeenCalled();
  });

  it('checks callback binding and clears it after acceptance without changing targets', async () => {
    mountDialog();
    await open();
    fireEvent.click(screen.getByText(t('callback_toggle')));
    const input = screen.getByLabelText(i18n.t('auth_login.oauth_callback_label'));
    const submit = screen.getByRole('button', { name: i18n.t('auth_login.oauth_callback_button') });
    const callback = 'http://localhost:1455/auth/callback?code=fixture-code&state=';
    fireEvent.change(input, { target: { value: callback + 'wrong' } });
    fireEvent.click(submit);
    await screen.findByText(t('wrong_callback'));
    expect(apiClient.postAtConnection).toHaveBeenCalledOnce();
    fireEvent.change(input, { target: { value: callback + state } });
    fireEvent.click(submit);
    await screen.findByText(i18n.t('auth_login.oauth_callback_success'));
    expect(apiClient.postAtConnection).toHaveBeenLastCalledWith(connection, '/oauth-callback', {
      provider: 'codex',
      redirect_url: callback + state,
    });
    expect(document.body.innerHTML).not.toContain('fixture-code');
  });

  it('does not offer a live request for a disabled credential or retarget on rerender', async () => {
    const target = { ...file, disabled: true };
    const { rerender, props } = mountDialog(target);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByText(t('verify_disabled'))).toBeTruthy();
    rerender(
      <StrictMode>
        <CodexReauthorizationDialog
          {...props}
          file={{ ...file, name: 'other.json' }}
          available={false}
        />
      </StrictMode>
    );
    expect(screen.getByText(file.name)).toBeTruthy();
    expect(screen.getByText(t('changed'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('start') })).toBeNull();
    expect(apiClient.postAtConnection).not.toHaveBeenCalled();
  });

  it('allows a failed list reload to be retried without repeating a successful login', async () => {
    const { onRefresh } = mountDialog();
    onRefresh.mockRejectedValueOnce(new Error('fixture-private'));
    await open();
    vi.mocked(apiClient.getAtConnection).mockResolvedValue(result);
    click('check');
    await screen.findByText(t('success'));
    await screen.findByText(t('refresh_failed'));
    expect(valueFor('verification').textContent).toBe(t('not_requested'));
    expect(valueFor('renewal').textContent).toBe(i18n.t('common.no'));
    click('refresh');
    await waitFor(() => expect(screen.queryByText(t('refresh_failed'))).toBeNull());
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(apiClient.postAtConnection).toHaveBeenCalledOnce();
    expect(document.body.innerHTML).not.toContain('fixture-private');
  });

  it('invalidates a stale run even when switching away and back within one render', async () => {
    const { onClose, onRefresh } = mountDialog();
    await open();
    const current = useAuthStore.getState();
    act(() => {
      useAuthStore.setState({
        apiBase: 'https://elsewhere.invalid',
        connectionGeneration: current.connectionGeneration + 1,
      });
      useAuthStore.setState({
        apiBase: current.apiBase,
        connectionGeneration: current.connectionGeneration + 2,
      });
    });
    expect(onClose).toHaveBeenCalledOnce();
    expect(apiClient.deleteAtConnection).toHaveBeenCalledExactlyOnceWith(
      connection,
      '/oauth-session',
      { params: { state } }
    );
    click('check');
    expect(apiClient.getAtConnection).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('waits for explicit cancellation, rechecks an unconfirmed result and never exposes server error payloads', async () => {
    const { onClose } = mountDialog();
    await open();
    vi.mocked(apiClient.deleteAtConnection).mockResolvedValueOnce({
      status: 'ok',
      cancelled: false,
    });
    vi.mocked(apiClient.getAtConnection).mockResolvedValueOnce({
      status: 'error',
      saved: true,
      adopted: false,
      code: 'credential_not_adopted',
      error: 'fixture-secret',
    });
    click('cancel');
    await screen.findByText(t('not_adopted'));
    expect(valueFor('saved').textContent).toBe(i18n.t('common.yes'));
    expect(valueFor('adoption').textContent).toBe(i18n.t('common.no'));
    expect(onClose).not.toHaveBeenCalled();
    expect(within(screen.getByRole('dialog')).queryByRole('link')).toBeNull();
    expect(document.body.textContent).not.toContain('fixture-secret');
  });
});
