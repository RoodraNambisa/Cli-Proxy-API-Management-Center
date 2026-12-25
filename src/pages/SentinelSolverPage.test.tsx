import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SentinelSolverPage } from './SentinelSolverPage';
import type { SentinelSolverSnapshot, SentinelSolverConfig } from '@/types/sentinelCompute';

const api = vi.hoisted(() => ({ getSentinelSolver: vi.fn(), patchSentinelSolver: vi.fn() }));
vi.mock('@/services/api', () => ({ chatGptWebApi: api }));
vi.mock('@/stores', () => ({
  useAuthStore: (select: (state: { apiBase: string }) => unknown) =>
    select({ apiBase: 'https://proxy.example.com' }),
}));
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/features/chatgptWeb/components/SentinelCompatibilityEditor', () => ({
  SentinelCompatibilityEditor: () => null,
}));

let snapshot: SentinelSolverSnapshot;
const save = () => screen.getByRole('button', { name: 'common.save' }) as HTMLButtonElement;

describe('solver endpoint settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    snapshot = { config: { enabled: false, 'sdk-fallback-enabled': false }, status: null };
    api.getSentinelSolver.mockImplementation(async () => structuredClone(snapshot));
    api.patchSentinelSolver.mockImplementation(async (patch: SentinelSolverConfig) => {
      snapshot.config = { ...snapshot.config, ...patch };
    });
  });
  it('renders known runtime fields without leaking null or unrecognized response fields', async () => {
    const runtime = {
      enabled: false,
      draining: true,
      active: 0,
      queued: 0,
      sessions: 0,
      reserved_bytes: 0,
      go_success: 0,
      sdk_success: 0,
      failures: 0,
      rules_hash: '',
      capabilities: null,
      internal_notes: 'synthetic-private-value',
    };
    snapshot.status = {
      running: false,
      access_path: '/status-test',
      restart_required: false,
      address: '',
      runtime,
    };
    render(<SentinelSolverPage />);
    await screen.findByText('sentinel_compute.running');
    const value = (key: string) =>
      screen.getByText('sentinel_compute.' + key).nextElementSibling?.textContent;
    expect(value('running')).toBe('common.no');
    expect(value('draining')).toBe('common.yes');
    expect(value('sessions')).toBe('0');
    expect(screen.queryByText('sentinel_compute.capabilities')).toBeNull();
    expect(screen.queryByText(/synthetic-private-value|null|\[object Object\]/)).toBeNull();
    snapshot.status.runtime.capabilities = ['sample-a', 'sample-b'];
    fireEvent.click(screen.getByRole('button', { name: 'sentinel_compute.refresh' }));
    await screen.findByText('sentinel_compute.capabilities');
    expect(value('capabilities')).toContain('sample-a');
    expect(value('capabilities')).toContain('sample-b');
  });

  it('uses only the main port and saves the complete, case-sensitive path', async () => {
    render(<SentinelSolverPage />);
    const input = (await screen.findByLabelText(
      'sentinel_compute.access_path'
    )) as HTMLInputElement;
    expect(input.value).toBe('/v1/sentinel');
    expect(save().disabled).toBe(true);
    expect(screen.queryByLabelText('sentinel_compute.listen')).toBeNull();
    expect(screen.queryByLabelText('TLS')).toBeNull();
    expect(screen.queryByLabelText('sentinel_compute.tls_cert')).toBeNull();
    fireEvent.change(input, { target: { value: '/afhkajf/Sentinel' } });
    expect(screen.getByText('https://proxy.example.com/afhkajf/Sentinel')).not.toBeNull();
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(api.patchSentinelSolver).toHaveBeenCalledTimes(1));
    const patch = api.patchSentinelSolver.mock.calls[0][0];
    expect(patch['access-path']).toBe('/afhkajf/Sentinel');
    expect(patch).not.toHaveProperty('listen');
    expect(patch).not.toHaveProperty('tls');
    await waitFor(() => expect(save().disabled).toBe(true));
    fireEvent.change(input, { target: { value: '/temporary' } });
    fireEvent.click(screen.getByRole('button', { name: 'sentinel_compute.reload' }));
    await waitFor(() => expect(input.value).toBe('/afhkajf/Sentinel'));
    expect(save().disabled).toBe(true);
  });
  it.each(['/', 'relative', '/bad//path', '/a/../b', '/a/%2f', '/key?secret=x', '/trailing/'])(
    'blocks invalid path %s',
    async (path) => {
      render(<SentinelSolverPage />);
      const input = await screen.findByLabelText('sentinel_compute.access_path');
      fireEvent.change(input, { target: { value: path } });
      expect(save().disabled).toBe(true);
    }
  );
  it('still requires a solver key when sharing the port', async () => {
    render(<SentinelSolverPage />);
    const enabled = await screen.findByRole('checkbox', { name: 'sentinel_compute.enabled' });
    fireEvent.click(enabled);
    expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'sentinel_compute.add_key' }));
    fireEvent.change(screen.getByLabelText('sentinel_compute.api-key 1'), {
      target: { value: 'fixture-key' },
    });
    expect(save().disabled).toBe(false);
  });
});

