import { createRef } from 'react';
import type { ConfigPanelHandle } from '@/components/config/panelHandle';
import { useConfigStore, useNotificationStore } from '@/stores';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { RequestBodyAuditCard } from '@/components/config/RequestBodyAuditCard';
import { RequestBodyReleaseCard } from '@/components/config/RequestBodyReleaseCard';
import { configApi } from '@/services/api';

const translate = vi.fn((key: string) => key);

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>();
  return {
    ...actual,
    useTranslation: () => ({ t: translate }),
  };
});

describe('request body disclosures', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('config-management:request-body-release-expanded', 'true');
    vi.spyOn(configApi, 'getRequestBodyRelease').mockResolvedValue({
      enable: false,
      logOnly: false,
      afterSeconds: 0,
      minBodyBytes: 0,
    });
  });

  async function editRelease() {
    const ref = createRef<ConfigPanelHandle>();
    const view = render(<RequestBodyReleaseCard ref={ref} embedded />);
    const field = await screen.findByLabelText<HTMLInputElement>(
      'config_management.request_body_release.after_seconds'
    );
    await waitFor(() => expect(field.disabled).toBe(false));
    fireEvent.change(field, { target: { value: '30' } });
    return { ref, field, view };
  }

  test('opens a searched field without overriding a collapsed preference', async () => {
    const key = 'config-management:request-body-release-expanded';
    localStorage.setItem(key, 'false');
    const target = 'request-body-release-after-seconds';
    const view = render(<RequestBodyReleaseCard embedded focusTarget={target} />);
    await waitFor(() => expect(document.activeElement?.id).toBe(target));
    expect(localStorage.getItem(key)).toBe('false');
    const button = screen.getByRole('button', {
      name: /config_management.request_body_release.title/,
    });
    fireEvent.click(button);
    view.rerender(<RequestBodyReleaseCard embedded focusTarget={target} />);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  test('keeps disclosure functional when preference storage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    render(<RequestBodyReleaseCard embedded />);
    const button = screen.getByRole('button', {
      name: /config_management.request_body_release.title/,
    });
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    await waitFor(() =>
      expect(
        (document.getElementById('request-body-release-after-seconds') as HTMLInputElement).disabled
      ).toBe(false)
    );
  });

  test('ignores background reloads of a dirty card until explicit discard', async () => {
    const { ref, field } = await editRelease();
    await act(async () => ref.current!.reload());
    expect(field.value).toBe('30');
    await act(async () => ref.current!.reload('discard'));
    expect(field.value).toBe('0');
  });

  test('writes once and cancels pending work on unmount without touching the shared cache', async () => {
    const clear = vi.spyOn(useConfigStore.getState(), 'clearCache');
    const fetch = vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockResolvedValue({});
    const notify = vi.spyOn(useNotificationStore.getState(), 'showNotification');
    let complete!: () => void;
    const deferred = new Promise<void>((resolve) => {
      complete = resolve;
    });
    const write = vi
      .spyOn(configApi, 'updateRequestBodyRelease')
      .mockImplementation(async (config) => {
        await deferred;
        return config;
      });
    const { ref, view } = await editRelease();
    const submit = ref.current!.save;
    let requests!: Promise<boolean>[];
    act(() => {
      requests = [submit(), submit()];
    });
    view.unmount();
    complete();
    const results = await Promise.all(requests);
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0][2]?.aborted).toBe(true);
    expect(results).toEqual([false, false]);
    expect(clear).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  test('keeps acknowledged changes when only the readback failed', async () => {
    const write = vi.spyOn(configApi, 'updateRequestBodyRelease').mockResolvedValue(null);
    const fetch = vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockResolvedValue({});
    const notify = vi.spyOn(useNotificationStore.getState(), 'showNotification');
    const { ref, field } = await editRelease();
    await act(async () => {
      expect(await ref.current!.save()).toBe(true);
    });
    expect(write).toHaveBeenCalledOnce();
    expect(field.value).toBe('30');
    expect(fetch).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('config_management.panel_saved_refresh_failed', 'warning');
    await act(async () => ref.current!.reset());
    expect(field.value).toBe('30');
  });

  test('keeps a modified request-body panel expanded', async () => {
    render(<RequestBodyReleaseCard embedded />);

    const afterSeconds = await screen.findByLabelText(
      'config_management.request_body_release.after_seconds'
    );
    fireEvent.change(afterSeconds, { target: { value: '30' } });

    const disclosure = screen.getByRole('button', {
      name: /config_management.request_body_release.title/,
    });
    await waitFor(() => expect(disclosure.getAttribute('aria-expanded')).toBe('true'));
    fireEvent.click(disclosure);
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
  });

  test('keeps a modified audit panel expanded', async () => {
    localStorage.setItem('config-management:request-body-audit-expanded', 'true');
    vi.spyOn(configApi, 'getRequestBodyAudit').mockResolvedValue({
      enable: false,
      keywords: [],
      keywordsBase64: [],
      caseSensitive: false,
      maxBodyBytes: 0,
      rejectOversize: false,
      error: { statusCode: 400, message: '', type: '', code: '' },
    });
    render(<RequestBodyAuditCard embedded />);

    const maxBodyBytes = await screen.findByLabelText(
      'config_management.request_body_audit.max_body_bytes'
    );
    fireEvent.change(maxBodyBytes, { target: { value: '1024' } });

    const disclosure = screen.getByRole('button', {
      name: /config_management.request_body_audit.title/,
    });
    await waitFor(() => expect(disclosure.getAttribute('aria-expanded')).toBe('true'));
    fireEvent.click(disclosure);
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
  });
});
