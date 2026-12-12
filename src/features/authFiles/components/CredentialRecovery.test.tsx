import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CredentialRecovery } from './CredentialRecovery';

const api = vi.hoisted(() => ({
  captureConnection: () => ({ apiBase: 'fixture' }),
  postAtConnection: vi.fn(),
}));
vi.mock('@/services/api/client', () => ({ apiClient: api }));
vi.mock('@/services/api/authFiles', () => ({
  authFilesApi: { getModelsForAuthFile: async () => [{ id: 'text' }, { id: 'image-model' }] },
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/components/ui/Modal', () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/ui/Select', () => ({
  Select: ({
    options,
    onChange,
  }: {
    options: { value: string }[];
    onChange: (v: string) => void;
  }) => (
    <div>
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)}>
          {o.value}
        </button>
      ))}
    </div>
  ),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('submits a pinned verification only for the selected text model', async () => {
  const reload = vi.fn(async () => {});
  api.postAtConnection.mockResolvedValue({ verified: true, recovered: true });
  render(<CredentialRecovery disabled={false} names={['one']} reload={reload} />);
  fireEvent.click(screen.getByText('credential_recovery.title'));
  fireEvent.click(await screen.findByText('text'));
  expect(screen.queryByText('image-model')).toBeNull();
  fireEvent.click(screen.getByText('credential_recovery.verify'));
  expect(await screen.findByText('credential_recovery.recovered')).toBeTruthy();
  expect(api.postAtConnection.mock.calls[0].slice(1, 3)).toEqual([
    '/auth-files/verify',
    { name: 'one', model: 'text' },
  ]);
  expect(reload).toHaveBeenCalledOnce();
});
it('reports partial refresh success for the selected batch', async () => {
  api.postAtConnection.mockResolvedValue({
    results: [
      { name: 'one', ok: true, code: 'refreshed' },
      { name: 'two', ok: false, code: 'disabled' },
    ],
  });
  const reload = vi.fn(async () => {});
  render(<CredentialRecovery disabled={false} names={['one', 'two']} reload={reload} />);
  fireEvent.click(screen.getByText('credential_recovery.title'));
  expect(screen.queryByText('credential_recovery.verify')).toBeNull();
  fireEvent.click(screen.getByText('credential_recovery.refresh'));
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(screen.getByText(/two.*disabled/)).toBeTruthy();
  expect(api.postAtConnection.mock.calls[0].slice(1, 3)).toEqual([
    '/auth-files/refresh',
    { names: ['one', 'two'] },
  ]);
});
