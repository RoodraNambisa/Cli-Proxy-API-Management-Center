import { providerResponse } from './providerListFixture';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { parse } from 'yaml';
import { AiProvidersCodexEditPage } from '@/pages/AiProvidersCodexEditPage';
import { authFilesApi } from '@/services/api/authFiles';
import { apiClient } from '@/services/api/client';
import { providersApi } from '@/services/api/providers';
import { configFileApi } from '@/services/api/configFile';
import { normalizeConfigResponse, normalizeCodexKeyConfig } from '@/services/api/transformers';
import { useAuthStore, useConfigStore } from '@/stores';
import {
  CODEX_IMAGE_FIELD as field,
  CODEX_IMAGE_CAPABILITY as capability,
} from '@/utils/codexImageGeneration';
import {
  useAuthFilesPrefixProxyEditor,
  buildAuthFileFieldsPatch,
} from '@/features/authFiles/hooks/useAuthFilesPrefixProxyEditor';
import { AuthFilesPrefixProxyEditorModal } from '@/features/authFiles/components/AuthFilesPrefixProxyEditorModal';
import { ProviderCredentialEditor } from '@/features/providerCredentials/ProviderCredentialEditor';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { CONFIG_SEARCH_DEFINITIONS } from '@/components/config/configCatalog';
import en from '@/i18n/locales/en.json';
import ru from '@/i18n/locales/ru.json';
import zhCN from '@/i18n/locales/zh-CN.json';
import zhTW from '@/i18n/locales/zh-TW.json';

const mocks = vi.hoisted(() => ({
  t: (key: string) => key,
  guard: vi.fn(() => ({ allowNextNavigation: vi.fn() })),
}));
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: mocks.t }),
}));
vi.mock('@/hooks/useUnsavedChangesGuard', () => ({ useUnsavedChangesGuard: mocks.guard }));
const enable = (enabled: boolean) =>
  useConfigStore.setState({
    config: normalizeConfigResponse(enabled ? { [capability]: true } : {}),
  });
beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  useAuthStore.setState({ connectionStatus: 'connected' });
  enable(true);
});
const select = () =>
  screen.getByRole('combobox', { name: 'codex_image_policy.label' }) as HTMLSelectElement;
const save = () => fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
function OAuthEditor() {
  const state = useAuthFilesPrefixProxyEditor({
    disableControls: false,
    loadFiles: vi.fn(async () => {}),
  });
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
        onSave={state.handlePrefixProxySave}
        onChange={state.handlePrefixProxyChange}
      />
    </>
  );
}

test.each([false, true, 'passthrough', null] as const)(
  'OAuth changes chat to %s and patches just that field',
  async (mode) => {
    const raw = {
      type: 'codex',
      disable_image_generation: 'chat',
      credential_uid: 'existing',
      note: 'preserve',
    };
    vi.spyOn(authFilesApi, 'downloadText').mockResolvedValue(JSON.stringify(raw));
    const patch = vi.spyOn(authFilesApi, 'patchFieldsBatch').mockResolvedValue({
      status: 'ok',
      matched: 1,
      updated: 1,
      files: ['fixture.json'],
      failed: [],
    });
    render(<OAuthEditor />);
    fireEvent.click(screen.getByText('open'));
    await waitFor(() => expect(select().value).toBe('chat'));
    expect(screen.getByText(/codex_image_policy.hints.chat/)).toBeTruthy();
    fireEvent.change(select(), { target: { value: mode === null ? 'inherit' : String(mode) } });
    const preview = JSON.parse(
      (screen.getByLabelText('auth_files.prefix_proxy_source_label') as HTMLTextAreaElement).value
    );
    expect(preview).toMatchObject({ credential_uid: 'existing', note: 'preserve' });
    expect(preview.disable_image_generation).toBeUndefined();
    expect(preview[field]).toBe(mode ?? undefined);
    save();
    await waitFor(() => expect(patch).toHaveBeenCalledOnce());
    expect(patch.mock.calls[0].slice(0, 2)).toEqual([['fixture.json'], { [field]: mode }]);
    expect(patch.mock.calls[0][2]).toEqual(apiClient.captureConnection());
  }
);

