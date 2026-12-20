import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  authFilesApi,
  type CodexStateOptions,
  type ModelProbeResult,
} from '@/services/api/authFiles';
import { useAuthStore } from '@/stores';
import { AuthFileModelProbe } from './AuthFileModelProbe';

vi.mock('react-i18next', async (load) => ({
  ...(await load<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const props = {
  fileName: 'test.json',
  provider: 'xai',
  models: [{ id: 'first' }, { id: 'second' }],
};
const success: ModelProbeResult = {
  name: props.fileName,
  model: 'first',
  request_path: '/fixture',
  stream: false,
  latency_ms: 25,
  success: true,
};
const options: CodexStateOptions = { credentials: [], models: [], priorities: [], plans: [] };
const button = (name: string) => screen.getByRole('button', { name: 'model_probe.' + name });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.spyOn(authFilesApi, 'getCodexStateOptions').mockResolvedValue(options);
});

it('keeps a restarted probe running when a cancelled batch resolves late', async () => {
  const old = deferred<ModelProbeResult>();
  const next = deferred<ModelProbeResult>();
  const probe = vi
    .spyOn(authFilesApi, 'probeModel')
    .mockReturnValueOnce(old.promise)
    .mockReturnValueOnce(next.promise);
  render(<AuthFileModelProbe {...props} />);
  fireEvent.click(button('test_visible'));
  fireEvent.click(button('cancel'));
  fireEvent.click(button('test first'));
  await act(async () => {
    old.resolve(success);
  });
  expect(probe).toHaveBeenCalledTimes(2);
  expect(probe.mock.calls[0][2].aborted).toBe(true);
  expect(probe.mock.calls[1][2].aborted).toBe(false);
  expect(screen.getByText('model_probe.states.running')).toBeTruthy();
  expect(screen.getByText('model_probe.states.cancelled')).toBeTruthy();
  expect(button('cancel')).toBeTruthy();
  await act(async () => {
    next.resolve({ ...success, success: false });
  });
  expect(screen.getByText('model_probe.states.failed')).toBeTruthy();
  expect(screen.queryByText('model_probe.states.success')).toBeNull();
});

it.each(['file', 'connection', 'provider'])(
  'stops the queue when the %s changes',
  async (change) => {
    const pending = deferred<ModelProbeResult>();
    const probe = vi.spyOn(authFilesApi, 'probeModel').mockReturnValue(pending.promise);
    const generation = useAuthStore.getState().connectionGeneration;
    const view = render(<AuthFileModelProbe {...props} />);
    try {
      fireEvent.click(button('test_visible'));
      if (change === 'file') view.rerender(<AuthFileModelProbe {...props} fileName="other.json" />);
      if (change === 'provider') view.rerender(<AuthFileModelProbe {...props} provider="claude" />);
      if (change === 'connection')
        act(() => useAuthStore.setState({ connectionGeneration: generation + 1 }));
      expect(probe.mock.calls[0][2].aborted).toBe(true);
      await act(async () => {
        pending.resolve(success);
      });
      expect(probe).toHaveBeenCalledOnce();
      expect(screen.getAllByText('model_probe.states.idle')).toHaveLength(2);
      expect(button('test_visible')).toHaveProperty('disabled', false);
    } finally {
      view.unmount();
      useAuthStore.setState({ connectionGeneration: generation });
    }
  }
);

it('loads options once, preserves selection through a model list refresh, and aborts the pending read on close', async () => {
  const pending = deferred<CodexStateOptions>();
  const read = vi.mocked(authFilesApi.getCodexStateOptions).mockReturnValue(pending.promise);
  const view = render(
    <StrictMode>
      <AuthFileModelProbe {...props} provider="codex" />
    </StrictMode>
  );
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  const prompt = screen.getByLabelText('model_probe.prompt');
  fireEvent.change(prompt, { target: { value: 'draft' } });
  fireEvent.click(screen.getByLabelText('model_probe.select first'));
  view.rerender(
    <StrictMode>
      <AuthFileModelProbe {...props} provider="codex" models={[...props.models, { id: 'third' }]} />
    </StrictMode>
  );
  expect(screen.getByLabelText('model_probe.prompt')).toBe(prompt);
  expect(prompt).toHaveProperty('value', 'draft');
  expect(screen.getByLabelText('model_probe.select first')).toHaveProperty('checked', true);
  expect(read).toHaveBeenCalledOnce();
  view.unmount();
  expect(read.mock.calls[0][1].aborted).toBe(true);
  await act(async () => {
    pending.resolve(options);
  });
});

it('uses one connection and one signal for a sequential batch, continuing after a failed row', async () => {
  const pending = deferred<ModelProbeResult>();
  const probe = vi
    .spyOn(authFilesApi, 'probeModel')
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ ...success, model: 'second' });
  render(<AuthFileModelProbe {...props} />);
  fireEvent.click(button('test_visible'));
  expect(probe).toHaveBeenCalledOnce();
  expect(screen.getByText('model_probe.states.queued')).toBeTruthy();
  await act(async () => {
    pending.resolve({ ...success, success: false });
  });
  expect(probe.mock.calls.map(([input]) => input.model)).toEqual(['first', 'second']);
  expect(probe.mock.calls[0][1]).toBe(probe.mock.calls[1][1]);
  expect(probe.mock.calls[0][2]).toBe(probe.mock.calls[1][2]);
  expect(screen.getByText('model_probe.states.success')).toBeTruthy();
  expect(screen.getByText('model_probe.states.failed')).toBeTruthy();
});
