import { createRef } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chatGptWebApi } from '@/services/api';
import type {
  ChatGptWebAccountInfoDiagnosticsSnapshot,
  ChatGptWebAccountInfoRawQuotaSnapshot,
  ChatGptWebAccountInfoSnapshot,
} from '@/types';
import {
  ChatGptWebAccountInfoPanel,
  type ChatGptWebAccountInfoPanelHandle,
} from './ChatGptWebAccountInfoPanel';

const notifications = vi.hoisted(() => ({
  showNotification: vi.fn(),
  showConfirmation: vi.fn<(options: { onConfirm: () => Promise<void> }) => void>(),
}));
vi.mock('@/stores', () => ({
  useNotificationStore: (selector: (store: typeof notifications) => unknown) =>
    selector(notifications),
}));
vi.mock('@/services/api', () => ({
  apiClient: { captureConnection: () => ({ id: 'fixture' }) },
  chatGptWebApi: {
    getAccountInfo: vi.fn(),
    patchAccountInfo: vi.fn(),
    getAccountInfoDiagnostics: vi.fn(),
    getAccountInfoRawQuotaResponses: vi.fn(),
    clearAccountInfoDiagnostics: vi.fn(),
  },
}));
vi.mock('react-i18next', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});

const snapshot: ChatGptWebAccountInfoSnapshot = {
  config: {
    'diagnostics-enabled': true,
    'raw-quota-response-enabled': true,
    'refresh-workers': 4,
    'refresh-queue-size': 256,
    'refresh-ttl-minutes': 15,
    'recovery-jitter-seconds': 30,
    'max-retries': 3,
  },
  runtime: {
    busy: 1,
    queued: 0,
    scheduled: 0,
    inflight: 1,
    refresh_count: 9,
    retry_count: 0,
    failed_count: 0,
    last_error: '',
  },
};
const diagnostics: ChatGptWebAccountInfoDiagnosticsSnapshot = {
  enabled: true,
  capacity: 10,
  unique_count: 0,
  total_count: 0,
  evicted_count: 0,
  records: [],
};
const rawQuota: ChatGptWebAccountInfoRawQuotaSnapshot = {
  enabled: true,
  capacity: 10,
  max_bytes: 500,
  total_bytes: 0,
  evicted_count: 0,
  records: [],
};
const api = vi.mocked(chatGptWebApi);
const key = (name: string) => `chatgpt_web.account_info.${name}`;