test('the old server hides controls and a raw edit cannot bypass capability detection', async () => {
  enable(false);
  vi.spyOn(authFilesApi, 'downloadText').mockResolvedValue('{"type":"codex"}');
  const write = vi.spyOn(authFilesApi, 'replaceContent');
  render(<OAuthEditor />);
  fireEvent.click(screen.getByText('open'));
  const json = await screen.findByRole('textbox', { name: 'auth_files.prefix_proxy_source_label' });
  expect(screen.queryByLabelText('codex_image_policy.label')).toBeNull();
  fireEvent.change(json, {
    target: { value: '{"type":"codex","disable-image-generation":false}' },
  });
  save();
  await waitFor(() => expect(screen.getByText('codex_image_policy.upgrade')).toBeTruthy());
  expect(write).not.toHaveBeenCalled();
  expect(buildAuthFileFieldsPatch({}, { [field]: true }, false, false)).toEqual({});
});

test.each(['chat', 'inherit'] as const)(
  'API card saves %s by revision and keeps other settings',
  async (choice) => {
    const detail = {
      id: 'stable',
      kind: 'codex' as const,
      revision: 'v1',
      values: { [field]: false, 'channel-name': 'channel', headers: { 'X-Fixture': 'keep' } },
    };
    vi.spyOn(providerCredentialsApi, 'get').mockResolvedValue(detail);
    const patch = vi.spyOn(providerCredentialsApi, 'save').mockResolvedValue({});
    render(<ProviderCredentialEditor id="stable" onClose={vi.fn()} onSaved={vi.fn()} />);
    await screen.findByDisplayValue('channel');
    expect(select().value).toBe('false');
    fireEvent.change(select(), { target: { value: choice } });
    save();
    await waitFor(() => expect(patch).toHaveBeenCalledOnce());
    expect(patch.mock.calls[0][0]).toEqual(detail);
    expect(patch.mock.calls[0][1]).toMatchObject({
      [field]: choice === 'inherit' ? null : 'chat',
      headers: detail.values.headers,
    });
  }
);

test('legacy page tracks a mode-only edit, persists false, and preserves the other channel', async () => {
  const source = [
    { 'api-key': 'fixture', 'base-url': 'https://one.invalid', [field]: 'chat' },
    { 'api-key': 'other', 'base-url': 'https://two.invalid', [field]: true },
  ];
  vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockResolvedValue(
    normalizeConfigResponse({ 'codex-api-key': source }).codexApiKeys
  );
  vi.spyOn(apiClient, 'requestRawAtConnection').mockResolvedValue(providerResponse(source));
  const put = vi.spyOn(apiClient, 'putAtConnection').mockResolvedValue({});
  render(
    <MemoryRouter initialEntries={['/edit/0']}>
      <Routes>
        <Route path="/edit/:index" element={<AiProvidersCodexEditPage />} />
        <Route path="/ai-providers" element={<div>saved</div>} />
      </Routes>
    </MemoryRouter>
  );
  await screen.findByDisplayValue('fixture');
  expect(select().value).toBe('chat');
  fireEvent.change(select(), { target: { value: 'false' } });
  const dirty = (
    mocks.guard.mock.lastCall?.[0] as unknown as { shouldBlock: (value: unknown) => boolean }
  ).shouldBlock({
    currentLocation: { pathname: '/edit/0' },
    nextLocation: { pathname: '/ai-providers' },
  });
  expect(dirty).toBe(true);
  save();
  await screen.findByText('saved');
  expect(put.mock.lastCall?.[2]).toMatchObject([{ [field]: false }, source[1]]);
});

