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
import { useAuthStore } from '@/stores/useAuthStore';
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
const initialAuth = useAuthStore.getState();
beforeEach(() => {
  vi.spyOn(authFilesApi, 'downloadText').mockResolvedValue(JSON.stringify(raw));
});
afterEach(() => {
  vi.restoreAllMocks();
  useConfigStore.setState(initial, true);
  useAuthStore.setState(initialAuth, true);
});

function Editor({ provider = 'codex' }: { provider?: string }) {
  const state = useAuthFilesPrefixProxyEditor({ disableControls: false, loadFiles: vi.fn() });
  return (
    <>
      <button
        onClick={() => void state.openPrefixProxyEditor({ name: 'fixture.json', type: provider })}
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
  const probe = vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({});
  const patch = vi.spyOn(authFilesApi, 'patchFieldsBatch').mockResolvedValue({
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

it.each(['copilot', 'devin', 'meta', 'google-ultra'])(
  'edits %s OAuth mappings using this connection’s capabilities',
  async (provider) => {
    const caps = { [credentialAliasCapability]: true, 'google-ultra-supported': true };
    useConfigStore.setState({ config: { raw: caps } });
    useAuthStore.setState({ connectionStatus: 'connected' });
    const definitions = vi
      .spyOn(authFilesApi, 'getModelDefinitions')
      .mockImplementation(async (channel) => (channel === provider ? [{ id: 'upstream' }] : []));
    const transport = ['meta', 'devin'].includes(provider)
      ? { auth_kind: 'oauth', api_key: 'fixture' }
      : {};
    vi.mocked(authFilesApi.downloadText).mockResolvedValue(
      JSON.stringify({ ...raw, type: provider, ...transport })
    );
    const probe = vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue(caps);
    const patch = vi.spyOn(authFilesApi, 'patchFieldsBatch').mockResolvedValue({
      status: 'ok',
      matched: 1,
      updated: 1,
      files: ['fixture.json'],
      failed: [],
    });
    render(<Editor provider={provider} />);
    fireEvent.click(screen.getByText('open'));
    const field = await screen.findByDisplayValue('old');
    fireEvent.change(field, { target: { value: 'updated' } });
    const save = screen.getByRole('button', { name: 'common.save' });
    if (provider === 'google-ultra') {
      expect(definitions).not.toHaveBeenCalled();
      probe.mockResolvedValueOnce({ [credentialAliasCapability]: true });
      fireEvent.click(save);
      await waitFor(() => expect(probe).toHaveBeenCalledWith(expect.anything(), '/config'));
      await waitFor(() => expect(save.hasAttribute('disabled')).toBe(false));
      expect(patch).not.toHaveBeenCalled();
    }
    fireEvent.click(save);
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith(
        ['fixture.json'],
        { model_aliases: [{ ...raw['model-aliases'][0], alias: 'updated' }] },
        expect.any(Object)
      )
    );
    expect(definitions).not.toHaveBeenCalledWith('google-ultra');
  }
);

it.each(['devin', 'meta'])('keeps ordinary %s API keys out of OAuth editing', (provider) => {
  const options = [{ value: provider, label: provider }];
  for (const auth_kind of ['api_key', 'apikey', '']) {
    expect(
      canEditCredentialAliases({ type: provider, api_key: 'fixture', auth_kind }, options)
    ).toBe(false);
  }
  expect(
    canEditCredentialAliases({ type: provider, auth_kind: 'oauth', config_id: 'managed' }, options)
  ).toBe(false);
});
