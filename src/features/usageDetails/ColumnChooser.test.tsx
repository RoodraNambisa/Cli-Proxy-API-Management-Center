import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configFieldsApi } from '@/services/api/configFields';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { ColumnChooser } from './ColumnChooser';
import { maxUsageDetailColumns } from '@/domain/config/usageDetailColumns';
import { allColumns, columnLabel, visibleColumns, type Column } from './columns';
import { useColumnPreferences } from './useColumnPreferences';

vi.mock('@/stores', () => ({ useUsageStatsStore: vi.fn() }));
vi.mock('@/i18n', () => ({ default: { t: (key: string) => key } }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/services/api/configFields', async (load) => ({
  ...(await load<typeof import('@/services/api/configFields')>()),
  configFieldsApi: { get: vi.fn(), put: vi.fn() },
}));

const read = vi.mocked(configFieldsApi.get);
const write = vi.mocked(configFieldsApi.put);
const snapshot = (value: string[]) => ({ value, exists: true, etag: '"fixture"' });
function configure(columns: string[], shared = true, limit?: number) {
  useConfigStore.setState({
    config: {
      raw: {
        'usage-detail-columns-supported': shared,
        'usage-detail-columns-limit': limit,
        'config-fields-supported': shared,
        'management-ui': { 'usage-detail-columns': columns },
      },
    },
  });
  read.mockResolvedValue(snapshot(columns));
}

// The page keeps its hook and preview state when the tab hides the chooser.
function Page({ active = true }) {
  const preferences = useColumnPreferences();
  const [preview, setPreview] = useState<readonly string[]>();
  const columns = visibleColumns(preview ?? preferences.saved, ['model']);
  return active ? (
    <>
      <output>{columns.join(',')}</output>
      {preferences.notice && <div role="alert">{preferences.notice}</div>}
      <ColumnChooser columns={columns} preferences={preferences} preview={setPreview} />
    </>
  ) : null;
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const toggle = (id: Column) =>
  fireEvent.click(screen.getByRole('checkbox', { name: columnLabel(id) }));
const done = async (name = 'detail_desk.done') => {
  await act(async () => {
    click(name);
  });
};
const shown = () => screen.getByRole('status').textContent;
const alert = () => screen.getByRole('alert').textContent;

beforeEach(() => {
  read.mockReset();
  write.mockReset().mockResolvedValue({ etag: '"next"' });
  useAuthStore.setState({
    isAuthenticated: true,
    connectionStatus: 'connected',
    connectionGeneration: 1,
    apiBase: 'https://fixture.invalid',
  });
  configure(['model']);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('adds and removes TPS independently of the saved timing columns', async () => {
  const saved = ['model', 'latency', 'ttft_ms', 'future_field'];
  const withTps = ['model', 'latency', 'tps', 'ttft_ms', 'future_field'];
  configure(saved);
  render(<Page />);
  expect(shown()).toBe('model,latency,ttft_ms');
  click('detail_desk.columns');
  toggle('tps');
  await done();
  expect(shown()).toBe('model,latency,tps,ttft_ms');
  read.mockResolvedValue(snapshot(withTps));
  click('detail_desk.columns');
  toggle('tps');
  await done();
  expect(shown()).toBe('model,latency,ttft_ms');
  expect(write.mock.calls.map(([, value]) => value)).toEqual([withTps, saved]);
});

it.each([true, false])(
  'saves all work mode columns with the existing preferences (shared=%s)',
  async (shared) => {
    expect(allColumns.length).toBeLessThan(maxUsageDetailColumns);
    configure(['model', 'future_field'], shared, maxUsageDetailColumns);
    const view = render(<Page />);
    expect(shown()).toBe('model');
    click('detail_desk.columns');
    click('detail_desk.all_columns');
    expect(shown()).toBe(allColumns.join(','));
    await done();
    if (shared) {
      expect(write.mock.calls.map(([, value]) => value)).toEqual([[...allColumns, 'future_field']]);
    } else {
      expect(read).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
    }
    view.unmount();
    render(<Page />);
    expect(shown()).toBe(allColumns.join(','));
  }
);

it('preserves unknown IDs on legacy servers at the column limit and allows reducing the preview', async () => {
  configure(['model', 'future_field']);
  render(<Page />);
  click('detail_desk.columns');
  click('detail_desk.all_columns');
  expect(alert()).toBe('detail_desk.columns_limit');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'detail_desk.done' }).disabled).toBe(
    true
  );
  expect(write).not.toHaveBeenCalled();
  toggle('timestamp');
  await done();
  expect(write.mock.calls.map(([, value]) => value)).toEqual([
    [...allColumns.filter((c) => c !== 'timestamp'), 'future_field'],
  ]);
});