it('keeps the initial draft when a status refresh occurs during the first read', async () => {
  let finish!: (v: SentinelSolverSnapshot) => void;
  const first = new Promise<SentinelSolverSnapshot>((r) => {
    finish = r;
  });
  api.getSentinelSolver
    .mockReset()
    .mockReturnValueOnce(first)
    .mockResolvedValue({ config: { enabled: false, 'sdk-fallback-enabled': false }, status: null });
  render(<SentinelSolverPage />);
  fireEvent.click(screen.getByRole('button', { name: 'sentinel_compute.refresh' }));
  await act(async () => {
    finish({
      config: { enabled: false, 'sdk-fallback-enabled': false, 'access-path': '/original' },
      status: null,
    });
    await first;
  });
  expect((screen.getByLabelText('sentinel_compute.access_path') as HTMLInputElement).value).toBe(
    '/original'
  );
});
it('cannot refresh another page after saving an abandoned form', async () => {
  api.getSentinelSolver
    .mockReset()
    .mockResolvedValue({ config: { enabled: false, 'sdk-fallback-enabled': false }, status: null });
  let finish!: () => void;
  const pending = new Promise<void>((r) => {
    finish = r;
  });
  api.patchSentinelSolver.mockReset().mockReturnValueOnce(pending);
  const view = render(<SentinelSolverPage />);
  const input = await screen.findByLabelText('sentinel_compute.access_path');
  fireEvent.change(input, { target: { value: '/temporary' } });
  fireEvent.click(save());
  expect(api.patchSentinelSolver).toHaveBeenCalledTimes(1);
  view.unmount();
  await act(async () => {
    finish();
    await pending;
  });
  expect(api.getSentinelSolver).toHaveBeenCalledTimes(1);
});

it('retries a failed initial read and keeps the saved baseline when refreshing fails', async () => {
  api.getSentinelSolver
    .mockReset()
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({
      config: { enabled: false, 'sdk-fallback-enabled': false },
      status: null,
    })
    .mockRejectedValueOnce(new Error());
  api.patchSentinelSolver.mockReset().mockResolvedValue(undefined);
  render(<SentinelSolverPage />);
  await screen.findByText('sentinel_compute.load_failed');
  fireEvent.click(screen.getByRole('button', { name: 'sentinel_compute.refresh' }));
  const input = await screen.findByLabelText('sentinel_compute.access_path');
  fireEvent.change(input, { target: { value: '/saved' } });
  fireEvent.click(save());
  await screen.findByText('sentinel_compute.saved_refresh_failed');
  expect(save().disabled).toBe(true);
  expect((input as HTMLInputElement).value).toBe('/saved');
});

it('lets a save supersede a status read, then ignores the stale failure', async () => {
  let reject!: (e: Error) => void;
  const wait = new Promise<never>((_, r) => {
    reject = r;
  });
  const settings = { config: { enabled: false, 'sdk-fallback-enabled': false }, status: null };
  api.getSentinelSolver
    .mockReset()
    .mockResolvedValueOnce(settings)
    .mockReturnValueOnce(wait)
    .mockResolvedValueOnce({
      ...settings,
      config: { enabled: false, 'sdk-fallback-enabled': false, 'access-path': '/saved' },
    });
  api.patchSentinelSolver.mockReset().mockResolvedValue(undefined);
  render(<SentinelSolverPage />);
  const input = await screen.findByLabelText('sentinel_compute.access_path');
  fireEvent.change(input, { target: { value: '/saved' } });
  fireEvent.click(screen.getByRole('button', { name: 'sentinel_compute.refresh' }));
  fireEvent.click(save());
  await screen.findByText('sentinel_compute.saved');
  expect(api.getSentinelSolver.mock.calls[1][0]?.aborted).toBe(true);
  await act(async () => {
    reject(new Error('late'));
    await wait.catch(() => {});
  });
  expect(screen.queryByText('sentinel_compute.load_failed')).toBeNull();
  expect(save().disabled).toBe(true);
});

