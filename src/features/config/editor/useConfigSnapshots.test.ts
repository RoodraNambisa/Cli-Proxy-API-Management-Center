import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { ConfigWriteVersion } from '@/services/api/configVersion';
import { readConfigDocument } from '../document/snapshot';
import { useEditorRequests } from './useEditorRequests';
import { useConfigSnapshots } from './useConfigSnapshots';
import type { DocumentSnapshot } from './documentChecks';

const store = vi.hoisted(() => ({
  showConfirmation: vi.fn(),
  clearCache: vi.fn(),
  fetchConfig: vi.fn(),
}));
vi.mock('@/stores', () => ({
  useConfigStore: { getState: () => store },
  useNotificationStore: (select: (state: typeof store) => unknown) => select(store),
}));
vi.mock('@/services/api/client', () => ({
  apiClient: {
    captureConnection: () => ({
      apiBase: 'https://example.invalid',
      managementKey: '',
      timeout: 100,
    }),
  },
}));
vi.mock('../document/snapshot', () => ({ readConfigDocument: vi.fn() }));

const read = vi.mocked(readConfigDocument);
const initial = { yaml: 'port: 80\n', tag: '"initial"' };
const saved = { yaml: 'port: 81\n', tag: '"written"' };
beforeEach(() => {
  vi.clearAllMocks();
  read.mockReset().mockResolvedValue(initial);
});

async function mount() {
  const draft = { adopt: vi.fn(), verifyDocumentTail: vi.fn() };
  const panels = { changed: [], reload: vi.fn().mockResolvedValue(undefined) };
  const setDiff = vi.fn();
  const showNotification = vi.fn();
  const hook = renderHook(() => {
    const { requests, loading } = useEditorRequests('session');
    const snapshots = useConfigSnapshots(requests, true, draft, panels, setDiff, {
      t: i18n.t,
      showNotification,
    });
    return { requests, snapshots, loading };
  });
  await waitFor(() => expect(hook.result.current.snapshots.loaded).toBe(true));
  return { ...hook, draft, panels, setDiff, showNotification };
}

it('a late reload cannot change the current baseline or discard pending edits twice', async () => {
  const { result, draft } = await mount();
  const discard = vi.fn();
  let finish!: (value: DocumentSnapshot) => void;
  read
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    )
    .mockResolvedValueOnce(saved);
  act(() => result.current.snapshots.handleReload(false, discard));
  const signal = read.mock.calls[1][1];
  await act(async () => result.current.snapshots.handleReload(false, discard));
  expect(signal.aborted).toBe(true);
  await act(async () => finish(initial));
  expect(result.current.snapshots.revision.current?.tag).toBe(saved.tag);
  expect(draft.adopt).toHaveBeenCalledTimes(2);
  expect(draft.adopt).toHaveBeenLastCalledWith(saved.yaml, false);
  expect(discard).toHaveBeenCalledOnce();
});

it('rechecks the acknowledged version without repeating panel refreshes or accepting a newer edit', async () => {
  const { result, draft, panels } = await mount();
  const { requests } = result.current;
  const version = new ConfigWriteVersion(requests.connection, saved.tag, requests.startWrite());
  read
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ...saved, tag: '"other"' });
  await act(async () => {
    expect(
      await result.current.snapshots.refreshSavedSnapshots(
        { expected: saved.yaml, previous: initial.yaml, version },
        true
      )
    ).toBe(false);
  });
  expect(result.current.snapshots.readback).toBe(true);
  await act(() => result.current.snapshots.recheck());
  expect(result.current.snapshots).toMatchObject({ readback: false, versionConflict: true });
  expect(read).toHaveBeenCalledTimes(3);
  expect(panels.reload).toHaveBeenCalledOnce();
  expect(draft.adopt).toHaveBeenCalledOnce();
  expect(store.fetchConfig).not.toHaveBeenCalled();
});

it('retiring a session cancels both channels and makes an outstanding reload confirmation inert', async () => {
  const { result, unmount, panels } = await mount();
  const { requests, snapshots } = result.current;
  const firstKey = requests.startWrite('key');
  const secondKey = requests.startWrite('key');
  expect(firstKey.aborted).toBe(false);
  const write = requests.startWrite();
  expect(firstKey.aborted).toBe(true);
  expect(secondKey.aborted).toBe(true);
  const verify = requests.startRead();
  expect(write.aborted).toBe(false);
  snapshots.handleReload(true, vi.fn());
  const confirm = store.showConfirmation.mock.calls[0][0].onConfirm;
  unmount();
  expect(write.aborted).toBe(true);
  expect(verify.aborted).toBe(true);
  await confirm();
  expect(read).toHaveBeenCalledOnce();
  expect(panels.reload).not.toHaveBeenCalled();
});

it('passes discard intent only after confirming an editor reload', async () => {
  const { result, panels } = await mount();
  const discard = vi.fn();
  act(() => result.current.snapshots.handleReload(true, discard));
  expect(panels.reload).not.toHaveBeenCalled();
  const confirmation = store.showConfirmation.mock.calls[0][0];
  await act(async () => confirmation.onConfirm());
  expect(panels.reload).toHaveBeenCalledWith([], 'discard');
  expect(discard).toHaveBeenCalledOnce();
});
