import { createRef } from 'react';
import { apiClient } from '@/services/api/client';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatGptWebSentinelPanel, type ChatGptWebSentinelPanelHandle } from './ChatGptWebSentinelPanel';
import { toCompatibilityDraft, readCompatibilityDraft } from '../sentinelCompatibility';
import type { ChatGptWebSentinelConfigPatch, ChatGptWebSentinelSnapshot } from '@/types';

const api = vi.hoisted(() => ({ getSentinel: vi.fn(), patchSentinel: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock('@/services/api', () => ({ chatGptWebApi: api }));
vi.mock('@/stores', () => ({
  useNotificationStore: (select = (state: unknown) => state) => select({ showNotification: notify }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

let current: ChatGptWebSentinelSnapshot;
const key = (name: string) => `chatgpt_web.sentinel.compatibility.${name}`;
const saveButton = () => screen.getByRole('button', { name: 'common.save' }) as HTMLButtonElement;
async function openEditor() {
  await waitFor(() =>
    expect((screen.getByLabelText(key('enabled')) as HTMLInputElement).disabled).toBe(false)
  );
  fireEvent.click(screen.getByText(key('title')));
}

describe('Sentinel compatibility panel saving', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    current = {
      'sdk-runtime-enabled': true,
      'sdk-workers': 0,
      'sdk-queue-size': 32,
      'sdk-cache-versions': 3,
      'go-vm-compatibility': readCompatibilityDraft(toCompatibilityDraft())!,
      initialized: false,
      available: true,
      go_vm_rule_count: 0,
    } as ChatGptWebSentinelSnapshot;
    api.getSentinel.mockImplementation(async () => structuredClone(current));
    api.patchSentinel.mockImplementation(async (patch: ChatGptWebSentinelConfigPatch) => {
      current = { ...current, ...patch };
    });
  });

  it('marks toggles dirty, saves only changed configuration and reloads it', async () => {
    const dirty = vi.fn();
    render(<ChatGptWebSentinelPanel onDirtyChange={dirty} />);
    await openEditor();
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(key('enabled')));
    expect(saveButton().disabled).toBe(false);
    expect(dirty).toHaveBeenLastCalledWith(true);
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(api.patchSentinel).toHaveBeenCalledWith({
        'go-vm-compatibility': { ...readCompatibilityDraft(toCompatibilityDraft()), enabled: true },
      })
    );
    await waitFor(() => expect(saveButton().disabled).toBe(true));
    expect(dirty).toHaveBeenLastCalledWith(false);
    expect((screen.getByLabelText(key('enabled')) as HTMLInputElement).checked).toBe(true);
  });

  it('saves remote mode and explicit empty scopes without resetting SDK settings', async () => {
    current.mode = 'local';
    current.remote = {
      scopes: ['images'],
      nodes: [{ name: 'one', url: 'https://solver.example.com', 'api-key': 'secret' }],
      'budget-seconds': 30,
    };
    render(<ChatGptWebSentinelPanel />);
    await openEditor();
    fireEvent.change(screen.getByLabelText('sentinel_compute.mode'), {
      target: { value: 'remote' },
    });
    fireEvent.click(screen.getByLabelText('sentinel_compute.images'));
    expect(saveButton().disabled).toBe(false);
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(api.patchSentinel).toHaveBeenCalledWith({
        mode: 'remote',
        remote: { ...current.remote, scopes: [] },
      })
    );
    await waitFor(() => expect(saveButton().disabled).toBe(true));
    expect(current['sdk-runtime-enabled']).toBe(true);
  });

  it('saves explicit empty lists when fields are deleted', async () => {
    current['go-vm-compatibility']!['writable-window-properties'] = ['__state'];
    current['go-vm-compatibility']!['environment-properties'] = [
      { path: 'window.__flag', type: 'boolean', value: false, enumerable: false },
    ];
    render(<ChatGptWebSentinelPanel />);
    await openEditor();
    fireEvent.change(screen.getByRole('textbox', { name: new RegExp(key('writable')) }), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: key('remove') }));
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(api.patchSentinel).toHaveBeenCalledWith({
        'go-vm-compatibility': readCompatibilityDraft(toCompatibilityDraft()),
      })
    );
    await waitFor(() => expect(saveButton().disabled).toBe(true));
  });

  it('keeps the draft after a rejected save and supports reset', async () => {
    api.patchSentinel.mockRejectedValue(new Error('protected property'));
    render(<ChatGptWebSentinelPanel />);
    await openEditor();
    fireEvent.click(screen.getByLabelText(key('enabled')));
    fireEvent.click(saveButton());
    await waitFor(() => expect(notify).toHaveBeenCalled());
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    expect((screen.getByLabelText(key('enabled')) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'chatgpt_web.sentinel.reset' }));
    expect(saveButton().disabled).toBe(true);
  });

  it('does not send unsupported rules to older backends', async () => {
    delete current['go-vm-compatibility'];
    render(<ChatGptWebSentinelPanel />);
    await waitFor(() =>
      expect(
        (screen.getByLabelText(/chatgpt_web.sentinel.queue_size/) as HTMLInputElement).disabled
      ).toBe(false)
    );
    fireEvent.change(screen.getByLabelText(/chatgpt_web.sentinel.queue_size/), {
      target: { value: '64' },
    });
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.patchSentinel).toHaveBeenCalledWith({ 'sdk-queue-size': 64 }));
  });

  it('loads once through the strict effect cycle', async () => {
    render(<ChatGptWebSentinelPanel />, { reactStrictMode: true });
    await openEditor();
    expect(api.getSentinel).toHaveBeenCalledTimes(1);
  });

  it('releases a stale read on reconnect and ignores a late answer for a prior connection', async () => {
    let finish!: (snapshot: ChatGptWebSentinelSnapshot) => void;
    api.getSentinel.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const view = render(<ChatGptWebSentinelPanel connectionGenerationKey="a" />);
    await waitFor(() => expect(api.getSentinel).toHaveBeenCalledTimes(1));
    view.rerender(<ChatGptWebSentinelPanel connectionGenerationKey="b" />);
    await openEditor();
    expect(api.getSentinel.mock.calls[0][1]?.aborted).toBe(true);
    await act(async () => finish({ ...current, 'sdk-queue-size': 77 }));
    expect(screen.getByDisplayValue('32')).toBeTruthy();
  });

  it('does not refresh a different server after an accepted write', async () => {
    const ref = createRef<ChatGptWebSentinelPanelHandle>();
    const view = render(<ChatGptWebSentinelPanel ref={ref} connectionGenerationKey="a" />);
    await openEditor();
    fireEvent.change(screen.getByDisplayValue('32'), { target: { value: '65' } });
    let finish!: () => void;
    api.patchSentinel.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    let saving!: Promise<boolean>;
    await act(async () => {
      saving = ref.current!.save();
    });
    view.rerender(<ChatGptWebSentinelPanel ref={ref} connectionGenerationKey="b" />);
    await act(async () => {
      finish();
      expect(await saving).toBe(false);
    });
    expect(api.patchSentinel).toHaveBeenCalledTimes(1);
    expect(api.getSentinel).toHaveBeenCalledTimes(2);
    expect(screen.getByDisplayValue('32')).toBeTruthy();
    expect(notify).not.toHaveBeenCalled();
  });

  it('refuses an edit if the API connection already changed before the next render', async () => {
    const ref = createRef<ChatGptWebSentinelPanelHandle>();
    render(<ChatGptWebSentinelPanel ref={ref} />);
    await openEditor();
    fireEvent.change(screen.getByDisplayValue('32'), { target: { value: '36' } });
    const first = apiClient.captureConnection();
    const capture = vi.spyOn(apiClient, 'captureConnection').mockReturnValue({
      ...first,
      generation: (first.generation ?? 0) + 1,
    });
    try {
      expect(await ref.current!.save()).toBe(false);
      expect(api.patchSentinel).not.toHaveBeenCalled();
    } finally {
      capture.mockRestore();
    }
  });

  it('retains edits on read failure and only replaces them after a successful reload', async () => {
    const ref = createRef<ChatGptWebSentinelPanelHandle>();
    render(<ChatGptWebSentinelPanel ref={ref} />);
    await openEditor();
    fireEvent.change(screen.getByDisplayValue('32'), { target: { value: '38' } });
    api.getSentinel.mockRejectedValueOnce(new Error('offline'));
    await act(async () => ref.current!.reload('discard'));
    expect(screen.getByDisplayValue('38')).toBeTruthy();
    await act(async () => ref.current!.reload('discard'));
    expect(screen.getByDisplayValue('32')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    expect(api.patchSentinel).not.toHaveBeenCalled();
  });
});
