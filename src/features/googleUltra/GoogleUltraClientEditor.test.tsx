import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GoogleUltraClientEditor } from './GoogleUltraClientEditor';

const panel = vi.hoisted(() => ({
  session: new AbortController(),
  connection: { apiBase: 'https://panel.invalid', managementKey: '', timeout: 1000 },
  tag: '"first"' as string | undefined,
  save: vi.fn(),
  reload: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/stores', () => ({
  useConfigStore: (select: (v: object) => unknown) =>
    select({
      config: { sourceETag: panel.tag },
      fetchConfig: panel.reload,
      clearCache: panel.invalidate,
    }),
}));
vi.mock('@/services/api/client', () => ({
  apiClient: {
    captureConnection: () => panel.connection,
    get sessionSignal() {
      return panel.session.signal;
    },
  },
}));
vi.mock('@/services/api/oauth', () => ({ oauthApi: { saveGoogleUltra: panel.save } }));
const client = { 'client-id': 'fixture', 'client-version': '1' };
function editor(version = '1') {
  return <GoogleUltraClientEditor settings={{ ...client, 'client-version': version }} configured />;
}
function field(key: string) {
  return screen.getByLabelText('google_ultra.' + key) as HTMLInputElement;
}
const set = (key: string, value: string) => fireEvent.change(field(key), { target: { value } });
const save = () => screen.getByText('common.save').closest('button')!;
const reload = () => screen.getByText('config_management.reload');

beforeEach(() => {
  panel.session = new AbortController();
  panel.tag = '"first"';
  panel.save.mockReset().mockResolvedValue({});
  panel.reload.mockReset().mockResolvedValue({ sourceETag: '"current"' });
  panel.invalidate.mockReset();
});
afterEach(() => panel.session.abort());

it('blocks an old editor after sign-out and prevents a late save from refreshing the new login', async () => {
  let finish!: () => void;
  panel.save.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  render(editor());
  set('version', '2');
  fireEvent.click(save());
  expect(panel.save).toHaveBeenCalledOnce();
  panel.session.abort();
  await act(async () => finish());
  expect(panel.reload).not.toHaveBeenCalled();
  expect(panel.invalidate).not.toHaveBeenCalled();
  fireEvent.click(save());
  expect(panel.save).toHaveBeenCalledOnce();
});

it('pins the write to the listed version and distinguishes a saved change from a failed read', async () => {
  panel.reload.mockRejectedValueOnce(new Error('fixture'));
  render(editor());
  set('secret', 'temporary value');
  fireEvent.click(save());
  await screen.findByText('config_management.panel_saved_refresh_failed');
  expect(panel.save).toHaveBeenCalledExactlyOnceWith(
    { ...client, 'client-secret': 'temporary value' },
    {
      connection: panel.connection,
      signal: expect.any(AbortSignal),
      etag: '"first"',
    }
  );
  expect(field('secret').value).toBe('');
  expect(save().disabled).toBe(true);
  fireEvent.click(reload());
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(panel.save).toHaveBeenCalledOnce();
  expect(panel.reload).toHaveBeenCalledTimes(2);
});

it('retains draft edits across a version conflict and reloads without re-sending the secret', async () => {
  panel.save.mockRejectedValueOnce({ status: 412 });
  const view = render(editor());
  set('version', 'draft');
  set('secret', 'new value');
  fireEvent.click(save());
  await screen.findByText('config_management.version_conflict');
  panel.tag = '"current"';
  view.rerender(editor('other'));
  expect(field('version').value).toBe('draft');
  expect(field('secret').value).toBe('new value');
  expect(save().disabled).toBe(true);
  fireEvent.click(reload());
  await waitFor(() => expect(field('version').value).toBe('other'));
  expect(field('secret').value).toBe('');
  expect(panel.save).toHaveBeenCalledOnce();
});

it('follows clean reads, rejects a version change mid-edit and never downgrades a tagged login', async () => {
  const view = render(editor());
  panel.tag = '"changed"';
  view.rerender(editor('2'));
  expect(field('version').value).toBe('2');
  set('version', '3');
  panel.tag = undefined;
  view.rerender(editor('4'));
  expect(field('version').value).toBe('3');
  expect(save().disabled).toBe(true);
  panel.reload.mockResolvedValueOnce({});
  fireEvent.click(reload());
  await waitFor(() => expect(panel.reload).toHaveBeenCalledOnce());
  expect(save().disabled).toBe(true);
  expect(field('version').value).toBe('3');
  expect(panel.save).not.toHaveBeenCalled();
});