it.each([true, false])(
  'keeps the draft and its original baseline after failure (shared=%s)',
  async (shared) => {
    configure(['model'], shared);
    render(<Page />);
    click('detail_desk.columns');
    toggle('timestamp');
    const store = vi.spyOn(Storage.prototype, 'setItem');
    if (shared) read.mockRejectedValueOnce(new Error('offline'));
    else
      store.mockImplementationOnce(() => {
        throw new Error('blocked');
      });
    await done();
    expect(alert()).toBe('detail_desk.columns_error');
    act(() => {
      if (shared) configure(['source']);
      else {
        const [key] = store.mock.calls[0];
        localStorage.setItem(key, '["source"]');
        window.dispatchEvent(new StorageEvent('storage', { key }));
      }
    });
    toggle('latency');
    expect(shown()).toBe('timestamp,model,latency');
    await done();
    expect(alert()).toBe('detail_desk.columns_conflict');
    expect(shown()).toBe('source');
    expect(write).not.toHaveBeenCalled();
    if (!shared) {
      expect(read).not.toHaveBeenCalled();
      expect(localStorage.getItem(store.mock.calls[0][0])).toBe('["source"]');
    }
  }
);

it('retains a failed outside-click draft through focus transfer and an explicit retry', async () => {
  configure(['model', 'future']);
  render(<Page />);
  click('detail_desk.columns');
  toggle('timestamp');
  write.mockRejectedValueOnce(new Error('offline'));
  await act(async () => {
    fireEvent.pointerDown(document.body);
  });
  fireEvent.focusIn(document.body);
  expect(shown()).toBe('timestamp,model');
  expect(alert()).toBe('detail_desk.columns_error');
  await done();
  const draft = ['timestamp', 'model', 'future'];
  expect(write.mock.calls.map(([, value]) => value)).toEqual([draft, draft]);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('uses the refreshed selection and its unknown IDs for the next edit', async () => {
  render(<Page />);
  click('detail_desk.columns');
  toggle('timestamp');
  read.mockResolvedValue(snapshot(['source', 'future_new']));
  await done();
  expect(write).not.toHaveBeenCalled();
  expect(alert()).toBe('detail_desk.columns_conflict');
  expect(shown()).toBe('source');
  toggle('model');
  await done();
  expect(write.mock.calls.map(([, value]) => value)).toEqual([['model', 'source', 'future_new']]);
});

it('retries a failed conflict refresh with a read only, including after closing the menu', async () => {
  render(<Page />);
  click('detail_desk.columns');
  toggle('timestamp');
  write.mockRejectedValueOnce({ status: 412 });
  read.mockResolvedValueOnce(snapshot(['model'])).mockRejectedValueOnce(new Error('offline'));
  await done();
  expect(alert()).toBe('detail_desk.columns_reload_failed');
  expect(shown()).toBe('model');
  click('common.cancel');
  click('detail_desk.columns');
  toggle('latency');
  expect(shown()).toBe('model');
  read.mockResolvedValue(snapshot(['source', 'future_new']));
  await done('usage_workspace.retry');
  expect(alert()).toBe('detail_desk.columns_conflict');
  expect(shown()).toBe('source');
  expect(write).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledTimes(3);
});

it.each(['before', 'during', 'after'])(
  'clears preview when a save fails %s tab leave',
  async (timing) => {
    let reject!: (error: Error) => void;
    read.mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      })
    );
    const view = render(<Page />, { reactStrictMode: true });
    click('detail_desk.columns');
    toggle('timestamp');
    fireEvent.pointerDown(document.body);
    if (timing === 'after') view.rerender(<Page active={false} />);
    await act(async () => {
      reject(new Error('offline'));
      if (timing === 'during') {
        await Promise.resolve();
        await Promise.resolve();
        view.rerender(<Page active={false} />);
      }
    });
    if (timing === 'before') view.rerender(<Page active={false} />);
    view.rerender(<Page />);
    expect(shown()).toBe('model');
    expect(alert()).toBe('detail_desk.columns_error');
    click('detail_desk.columns');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(write).not.toHaveBeenCalled();
  }
);

it('discards the old draft on reconnect without saving it to the new account', async () => {
  render(<Page />);
  click('detail_desk.columns');
  toggle('timestamp');
  act(() => {
    useAuthStore.setState({ connectionGeneration: 2 });
    configure(['source']);
  });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(shown()).toBe('source');
  click('detail_desk.columns');
  toggle('model');
  await done();
  expect(write.mock.calls.map(([, value]) => value)).toEqual([['model', 'source']]);
});
