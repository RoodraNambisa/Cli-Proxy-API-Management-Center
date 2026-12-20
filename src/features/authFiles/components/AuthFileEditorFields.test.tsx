import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { authFilesApi } from '@/services/api/authFiles';
import { useAuthFilesPrefixProxyEditor } from '../hooks/useAuthFilesPrefixProxyEditor';
import { AuthFilesPrefixProxyEditorModal } from './AuthFilesPrefixProxyEditorModal';

vi.mock('react-i18next', async (load) => ({
  ...(await load<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/features/proxyIp/useRegionCapability', () => ({
  useProxyRegionCapability: () => false,
}));
vi.mock('@/hooks/useOAuthModelProviders', () => ({ useOAuthModelProviders: () => [] }));

const close = vi.fn();
const copy = vi.fn();
const reload = vi.fn(async () => {});
const button = (name: string) => screen.getByRole('button', { name: 'common.' + name });
const section = (name: string) => screen.getByText('credential_editor.' + name).closest('details')!;
const original = { type: 'claude', priority: 1, note: 'draft' };

function Harness() {
  const editor = useAuthFilesPrefixProxyEditor({ disableControls: false, loadFiles: reload });
  return (
    <>
      {['first.json', 'second.json'].map((name) => (
        <button
          key={name}
          onClick={() => void editor.openPrefixProxyEditor({ name, type: 'claude' })}
        >
          {name}
        </button>
      ))}
      <AuthFilesPrefixProxyEditorModal
        disableControls={false}
        editor={editor.prefixProxyEditor}
        dirty={editor.prefixProxyDirty}
        updatedText={editor.prefixProxyUpdatedText}
        onChange={editor.handlePrefixProxyChange}
        onClose={() => {
          close();
          editor.closePrefixProxyEditor();
        }}
        onCopyText={copy}
        onSave={editor.handlePrefixProxySave}
      />
    </>
  );
}

beforeEach(() => {
  close.mockClear();
  copy.mockClear();
  reload.mockClear();
  vi.spyOn(authFilesApi, 'downloadText').mockResolvedValue(JSON.stringify(original));
});

it('only blocks save for a header validation error after the field has been edited', async () => {
  vi.mocked(authFilesApi.downloadText).mockResolvedValue(
    JSON.stringify({ ...original, headers: { legacy: 1 } })
  );
  render(<Harness />);
  fireEvent.click(screen.getByText('first.json'));
  const note = await screen.findByLabelText('auth_files.note_label');
  expect(within(section('advanced')).getByText('credential_editor.invalid')).toBeTruthy();
  expect(button('save')).toHaveProperty('disabled', true);
  fireEvent.change(note, { target: { value: 'edited' } });
  expect(button('save')).toHaveProperty('disabled', false);
  fireEvent.click(screen.getByText('credential_editor.advanced'));
  const headers = screen.getByLabelText('auth_files.headers_label');
  fireEvent.change(headers, { target: { value: '{"invalid":false}' } });
  expect(button('save')).toHaveProperty('disabled', true);
  expect(button('copy')).toHaveProperty('disabled', true);
  fireEvent.change(headers, { target: { value: '{"valid":"value"}' } });
  expect(button('save')).toHaveProperty('disabled', false);
  expect(section('advanced').open).toBe(true);
});

it('uses the hook dirty flag for cancel and retains raw whitespace for copying without marking the file changed', async () => {
  render(<Harness />);
  fireEvent.click(screen.getByText('first.json'));
  fireEvent.click(await screen.findByText('credential_editor.source'));
  const source = screen.getByLabelText('auth_files.prefix_proxy_source_label');
  const formatted = JSON.stringify(original, null, 4) + '\n';
  fireEvent.change(source, { target: { value: formatted } });
  expect(screen.getByText('common.close')).toBeTruthy();
  expect(button('save')).toHaveProperty('disabled', true);
  fireEvent.click(button('copy'));
  expect(copy).toHaveBeenCalledExactlyOnceWith(formatted);
  fireEvent.change(source, { target: { value: '{"note":' } });
  expect(button('cancel')).toHaveProperty('disabled', false);
  expect(button('save')).toHaveProperty('disabled', true);
  fireEvent.click(button('cancel'));
  expect(close).toHaveBeenCalledOnce();
  expect(reload).not.toHaveBeenCalled();
});

it('retains focus and disclosure state for one file and resets sections for another file', async () => {
  render(<Harness />);
  fireEvent.click(screen.getByText('first.json'));
  fireEvent.click(await screen.findByText('credential_editor.routing'));
  const prefix = screen.getByLabelText('auth_files.prefix_label');
  prefix.focus();
  for (const value of ['a', 'ab', 'abc']) fireEvent.change(prefix, { target: { value } });
  expect(document.activeElement).toBe(prefix);
  expect(section('routing').open).toBe(true);
  fireEvent.click(screen.getByText('second.json'));
  const next = await screen.findByLabelText('auth_files.prefix_label');
  expect(next).not.toBe(prefix);
  expect(next).toHaveProperty('value', '');
  expect(section('routing').open).toBe(false);
  expect(button('save')).toHaveProperty('disabled', true);
});

it('locks dismissal during a save and keeps the draft visible after a write failure', async () => {
  let reject!: (reason: Error) => void;
  const patch = vi.spyOn(authFilesApi, 'patchFieldsBatch').mockReturnValue(
    new Promise((_, fail) => {
      reject = fail;
    })
  );
  render(<Harness />);
  fireEvent.click(screen.getByText('first.json'));
  const note = await screen.findByLabelText('auth_files.note_label');
  fireEvent.change(note, { target: { value: 'preserve this' } });
  fireEvent.click(button('save'));
  for (const key of ['save', 'copy', 'cancel', 'close'])
    expect(button(key)).toHaveProperty('disabled', true);
  fireEvent.keyDown(document, { key: 'Escape' });
  fireEvent.click(button('cancel'));
  expect(close).not.toHaveBeenCalled();
  await act(async () => {
    reject(new Error('failed'));
  });
  expect(patch).toHaveBeenCalledExactlyOnceWith(['first.json'], { note: 'preserve this' });
  expect(screen.getByRole('alert').textContent).toContain('failed');
  expect(note).toHaveProperty('value', 'preserve this');
  expect(button('cancel')).toHaveProperty('disabled', false);
  expect(button('save')).toHaveProperty('disabled', false);
  expect(reload).not.toHaveBeenCalled();
});
