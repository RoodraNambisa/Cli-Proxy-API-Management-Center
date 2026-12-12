import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CodexIdentityPreview } from './CodexIdentityPreview';

const mock = vi.hoisted(() => ({ post: vi.fn(), generation: 1, supported: true }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/stores', () => ({
  useAuthStore: (select: (state: unknown) => unknown) =>
    select({ apiBase: 'fixture', connectionGeneration: mock.generation }),
}));
vi.mock('@/stores/useConfigStore', () => ({
  useConfigStore: (select: (state: unknown) => unknown) =>
    select({ config: { raw: { 'codex-identity-policy-supported': mock.supported } } }),
}));
vi.mock('@/services/api/client', () => ({
  apiClient: {
    captureConnection: () => ({ generation: mock.generation }),
    postAtConnection: mock.post,
  },
}));

const preview = (label: string) => ({
  priority: 1,
  reason: 'default',
  policy: { 'user-agent': label },
  sources: {},
  protected_fields: [],
});
const open = () => fireEvent.click(screen.getByRole('button', { name: 'codex_identity.preview' }));

describe('Codex identity preview', () => {
  beforeEach(() => {
    mock.post.mockReset();
    mock.generation = 1;
    mock.supported = true;
  });

  it('isolates the open preview by account and connection, including late failures', async () => {
    let reject!: (error: Error) => void;
    mock.post
      .mockResolvedValueOnce(preview('first'))
      .mockImplementationOnce(
        () =>
          new Promise((_, fail) => {
            reject = fail;
          })
      )
      .mockResolvedValueOnce(preview('current'));
    const view = render(<CodexIdentityPreview authIndex="a" />);
    expect(mock.post).not.toHaveBeenCalled();
    open();
    await screen.findByText('first');
    view.rerender(<CodexIdentityPreview authIndex="b" />);
    expect(screen.queryByText('first')).toBeNull();
    expect(screen.getByText('common.loading')).toBeTruthy();
    const signal = mock.post.mock.calls[1][3].signal as AbortSignal;
    mock.generation++;
    view.rerender(<CodexIdentityPreview authIndex="b" />);
    expect(signal.aborted).toBe(true);
    await screen.findByText('current');
    await act(async () => reject(new Error('old response')));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(mock.post).toHaveBeenLastCalledWith(
      { generation: 2 },
      '/auth-files/codex/identity/preview',
      { auth_index: 'b' },
      { signal: expect.any(AbortSignal) }
    );
    expect(mock.post).toHaveBeenCalledTimes(3);
  });

  it('starts fresh on reopen and stops work when support disappears', async () => {
    let finish!: (result: ReturnType<typeof preview>) => void;
    mock.post.mockRejectedValueOnce(new Error('failed to load')).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const view = render(<CodexIdentityPreview authIndex="a" />);
    open();
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    open();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('common.loading')).toBeTruthy();
    mock.supported = false;
    view.rerender(<CodexIdentityPreview authIndex="a" />);
    expect(mock.post.mock.calls[1][3].signal.aborted).toBe(true);
    await act(async () => finish(preview('discarded')));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('discarded')).toBeNull();
  });
});
