import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApiKeysCardEditor } from '@/components/config/ApiKeysCardEditor';
import { apiKeysApi } from '@/services/api/apiKeys';
import { useTrafficBatch } from '@/features/traffic/useTraffic';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (s: string) => s }),
}));
vi.mock('@/features/traffic/useTraffic', () => ({
  useTrafficBatch: vi.fn(() => ({ visible: false, items: {}, unsupported: false, stale: false })),
}));

const ids = (n: number) => Array.from({ length: n }, (_, i) => 'id-' + i);
const keys = ids(29).map((k) => 'fake-' + k);
const props = {
  value: keys.join('\n'),
  names: Object.fromEntries(keys.map((k, i) => [k, 'Example ' + i])),
  onChange: vi.fn(),
};
beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(apiKeysApi, 'getAccessSnapshot').mockResolvedValue({
    keys,
    keyIds: Object.fromEntries(keys.map((k, i) => [k, 'id-' + i])),
    groups: [{ apiKey: keys[1], providers: [], concurrencyLimit: 4, rpmLimit: 0 }],
    availablePriorities: [5],
    admissionSupported: true,
  });
});
test('pages and filters by public labels and key endings, polls only the displayed ids', async () => {
  const { rerender } = render(<ApiKeysCardEditor {...props} />);
  await waitFor(() => expect(useTrafficBatch).toHaveBeenLastCalledWith('api-keys', ids(25), true));
  expect(screen.queryByText('Example 25')).toBeNull();
  expect(screen.getByRole('table').textContent).not.toContain('fake-');
  expect(screen.getAllByText('traffic.concurrency_limit')).toHaveLength(1);
  expect(screen.queryByText('RPM')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'auth_files.pagination_next' }));
  expect(useTrafficBatch).toHaveBeenLastCalledWith('api-keys', ids(29).slice(25), true);
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'Example 28' } });
  expect(useTrafficBatch).toHaveBeenLastCalledWith('api-keys', ['id-28'], true);
  expect(screen.queryByText('Example 27')).toBeNull();
  fireEvent.change(search, { target: { value: '27' } });
  expect(screen.getByText('Example 27')).toBeTruthy();
  expect(useTrafficBatch).toHaveBeenLastCalledWith('api-keys', ['id-27'], true);
  rerender(<ApiKeysCardEditor {...props} active={false} />);
  expect(useTrafficBatch).toHaveBeenLastCalledWith('api-keys', ['id-27'], false);
});

test('filtering or changing pages preserves pending limits and never submits them', async () => {
  const update = vi.spyOn(apiKeysApi, 'updateAdmission');
  render(<ApiKeysCardEditor {...props} />);
  await waitFor(() => expect(useTrafficBatch).toHaveBeenLastCalledWith('api-keys', ids(25), true));
  const table = screen.getByRole('table');
  fireEvent.click(within(table).getByRole('button', { name: /restrictions: Example 1$/ }));
  const limit = () =>
    screen.getByRole('spinbutton', { name: 'traffic.concurrency_limit' }) as HTMLInputElement;
  fireEvent.change(limit(), { target: { value: '9' } });
  fireEvent.click(screen.getByRole('button', { name: 'auth_files.pagination_next' }));
  expect(screen.queryByRole('spinbutton', { name: 'traffic.concurrency_limit' })).toBeNull();
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'not-present' } });
  expect(screen.getByRole('status').textContent).toBe('key_workspace.none');
  fireEvent.change(search, { target: { value: '' } });
  expect(limit().value).toBe('9');
  expect(update).not.toHaveBeenCalled();
});

test('pending limits can be found from a different page and canceled without writing', async () => {
  const update = vi.spyOn(apiKeysApi, 'updateAdmission');
  render(<ApiKeysCardEditor {...props} />);
  const row = () => screen.getByRole('button', { name: /restrictions: Example 1$/ });
  await waitFor(() => expect(useTrafficBatch).toHaveBeenLastCalledWith('api-keys', ids(25), true));
  fireEvent.click(row());
  const limit = () =>
    screen.getByRole('spinbutton', { name: 'traffic.concurrency_limit' }) as HTMLInputElement;
  fireEvent.change(limit(), { target: { value: '6' } });
  fireEvent.click(row());
  fireEvent.click(screen.getByRole('button', { name: 'auth_files.pagination_next' }));
  fireEvent.click(screen.getByRole('button', { name: 'key_workspace.pending' }));
  expect(limit().value).toBe('6');
  expect(useTrafficBatch).toHaveBeenLastCalledWith('api-keys', ['id-1'], true);
  fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
  expect(limit().value).toBe('4');
  expect(screen.queryByRole('button', { name: 'key_workspace.pending' })).toBeNull();
  expect(update).not.toHaveBeenCalled();
});
