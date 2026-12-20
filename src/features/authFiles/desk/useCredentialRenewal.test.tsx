import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import type { AuthFileItem } from '@/types';
import { captureAuthFileSnapshotOrder } from '../snapshotOrder';
import type { UseAuthFilesDataResult } from '../hooks/useAuthFilesData';
import { useCredentialRenewal } from './useCredentialRenewal';

vi.mock('../components/CodexReauthorizationDialog', () => ({
  CodexReauthorizationDialog: ({
    available,
    onRefresh,
    onClose,
  }: {
    available: boolean;
    onRefresh: () => Promise<void>;
    onClose: () => void;
  }) => (
    <div role="dialog">
      <button disabled={!available} onClick={() => void onRefresh()}>
        Saved
      </button>
      <button onClick={onClose}>Close</button>
    </div>
  ),
}));

const first: AuthFileItem = {
  name: 'first.json',
  type: 'codex',
  credential_uid: 'first',
  codex_reauthorize_supported: true,
};
const second = { ...first, name: 'second.json', credential_uid: 'second' };
const session = {
  isCurrentLayer: true,
  disableControls: false,
  serverIdMismatch: false,
  connectionGenerationKey: 'one',
};
type Props = {
  files: AuthFileItem[];
  filesSnapshotOrder: number;
  loadFiles: UseAuthFilesDataResult['loadFiles'];
  scope?: typeof session;
};

function RenewalHarness({ files, filesSnapshotOrder, loadFiles, scope = session }: Props) {
  const renewal = useCredentialRenewal(
    scope,
    {
      files,
      filesSnapshotOrder,
      loadFiles,
      loading: false,
      error: '',
      deleting: null,
      statusUpdating: {},
    },
    false,
    false,
    i18n.t
  );
  return (
    <>
      {files.map((file) => {
        const action = renewal.getCodexRenewalActions(file);
        return (
          <button key={file.name} disabled={action.disabled} onClick={() => action.open(file)}>
            {file.name}
          </button>
        );
      })}
      {renewal.warning}
      {renewal.dialog}
    </>
  );
}

const button = (name: string) => screen.getByRole('button', { name });

it('keeps both saved rows blocked until a newer snapshot confirms the latest update', async () => {
  const loadFiles = vi.fn<UseAuthFilesDataResult['loadFiles']>().mockResolvedValue(undefined);
  const props = {
    files: [first, second],
    filesSnapshotOrder: captureAuthFileSnapshotOrder(),
    loadFiles,
  };
  const { rerender } = render(<RenewalHarness {...props} />);
  for (const file of props.files) {
    fireEvent.click(button(file.name));
    fireEvent.click(button('Saved'));
    fireEvent.click(button('Close'));
    expect(loadFiles).toHaveBeenLastCalledWith({ background: true, reportErrorToCaller: true });
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(button(file.name).hasAttribute('disabled')).toBe(true);
  }
  expect(button(first.name).hasAttribute('disabled')).toBe(true);
  loadFiles.mockRejectedValueOnce(new Error('offline'));
  await act(async () => {
    fireEvent.click(button(i18n.t('codex_renewal.refresh')));
  });
  expect(loadFiles).toHaveBeenLastCalledWith({ reportErrorToCaller: true });
  expect(screen.getByRole('alert').textContent).toContain(i18n.t('codex_renewal.refresh_failed'));
  rerender(<RenewalHarness {...props} filesSnapshotOrder={captureAuthFileSnapshotOrder()} />);
  expect(screen.queryByRole('alert')).toBeNull();
  for (const file of props.files) expect(button(file.name).hasAttribute('disabled')).toBe(false);
});

it('pins the original identity and discards the dialog when leaving the current layer', () => {
  const props = {
    files: [first],
    filesSnapshotOrder: captureAuthFileSnapshotOrder(),
    loadFiles: vi.fn(),
  };
  const { rerender } = render(<RenewalHarness {...props} />);
  fireEvent.click(button(first.name));
  expect(button('Saved').hasAttribute('disabled')).toBe(false);
  rerender(<RenewalHarness {...props} files={[{ ...first, credential_uid: 'replacement' }]} />);
  expect(button('Saved').hasAttribute('disabled')).toBe(true);
  rerender(<RenewalHarness {...props} files={[{ ...first, disabled: true }]} />);
  expect(button('Saved').hasAttribute('disabled')).toBe(true);
  rerender(<RenewalHarness {...props} scope={{ ...session, isCurrentLayer: false }} />);
  rerender(<RenewalHarness {...props} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(props.loadFiles).not.toHaveBeenCalled();
});
