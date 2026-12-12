import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthFilesPrefixProxyEditorModal } from '@/features/authFiles/components/AuthFilesPrefixProxyEditorModal';
import { useAuthFilesPrefixProxyEditor } from '@/features/authFiles/hooks/useAuthFilesPrefixProxyEditor';
import {
  aliasesInvalid,
  canEditCredentialAliases,
  credentialAliasCapability,
  readCredentialAliases,
} from '@/features/authFiles/credentialAliases';
import { authFilesApi } from '@/services/api/authFiles';
import { apiClient } from '@/services/api/client';
import { useConfigStore } from '@/stores/useConfigStore';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
const raw = {
  type: 'codex',
  'model-aliases': [
    {
      name: 'upstream',
      alias: 'old',
      fork: true,
      'display-name': 'Friendly',
      'force-mapping': true,
    },
  ],
  extension: 'preserve',
};
const initial = useConfigStore.getState();
beforeEach(() => {
  vi.spyOn(authFilesApi, 'downloadText').mockResolvedValue(JSON.stringify(raw));
});
afterEach(() => {
  vi.restoreAllMocks();
  useConfigStore.setState(initial, true);
});

function Editor() {
  const state = useAuthFilesPrefixProxyEditor({ disableControls: false, loadFiles: vi.fn() });
  return (
    <>
      <button
        onClick={() => void state.openPrefixProxyEditor({ name: 'fixture.json', type: 'codex' })}
      >
        open
      </button>
      <AuthFilesPrefixProxyEditorModal
        disableControls={false}
        editor={state.prefixProxyEditor}
        updatedText={state.prefixProxyUpdatedText}
        dirty={state.prefixProxyDirty}
        onClose={state.closePrefixProxyEditor}
        onCopyText={vi.fn()}
        onSave={() => void state.handlePrefixProxySave()}
        onChange={state.handlePrefixProxyChange}
      />
    </>
  );
}

it('patches only canonical mappings on supporting credentials, rechecking server support', async () => {
  const caps = { [credentialAliasCapability]: true };
  useConfigStore.setState({ config: { raw: caps } });
  const probe = vi
    .spyOn(apiClient, 'getAtConnection')
    .mockResolvedValue({});
  const patch = vi
    .spyOn(authFilesApi, 'patchFieldsBatch')
    .mockResolvedValue({
      status: 'ok',
      matched: 1,
      updated: 1,
      files: ['fixture.json'],
      failed: [],
    });
  render(<Editor />);
  fireEvent.click(screen.getByText('open'));
  const alias = await screen.findByDisplayValue('old');
  fireEvent.change(alias, { target: { value: 'upstream' } });
  const save = screen.getByRole('button', { name: 'common.save' });
  expect(save.hasAttribute('disabled')).toBe(true);
  fireEvent.change(alias, { target: { value: 'new' } });
  fireEvent.click(save);
  await waitFor(() => expect(probe).toHaveBeenCalledWith(expect.anything(), '/config'));
  probe.mockResolvedValue(caps);
  expect(patch).not.toHaveBeenCalled();
  await waitFor(() => expect(save.hasAttribute('disabled')).toBe(false));
  fireEvent.click(save);
  await waitFor(() =>
    expect(patch).toHaveBeenCalledWith(
      ['fixture.json'],
      { model_aliases: [{ ...raw['model-aliases'][0], alias: 'new' }] },
      expect.any(Object)
    )
  );
});

it('keeps unsupported credential controls hidden and validates case-insensitive aliases', async () => {
  useConfigStore.setState({ config: { raw: {} } });
  render(<Editor />);
  fireEvent.click(screen.getByText('open'));
  await screen.findByLabelText('auth_files.prefix_proxy_source_label');
  expect(screen.queryByText('oauth_model_alias.credential_title')).toBeNull();
  expect(canEditCredentialAliases({ type: 'codex', auth_kind: 'apikey' })).toBe(false);
  expect(readCredentialAliases({ ...raw, model_aliases: [] })).toEqual([]);
  expect(
    aliasesInvalid([
      { name: 'a', alias: 'public' },
      { name: 'b', alias: 'PUBLIC' },
    ])
  ).toBe(true);
});
