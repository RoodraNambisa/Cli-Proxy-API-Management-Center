import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SessionBindings } from './SessionBindings';

const api = vi.hoisted(() => ({
  captureConnection: () => ({ apiBase: 'fixture' }),
  getAtConnection: vi.fn(),
  postAtConnection: vi.fn(),
}));
vi.mock('@/services/api/client', () => ({ apiClient: api }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/components/ui/Modal', () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

it('filters by the selected credential, confirms and submits exactly one opaque target', async () => {
  api.getAtConnection.mockResolvedValue({
    enabled: true,
    items: [
      {
        session_id: 'opaque',
        auth_index: 'idx',
        model: 'test',
        expires_at: '2026-01-01T00:00:00Z',
      },
    ],
    total: 1,
  });
  api.postAtConnection.mockResolvedValue({ removed: 1 });
  render(<SessionBindings disabled={false} index="idx" />);
  fireEvent.click(screen.getByText('route_policy.bindings'));
  for (const [action, body] of [
    ['unbind', { session_id: 'opaque' }],
    ['all', { auth_index: 'idx' }],
  ] as const) {
    fireEvent.click(await screen.findByText('route_policy.' + action));
    fireEvent.click(screen.getByText('common.confirm'));
    await waitFor(() =>
      expect(api.postAtConnection).toHaveBeenLastCalledWith(
        { apiBase: 'fixture' },
        '/routing/session-bindings/unbind',
        body
      )
    );
    await waitFor(() => expect(screen.queryByText('common.confirm')).toBeNull());
  }
  expect(api.getAtConnection.mock.calls[0][2].params.auth_index).toBe('idx');
  expect(api.getAtConnection).toHaveBeenCalledTimes(3);
});