it('restarts the initial settings read when React replays effects', async () => {
  api.getSentinelSolver.mockReset().mockResolvedValue({
    config: { enabled: false, 'access-path': '/fixture', 'sdk-fallback-enabled': false },
    status: null,
  });
  render(<SentinelSolverPage />, { reactStrictMode: true });
  expect(await screen.findByLabelText('sentinel_compute.access_path')).toHaveProperty(
    'value',
    '/fixture'
  );
  expect(api.getSentinelSolver.mock.calls[0][0].aborted).toBe(true);
  expect(save().disabled).toBe(true);
});

it('keeps the original settings version across status reads and preserves the draft on conflict', async () => {
  const settings = {
    config: { enabled: false, 'access-path': '/first', 'sdk-fallback-enabled': false },
    status: null,
  };
  api.getSentinelSolver
    .mockReset()
    .mockResolvedValueOnce({ ...settings, etag: '"initial"' })
    .mockResolvedValue({ ...settings, etag: '"new"' });
  api.patchSentinelSolver.mockReset().mockRejectedValueOnce({ status: 412 });
  render(<SentinelSolverPage />);
  const field = await screen.findByLabelText('sentinel_compute.access_path');
  fireEvent.change(field, { target: { value: '/local' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'sentinel_compute.refresh' }));
  });
  await act(async () => {
    fireEvent.click(save());
  });
  expect(api.patchSentinelSolver.mock.calls[0][1]).toBe('"initial"');
  expect(field).toHaveProperty('value', '/local');
  expect(screen.getByRole('alert').textContent).toBe('config_management.version_conflict');
  expect(screen.queryByText('sentinel_compute.invalid')).toBeNull();
  api.getSentinelSolver.mockRejectedValueOnce(new Error('status temporarily unavailable'));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'sentinel_compute.refresh' }));
  });
  expect(screen.queryByText('config_management.version_conflict')).not.toBeNull();
  expect(field).toHaveProperty('value', '/local');
  expect(save().disabled).toBe(true);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'sentinel_compute.reload' }));
  });
  expect(field).toHaveProperty('value', '/first');
  fireEvent.change(field, { target: { value: '/next' } });
  expect(save().disabled).toBe(false);
});

it('keeps a versioned save read-only when the response and the readback lose their tags', async () => {
  const settings = {
    config: { enabled: false, 'access-path': '/first', 'sdk-fallback-enabled': false },
    status: null,
  };
  api.getSentinelSolver
    .mockReset()
    .mockResolvedValueOnce({ ...settings, etag: '"initial"' })
    .mockResolvedValueOnce(settings)
    .mockResolvedValue({ ...settings, etag: '"fresh"' });
  api.patchSentinelSolver.mockReset().mockResolvedValue(undefined);
  render(<SentinelSolverPage />);
  const field = await screen.findByLabelText('sentinel_compute.access_path');
  fireEvent.change(field, { target: { value: '/new' } });
  await act(async () => {
    fireEvent.click(save());
  });
  expect(field).toHaveProperty('value', '/new');
  expect(screen.queryByText('config_management.panel_saved_refresh_failed')).not.toBeNull();
  expect(screen.queryByText('sentinel_compute.invalid')).toBeNull();
  fireEvent.change(field, { target: { value: '/again' } });
  expect(save().disabled).toBe(true);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'sentinel_compute.refresh' }));
  });
  expect(save().disabled).toBe(true);
  expect(field).toHaveProperty('value', '/again');
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'sentinel_compute.reload' }));
  });
  fireEvent.change(field, { target: { value: '/next' } });
  await act(async () => {
    fireEvent.click(save());
  });
  expect(api.patchSentinelSolver.mock.calls[1][1]).toBe('"fresh"');
});