test.each([true, false, 'chat', 'passthrough', null] as const)(
  'legacy and managed serializers round-trip %s',
  async (mode) => {
    const config = normalizeCodexKeyConfig({
      'api-key': 'fixture',
      'base-url': 'https://example.invalid',
      [field]: mode,
    })!;
    expect(config.disableImageGeneration).toBe(mode ?? undefined);
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue({});
    const put = vi.spyOn(apiClient, 'put').mockResolvedValue({});
    const value = { ...config, disableImageGeneration: mode };
    await providersApi.saveCodexConfigs([value]);
    expect((put.mock.lastCall?.[1] as Record<string, unknown>[])[0][field]).toBe(mode ?? undefined);
    await providersApi.updateCodexConfig(0, value);
    expect(patch.mock.lastCall?.[1]).toMatchObject({ index: 0, value: { [field]: mode } });
    await providersApi.updateCodexConfig(0, { ...value, credentialId: 'stable', revision: 'v1' });
    expect(patch.mock.lastCall?.[0]).toBe('/provider-credentials/stable');
    expect(patch.mock.lastCall?.[1]).toMatchObject({ revision: 'v1', values: { [field]: mode } });
  }
);

test('YAML validates merged channel settings and blocks writes to older servers', async () => {
  const yaml =
    'defaults: &key {api-key: fixture, disable-image-generation: false}\ncodex-api-key:\n  - <<: *key\n    base-url: https://example.invalid\n';
  const get = vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({});
  const put = vi.spyOn(apiClient, 'putAtConnection').mockResolvedValue({});
  await expect(configFileApi.saveConfigYaml(yaml)).rejects.toThrow();
  expect(get.mock.calls[0][1]).toBe('/config');
  expect(put).not.toHaveBeenCalled();
  get.mockResolvedValue({ [capability]: true });
  await expect(configFileApi.saveConfigYaml(yaml.replace('false', 'invalid'))).rejects.toThrow();
  expect(put).not.toHaveBeenCalled();
  await configFileApi.saveConfigYaml(yaml);
  expect(put.mock.lastCall?.[2]).toBe(yaml);
});

test('visual edits keep credential policy independent of exclusion rules and aliases', () => {
  const yaml =
    '# keep\ncodex-api-key: [{api-key: fixture, disable-image-generation: chat}]\nauth-model-exclusions: [{providers: [codex], disable-image-generation: true}]\nrequest-retry: 1\n';
  const { result } = renderHook(() => useVisualConfig());
  act(() => result.current.loadVisualValuesFromYaml(yaml));
  act(() => result.current.setVisualValues({ requestRetry: '2' }));
  const updated = result.current.applyVisualChangesToYaml(yaml);
  expect(updated).toContain('# keep');
  for (const key of ['codex-api-key', 'auth-model-exclusions'])
    expect(parse(updated)[key]).toEqual(parse(yaml)[key]);
  expect(
    CONFIG_SEARCH_DEFINITIONS.find((e) => e.id === 'config-codex-credential-images')?.yamlKeys
  ).toContain('codex-api-key[].disable-image-generation');
  for (const lang of [zhCN, zhTW, en, ru]) {
    expect(Object.keys(lang.codex_image_policy.modes)).toHaveLength(5);
    expect(lang.codex_image_policy.hints.chat).toContain('/v1/images/generations');
    expect(lang.codex_image_policy.hints.chat).toContain('/v1/images/edits');
  }
});

test('configuration search is capability gated and links to the Codex credential list', () => {
  const onChange = vi.fn();
  enable(false);
  render(
    <MemoryRouter initialEntries={['/config?section=global-basics']}>
      <Routes>
        <Route
          path="/config"
          element={
            <VisualConfigEditor
              values={DEFAULT_VISUAL_VALUES}
              baselineValues={DEFAULT_VISUAL_VALUES}
              onChange={onChange}
              renderRequestBodyPanels={() => null}
            />
          }
        />
        <Route path="/auth-files" element={<div>credential list</div>} />
      </Routes>
    </MemoryRouter>
  );
  fireEvent.change(screen.getByRole('combobox'), {
    target: { value: 'codex-api-key[0].disable-image-generation' },
  });
  expect(screen.queryByRole('option', { name: /codex_image_policy.label/ })).toBeNull();
  act(() => {
    enable(true);
  });
  fireEvent.click(screen.getByRole('option', { name: /codex_image_policy.label/ }));
  expect(document.getElementById('config-codex-credential-images')?.closest('[hidden]')).toBeNull();
  expect(screen.getByRole('button', { name: 'codex_image_policy.channels' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'codex_image_policy.files' }));
  expect(screen.getByText('credential list')).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
});
