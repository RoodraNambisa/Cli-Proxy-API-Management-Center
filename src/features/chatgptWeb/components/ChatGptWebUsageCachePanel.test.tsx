import { createRef, StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatGptWebApi } from '@/services/api';
import type { ChatGptWebUsageSnapshot } from '@/types';
import {
  ChatGptWebUsageCachePanel,
  type ChatGptWebUsageCachePanelHandle,
} from './ChatGptWebUsageCachePanel';

const notify = vi.hoisted(() => vi.fn());
const capabilities = vi.hoisted(() => vi.fn());
vi.mock('@/stores', () => ({
  useNotificationStore: (selector: (store: { showNotification: typeof notify }) => unknown) =>
    selector({ showNotification: notify }),
}));
vi.mock('@/services/api', () => ({
  chatGptWebApi: { getUsageCache: vi.fn(), patchUsageCache: vi.fn() },
}));
vi.mock('@/services/api/client', () => ({
  apiClient: { captureConnection: () => ({}), getAtConnection: capabilities },
}));
vi.mock('react-i18next', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

const snapshot: ChatGptWebUsageSnapshot = {
  'estimate-token-usage': true,
  'usage-cache': {
    enabled: true,
    'disk-threshold-mb': 1,
    'max-disk-size-mb': 128,
    'resource-guard-enabled': true,
    'min-available-disk-mb': 8,
    'max-filesystem-used-percent': 95,
    'orphan-retention-minutes': 60,
    path: '/fixture',
  },
  'image-usage': {
    'auto-output-quality': 'medium',
    'estimation-profile': 'by-model',
    'model-profiles': { example: 'gpt-image-2.6' },
  },
  'image-output-estimator': 'gpt-image-2.6-sheet-v1',
  stats: {
    active_memory_entries: 0,
    active_memory_bytes: 0,
    active_disk_entries: 3,
    active_disk_bytes: 64 * 1024 ** 2,
    peak_disk_bytes: 0,
    successful_calculations: 2,
    failed_discards: 0,
    capacity_rejections: 0,
    write_errors: 0,
    orphan_directory_count: 0,
    ownership_status: 'owned',
  },
  filesystem: {
    status: 'ok',
    path: '/volume',
    total_bytes: 100 * 1024 ** 2,
    used_bytes: 90 * 1024 ** 2,
    free_bytes: 10 * 1024 ** 2,
    available_bytes: 8 * 1024 ** 2,
    used_percent: 90,
  },
};
const api = vi.mocked(chatGptWebApi);
const key = (name: string) => `chatgpt_web.usage_cache.${name}`;
const input = (id: string) =>
  document.getElementById(`chatgpt-web-usage-${id}`) as HTMLInputElement;

describe('usage cache panel', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    localStorage.setItem('config-management:chatgpt-web-usage-cache-expanded', 'true');
    api.getUsageCache.mockResolvedValue(snapshot);
    capabilities.mockResolvedValue({ features: ['image_usage_profiles_v1'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('remains editable after Strict Mode replays initial effects', async () => {
    await act(async () => {
      render(
        <StrictMode>
          <ChatGptWebUsageCachePanel />
        </StrictMode>
      );
    });
    expect(input('max-disk').value).toBe('128');
    expect(input('max-disk').disabled).toBe(false);
  });

  it('never polls over an unfinished initial read', async () => {
    vi.useFakeTimers();
    let complete!: (result: ChatGptWebUsageSnapshot) => void;
    api.getUsageCache.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      })
    );
    render(<ChatGptWebUsageCachePanel />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(api.getUsageCache).toHaveBeenCalledTimes(1);
    await act(async () => complete(snapshot));
    expect(input('max-disk').disabled).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(api.getUsageCache).toHaveBeenCalledTimes(2);
  });

  it('deduplicates a write within the event, ignores a late error after A to B to A', async () => {
    const ref = createRef<ChatGptWebUsageCachePanelHandle>();
    const panel = (key: string) => (
      <ChatGptWebUsageCachePanel ref={ref} connectionGenerationKey={key} />
    );
    const view = render(panel('a'));
    await screen.findByText(key('resource_pressure'));
    fireEvent.change(input('max-disk'), { target: { value: '256' } });
    let reject!: (reason: Error) => void;
    api.patchUsageCache.mockImplementation(
      () =>
        new Promise((_, fail) => {
          reject = fail;
        })
    );
    const submit = ref.current!.save;
    let writes!: Promise<boolean>[];
    act(() => {
      writes = [submit(), submit()];
    });
    expect(api.patchUsageCache).toHaveBeenCalledOnce();
    await act(async () => view.rerender(panel('b')));
    await act(async () => view.rerender(panel('a')));
    expect(input('max-disk').disabled).toBe(false);
    expect(input('max-disk').value).toBe('256');
    await act(async () => {
      reject(new Error('stale'));
      expect(await Promise.all(writes)).toEqual([false, false]);
    });
    expect(notify).not.toHaveBeenCalled();
    await act(async () => {
      expect(await submit()).toBe(false);
    });
    expect(api.patchUsageCache).toHaveBeenCalledOnce();
    act(() => ref.current?.reset());
    expect(input('max-disk').value).toBe('128');
  });

  it('aborts a stale read on switch and keeps the last known baseline on a malformed reload', async () => {
    const ref = createRef<ChatGptWebUsageCachePanelHandle>();
    const panel = (key: string) => (
      <ChatGptWebUsageCachePanel ref={ref} connectionGenerationKey={key} />
    );
    let resolve!: (value: ChatGptWebUsageSnapshot) => void;
    api.getUsageCache.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      })
    );
    const view = render(panel('old'));
    await act(async () => {});
    const signal = api.getUsageCache.mock.calls[0][1];
    view.rerender(panel('new'));
    expect(signal?.aborted).toBe(true);
    await screen.findByText(key('resource_pressure'));
    await act(async () =>
      resolve({
        ...snapshot,
        'usage-cache': { ...snapshot['usage-cache'], 'max-disk-size-mb': 999 },
      })
    );
    api.getUsageCache.mockResolvedValueOnce({} as ChatGptWebUsageSnapshot);
    await act(async () => ref.current?.reload());
    expect(input('max-disk').value).toBe('128');
    expect(input('max-disk').disabled).toBe(false);
  });
  it('only replaces the draft approved for discard, keeping any newer edit', async () => {
    const ref = createRef<ChatGptWebUsageCachePanelHandle>();
    render(<ChatGptWebUsageCachePanel ref={ref} />);
    await screen.findByText(key('resource_pressure'));
    fireEvent.change(input('max-disk'), { target: { value: '220' } });
    let resolve!: (value: ChatGptWebUsageSnapshot) => void;
    api.getUsageCache.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      })
    );
    let pending!: Promise<void>;
    act(() => {
      pending = ref.current!.reload('discard');
    });
    fireEvent.change(input('max-disk'), { target: { value: '240' } });
    await act(async () => {
      resolve(snapshot);
      await pending;
    });
    expect(input('max-disk').value).toBe('240');
    await act(async () => ref.current!.reload('discard'));
    expect(input('max-disk').value).toBe('128');
  });

  it('uses inclusive guard limits and updates the capacity indicator from the editable disk size', async () => {
    render(<ChatGptWebUsageCachePanel />);
    await screen.findByText(key('resource_pressure'));
    const fill = screen.getByLabelText(key('disk_usage')).firstElementChild as HTMLElement;
    expect(fill.style.width).toBe('50%');
    fireEvent.change(input('max-disk'), { target: { value: '32' } });
    expect(fill.style.width).toBe('100%');
    fireEvent.change(input('min-available'), { target: { value: '7' } });
    expect(screen.queryByText(key('resource_pressure'))).toBeNull();
    fireEvent.change(input('max-used-percent'), { target: { value: '90' } });
    expect(screen.getByText(key('resource_pressure'))).toBeTruthy();
    fireEvent.click(screen.getByLabelText(key('resource_guard')));
    expect(screen.queryByText(key('resource_pressure'))).toBeNull();
    expect(input('max-used-percent').disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(key('estimate')));
    expect(input('orphan-retention').disabled).toBe(false);
    expect(input('max-disk').disabled).toBe(true);
    expect(api.getUsageCache).toHaveBeenCalledTimes(1);
  });

  it('retains profile settings, estimator and stats if reading back a saved configuration fails', async () => {
    api.getUsageCache.mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error('offline'));
    const ref = createRef<ChatGptWebUsageCachePanelHandle>();
    const onChange = vi.fn();
    const dirty = vi.fn();
    render(
      <ChatGptWebUsageCachePanel
        ref={ref}
        imageProfiles={{
          mode: 'gpt-image-2',
          overrides: {},
          legacyModel: '',
          models: ['example'],
          dirty: true,
          onChange,
        }}
        onDirtyChange={dirty}
      />
    );
    await screen.findByText(key('output_estimator_title'));
    const details = screen.getByText(/chatgpt_web.usage_profiles.aliases/).closest('details');
    fireEvent.click(screen.getByText(/chatgpt_web.usage_profiles.aliases/));
    fireEvent.change(input('path'), { target: { value: '  /updated  ' } });
    await act(async () => {
      expect(await ref.current?.save()).toBe(true);
    });
    expect(api.patchUsageCache.mock.calls[0][0]['image-usage']).toEqual({
      'auto-output-quality': 'medium',
    });
    expect(input('path').value).toBe('/updated');
    expect(screen.getByText(key('output_estimator_title'))).toBeTruthy();
    expect(screen.getByText(key('ownership_owned'))).toBeTruthy();
    expect(screen.getByText('/volume')).toBeTruthy();
    expect(notify).toHaveBeenCalledWith(key('saved_refresh_failed'), 'warning');
    expect(dirty).toHaveBeenLastCalledWith(false);
    expect(details?.open && details.isConnected).toBe(true);
    expect(capabilities).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText(key('reset')));
    expect(onChange).toHaveBeenCalledWith({
      chatgptWebImageUsageProfile: 'by-model',
      chatgptWebImageUsageModelProfiles: { example: 'gpt-image-2.6' },
    });
  });

  it('opens for a search target without persisting it and clears dirty and validation feedback on unmount', async () => {
    const dirty = vi.fn();
    const errors = vi.fn();
    const storageKey = 'config-management:chatgpt-web-usage-cache-expanded';
    localStorage.setItem(storageKey, 'false');
    const ref = createRef<ChatGptWebUsageCachePanelHandle>();
    const view = render(
      <ChatGptWebUsageCachePanel
        ref={ref}
        focusTarget="config-chatgpt-web-usage-cache-disk"
        onDirtyChange={dirty}
        onErrorCountChange={errors}
      />
    );
    await screen.findByText(key('ownership_owned'));
    expect(localStorage.getItem(storageKey)).toBe('false');
    fireEvent.change(input('threshold'), { target: { value: '129' } });
    expect(screen.getByRole('alert').textContent).toBe(key('validation_order'));
    expect(dirty).toHaveBeenLastCalledWith(true);
    expect(errors).toHaveBeenLastCalledWith(1);
    act(() => {
      expect(ref.current?.validate()).toBe(false);
    });
    expect(await ref.current?.save()).toBe(false);
    expect(api.patchUsageCache).not.toHaveBeenCalled();
    expect(localStorage.getItem(storageKey)).toBe('false');
    view.unmount();
    expect(dirty).toHaveBeenLastCalledWith(false);
    expect(errors).toHaveBeenLastCalledWith(0);
  });

  it('polls only with the disclosure open and active, and releases the timer on unmount', async () => {
    vi.useFakeTimers();
    localStorage.clear();
    const view = render(<ChatGptWebUsageCachePanel />);
    const advance = () =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
    await advance();
    expect(api.getUsageCache).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText(key('title')));
    await advance();
    expect(api.getUsageCache).toHaveBeenCalledTimes(2);
    view.rerender(<ChatGptWebUsageCachePanel active={false} />);
    await advance();
    expect(api.getUsageCache).toHaveBeenCalledTimes(2);
    view.rerender(<ChatGptWebUsageCachePanel />);
    await advance();
    expect(api.getUsageCache).toHaveBeenCalledTimes(3);
    view.unmount();
    await advance();
    expect(api.getUsageCache).toHaveBeenCalledTimes(3);
  });
});