describe('account information panel', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    localStorage.setItem('config-management:chatgpt-web-account-info-expanded', 'true');
    api.getAccountInfo.mockResolvedValue(snapshot);
    api.getAccountInfoDiagnostics.mockResolvedValue(diagnostics);
    api.getAccountInfoRawQuotaResponses.mockResolvedValue(rawQuota);
  });

  it('aborts both record reads on reconnect and ignores late results after revisiting the same key', async () => {
    let finish!: (value: ChatGptWebAccountInfoDiagnosticsSnapshot) => void;
    let fail!: (error: Error) => void;
    api.getAccountInfoDiagnostics.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    api.getAccountInfoRawQuotaResponses.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      })
    );
    const view = render(<ChatGptWebAccountInfoPanel connectionGenerationKey="a" />);
    await screen.findByText('1 / 4');
    fireEvent.click(screen.getByText(key('diagnostics.title')));
    fireEvent.click(screen.getByText(key('raw_quota.title')));
    const diagnosticSignal = api.getAccountInfoDiagnostics.mock.calls[0][1];
    const quotaSignal = api.getAccountInfoRawQuotaResponses.mock.calls[0][1];
    view.rerender(<ChatGptWebAccountInfoPanel connectionGenerationKey="b" active={false} />);
    expect(diagnosticSignal?.aborted).toBe(true);
    expect(quotaSignal?.aborted).toBe(true);
    view.rerender(<ChatGptWebAccountInfoPanel connectionGenerationKey="a" />);
    await screen.findByText(key('raw_quota.empty'));
    await act(async () => {
      finish({ ...diagnostics, total_count: 7 });
      fail(new Error('stale response'));
    });
    expect(
      (screen.getByRole('button', { name: key('diagnostics.clear_button') }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(screen.getByText(key('raw_quota.empty'))).toBeTruthy();
    expect(api.getAccountInfoDiagnostics).toHaveBeenCalledTimes(2);
    expect(api.getAccountInfoRawQuotaResponses).toHaveBeenCalledTimes(2);
    expect(notifications.showNotification).not.toHaveBeenCalled();
  });

  it('keeps records through an outer collapse and cancels both outstanding reads on unmount', async () => {
    localStorage.setItem('config-management:chatgpt-web-account-info-diagnostics-expanded', 'true');
    localStorage.setItem('config-management:chatgpt-web-account-info-raw-quota-expanded', 'true');
    const view = render(<ChatGptWebAccountInfoPanel />);
    await screen.findByText(key('diagnostics.empty'));
    await screen.findByText(key('raw_quota.empty'));
    fireEvent.click(screen.getByText(key('title')));
    expect(screen.queryByText(key('diagnostics.title'))).toBeNull();
    fireEvent.click(screen.getByText(key('title')));
    expect(screen.getByText(key('diagnostics.empty'))).toBeTruthy();
    expect(screen.getByText(key('raw_quota.empty'))).toBeTruthy();
    expect(api.getAccountInfoDiagnostics).toHaveBeenCalledTimes(1);
    expect(api.getAccountInfoRawQuotaResponses).toHaveBeenCalledTimes(1);

    api.getAccountInfoDiagnostics.mockImplementationOnce(
      (_, signal) =>
        new Promise((_, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        })
    );
    api.getAccountInfoRawQuotaResponses.mockImplementationOnce(
      (_, signal) =>
        new Promise((_, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        })
    );
    for (const section of ['diagnostics', 'raw_quota']) {
      const disclosure = screen.getByText(key(`${section}.title`)).closest('section')!;
      fireEvent.click(within(disclosure).getByRole('button', { name: 'common.refresh' }));
    }
    const diagnosticSignal = api.getAccountInfoDiagnostics.mock.calls[1][1];
    const quotaSignal = api.getAccountInfoRawQuotaResponses.mock.calls[1][1];
    expect(diagnosticSignal?.aborted).toBe(false);
    expect(quotaSignal?.aborted).toBe(false);
    view.unmount();
    expect(diagnosticSignal?.aborted).toBe(true);
    expect(quotaSignal?.aborted).toBe(true);
    expect(notifications.showNotification).not.toHaveBeenCalled();
  });

  it('keeps diagnostics retryable on 501 while marking only the raw quota endpoint unsupported', async () => {
    const error = Object.assign(new Error('not implemented'), { status: 501 });
    api.getAccountInfoDiagnostics.mockRejectedValueOnce(error);
    api.getAccountInfoRawQuotaResponses.mockRejectedValueOnce(error);
    render(<ChatGptWebAccountInfoPanel />);
    await screen.findByText('1 / 4');
    fireEvent.click(screen.getByText(key('diagnostics.title')));
    fireEvent.click(screen.getByText(key('raw_quota.title')));
    expect((await screen.findByRole('alert')).textContent).toContain(
      key('diagnostics.load_failed')
    );
    expect((screen.getByLabelText(key('diagnostics.enabled')) as HTMLInputElement).disabled).toBe(
      false
    );
    expect((screen.getByLabelText(key('raw_quota.enabled')) as HTMLInputElement).disabled).toBe(
      true
    );
    expect(screen.getAllByText(key('raw_quota.unsupported'))).toHaveLength(2);
    expect(notifications.showNotification).not.toHaveBeenCalled();
  });

  it('does not clear records after the confirmation outlives its connection', async () => {
    api.getAccountInfoDiagnostics.mockResolvedValueOnce({ ...diagnostics, total_count: 1 });
    const view = render(<ChatGptWebAccountInfoPanel connectionGenerationKey="a" />);
    await screen.findByText('1 / 4');
    fireEvent.click(screen.getByText(key('diagnostics.title')));
    const clear = screen.getByRole('button', {
      name: key('diagnostics.clear_button'),
    }) as HTMLButtonElement;
    await waitFor(() => expect(clear.disabled).toBe(false));
    fireEvent.click(clear);
    const [confirmation] = notifications.showConfirmation.mock.calls[0];
    view.rerender(<ChatGptWebAccountInfoPanel connectionGenerationKey="b" />);
    await screen.findByText(key('diagnostics.empty'));
    await act(async () => confirmation.onConfirm());
    expect(api.clearAccountInfoDiagnostics).not.toHaveBeenCalled();
  });

  it('keeps just the saved fields as the new baseline when the follow-up read fails', async () => {
    api.getAccountInfo.mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error('offline'));
    api.patchAccountInfo.mockResolvedValue({});
    const ref = createRef<ChatGptWebAccountInfoPanelHandle>();
    const dirty = vi.fn();
    render(<ChatGptWebAccountInfoPanel ref={ref} onDirtyChange={dirty} />);
    await screen.findByText('1 / 4');
    const toggle = screen.getByLabelText(key('diagnostics.enabled'));
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    fireEvent.change(screen.getByDisplayValue('4'), { target: { value: '8' } });
    fireEvent.click(screen.getByLabelText(key('raw_quota.enabled')));
    await act(async () => {
      expect(await ref.current?.save()).toBe(true);
    });
    expect(api.patchAccountInfo).toHaveBeenCalledWith(
      { 'refresh-workers': 8, 'raw-quota-response-enabled': false },
      { id: 'fixture' }
    );
    expect(dirty).toHaveBeenLastCalledWith(false);
    expect(screen.getByText('1 / 8')).toBeTruthy();
    expect(notifications.showNotification).toHaveBeenCalledWith(
      key('saved_refresh_failed'),
      'warning'
    );
    expect(await ref.current?.save()).toBe(true);
    expect(api.patchAccountInfo).toHaveBeenCalledTimes(1);
    expect(api.getAccountInfo).toHaveBeenCalledTimes(2);
  });

  it('restarts an interrupted first read on returning to the same connection', async () => {
    let finish!: (snapshot: ChatGptWebAccountInfoSnapshot) => void;
    api.getAccountInfo.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const view = render(<ChatGptWebAccountInfoPanel />);
    await waitFor(() => expect(api.getAccountInfo).toHaveBeenCalledTimes(1));
    view.rerender(<ChatGptWebAccountInfoPanel active={false} />);
    expect(api.getAccountInfo.mock.calls[0][1]?.aborted).toBe(true);
    view.rerender(<ChatGptWebAccountInfoPanel />);
    await waitFor(() => expect(api.getAccountInfo).toHaveBeenCalledTimes(2));
    await act(async () =>
      finish({ ...snapshot, config: { ...snapshot.config, 'refresh-workers': 12 } })
    );
    expect(screen.getByText('1 / 4')).toBeTruthy();
  });

  it('accepts only one save before React commits the busy state', async () => {
    const ref = createRef<ChatGptWebAccountInfoPanelHandle>();
    render(<ChatGptWebAccountInfoPanel ref={ref} />);
    await screen.findByText('1 / 4');
    fireEvent.change(screen.getByDisplayValue('4'), { target: { value: '8' } });
    const save = ref.current!.save;
    await act(async () => {
      const results = await Promise.all([save(), save()]);
      expect(api.patchAccountInfo).toHaveBeenCalledTimes(1);
      expect(results).toEqual([true, false]);
    });
  });

  it('retains edits when an explicit reload has no replacement snapshot', async () => {
    const ref = createRef<ChatGptWebAccountInfoPanelHandle>();
    render(<ChatGptWebAccountInfoPanel ref={ref} />);
    await screen.findByText('1 / 4');
    fireEvent.change(screen.getByDisplayValue('4'), { target: { value: '8' } });
    api.getAccountInfo.mockRejectedValueOnce(new Error('offline'));
    await act(async () => ref.current!.reload());
    expect(screen.getByDisplayValue('8')).toBeTruthy();
  });

  it('retains changes made during a confirmed reload', async () => {
    const ref = createRef<ChatGptWebAccountInfoPanelHandle>();
    render(<ChatGptWebAccountInfoPanel ref={ref} />);
    await screen.findByText('1 / 4');
    fireEvent.change(screen.getByDisplayValue('4'), { target: { value: '8' } });
    let finish!: (snapshot: ChatGptWebAccountInfoSnapshot) => void;
    api.getAccountInfo.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    let pending!: Promise<void>;
    act(() => {
      pending = ref.current!.reload('discard');
    });
    fireEvent.change(screen.getByDisplayValue('8'), { target: { value: '12' } });
    await act(async () => {
      finish(snapshot);
      await pending;
    });
    expect(screen.getByDisplayValue('12')).toBeTruthy();
  });

  it('suppresses a late write failure after the owner unmounts', async () => {
    let fail!: (error: Error) => void;
    api.patchAccountInfo.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      })
    );
    const ref = createRef<ChatGptWebAccountInfoPanelHandle>();
    const view = render(<ChatGptWebAccountInfoPanel ref={ref} />);
    await screen.findByText('1 / 4');
    fireEvent.change(screen.getByDisplayValue('4'), { target: { value: '8' } });
    let saving!: Promise<boolean>;
    await act(async () => {
      saving = ref.current!.save();
    });
    expect(api.patchAccountInfo).toHaveBeenCalledTimes(1);
    view.unmount();
    await act(async () => {
      fail(new Error('offline'));
      expect(await saving).toBe(false);
    });
    expect(notifications.showNotification).not.toHaveBeenCalled();
  });

  it('lets a new connection save its confirmed draft while the previous write is outstanding', async () => {
    const ref = createRef<ChatGptWebAccountInfoPanelHandle>();
    const panel = (key: string) => (
      <ChatGptWebAccountInfoPanel ref={ref} connectionGenerationKey={key} />
    );
    const view = render(panel('first'));
    await screen.findByText('1 / 4');
    fireEvent.change(screen.getByDisplayValue('4'), { target: { value: '8' } });
    let finishOld!: (data: unknown) => void;
    let finishNew!: (data: unknown) => void;
    api.patchAccountInfo
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishOld = resolve;
        })
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishNew = resolve;
        })
      );
    const saveOld = ref.current!.save;
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    await act(async () => {
      first = saveOld();
    });
    await act(async () => view.rerender(panel('second')));
    const confirm = screen.getByRole('button', { name: key('confirm_draft') }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    expect(await saveOld()).toBe(false);
    await act(async () => {
      second = ref.current!.save();
    });
    expect(api.patchAccountInfo).toHaveBeenCalledTimes(2);
    await act(async () => {
      finishOld({});
      expect(await first).toBe(false);
    });
    expect((screen.getByDisplayValue('8') as HTMLInputElement).disabled).toBe(true);
    await act(async () => {
      finishNew({});
      expect(await second).toBe(true);
    });
    expect(api.getAccountInfo).toHaveBeenCalledTimes(3);
  });
});
