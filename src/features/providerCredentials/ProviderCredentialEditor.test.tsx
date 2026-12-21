import { openModelSettings } from '../../../tests/openModelSettings';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
const mocks = vi.hoisted(() => ({
  definitions: vi.fn(),
  catalog: vi.fn(),
  get: vi.fn(),
  save: vi.fn(),
  create: vi.fn(),
  discover: vi.fn(),
}));
vi.mock('@/stores/useConfigStore', () => ({useConfigStore: (select: (state: unknown) => unknown) =>
  select({ config: { raw: { 'codex-compat-compaction-supported': true, 'gemini-nano-banana-3-supported': true, 'vertex-stream-function-call-arguments-supported':true } } })}));
vi.mock('@/features/network/useNetworkSupport', () => ({ useNetworkSupport: () => true }));

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/services/api/client', () => ({
  apiClient: { captureConnection: () => ({ apiBase: 'fixture' }) },
}));
vi.mock('@/services/api/providerCredentials', () => ({ providerCredentialsApi: mocks }));
vi.mock('@/stores/useAuthStore', () => ({
  useAuthStore: (select: (value: object) => unknown) =>
    select({ connectionStatus: 'connected', apiBase: 'fixture', connectionGeneration: 1 }),
}));
vi.mock('@/services/api/authFiles', () => ({
  authFilesApi: { getModelsForAuthFile:mocks.catalog, probeModel: vi.fn(), getModelDefinitions: mocks.definitions },
}));
vi.mock('@/components/ui/Modal', () => ({
  Modal: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => (
    <div>
      {children}
      {footer}
    </div>
  ),
}));
import { ProviderCredentialEditor } from './ProviderCredentialEditor';
const fixture = {
  id: 'stable-id',
  kind: 'codex',
  revision: 'version-a',
  values: {
    'channel-name': 'Primary',
    'base-url': 'https://example.invalid',
    has_api_key: true,
    'models-mode': 'selected',
    models: [{ name: 'upstream', alias: 'public' }],
    headers: { 'X-Custom': 'keep' },
  },
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.definitions.mockResolvedValue([]);
  mocks.get.mockResolvedValue(fixture);
  mocks.save.mockResolvedValue({ status: 'ok' });
});

it('saves a renamed channel with its original identity and revision and keeps its key', async () => {
  const saved = vi.fn();
  render(<ProviderCredentialEditor id="stable-id" onClose={vi.fn()} onSaved={saved} />);
  fireEvent.change(await screen.findByDisplayValue('Primary'), { target: { value: 'Backup' } });
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(mocks.save.mock.calls[0][0]).toMatchObject({ id: 'stable-id', revision: 'version-a' });
  expect(mocks.save.mock.calls[0][1]).toMatchObject({
    'channel-name': 'Backup',
    'api-key': '',
    headers: { 'X-Custom': 'keep' },
    models: [{ name: 'upstream', alias: 'public' }],
  });
});

it('keeps draft input on conflicts', async () => {
  mocks.save.mockRejectedValue({ status: 409 });
  render(<ProviderCredentialEditor id="stable-id" onClose={vi.fn()} onSaved={vi.fn()} />);
  fireEvent.change(await screen.findByDisplayValue('Primary'), { target: { value: 'My change' } });
  fireEvent.click(screen.getByText('common.save'));
  await screen.findByText('api_credentials.conflict');
  expect(screen.getByDisplayValue('My change')).toBeTruthy();
});

it('restores child model inheritance using explicit nulls', async () => {
  mocks.get.mockResolvedValue({
    ...fixture,
    kind: 'openai',
    parent_id: 'parent',
    parent: { 'channel-name': 'Group', models: [{ name: 'shared' }] },
    values: { ...fixture.values, priority: 0 },
  });
  render(<ProviderCredentialEditor id="stable-id" onClose={vi.fn()} onSaved={vi.fn()} />);
  await screen.findByDisplayValue('Primary');
  fireEvent.click(screen.getByText('api_credentials.inherit_models'));
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  expect(mocks.save.mock.calls[0][1]).toMatchObject({
    models: null,
    'models-mode': null,
    priority: 0,
  });
});

it('fetches a model catalog without saving configuration and exposes actual failure', async () => {
  mocks.discover.mockRejectedValue(new Error('HTTP 401: invalid key'));
  render(<ProviderCredentialEditor id="stable-id" onClose={vi.fn()} onSaved={vi.fn()} />);
  await screen.findByDisplayValue('Primary');
  fireEvent.click(screen.getByText('api_credentials.fetch_models'));
  await screen.findByText('HTTP 401: invalid key');
  expect(mocks.save).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('upstream')).toBeTruthy();
});

it('adds a manual model row and saves its mapping', async () => {
  render(<ProviderCredentialEditor id="stable-id" onClose={vi.fn()} onSaved={vi.fn()} />);
  await screen.findByDisplayValue('Primary');
  fireEvent.click(screen.getByText('api_credentials.add_model'));
  const inputs = screen.getAllByPlaceholderText('model_row.name');
  expect(inputs).toHaveLength(2);
  fireEvent.change(inputs[1], { target: { value: 'manual-upstream' } });
  fireEvent.change(screen.getAllByPlaceholderText('model_row.alias')[1], {
    target: { value: 'manual-alias' },
  });
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  expect(mocks.save.mock.calls[0][1].models).toContainEqual({
    name: 'manual-upstream',
    alias: 'manual-alias',
  });
});

it('reuses discovery briefly and invalidates it when the connection draft changes', async () => {
  mocks.discover.mockResolvedValue([{ name: 'discovered' }]);
  render(<ProviderCredentialEditor id="stable-id" onClose={vi.fn()} onSaved={vi.fn()} />);
  await screen.findByDisplayValue('Primary');
  fireEvent.click(screen.getByText('api_credentials.fetch_models'));
  await screen.findByText('discovered');
  await waitFor(() =>
    expect(
      (screen.getByRole('button', { name: 'api_credentials.fetch_models' }) as HTMLButtonElement)
        .disabled
    ).toBe(false)
  );
  fireEvent.click(screen.getByText('api_credentials.fetch_models'));
  await waitFor(() =>
    expect(
      (screen.getByRole('button', { name: 'api_credentials.fetch_models' }) as HTMLButtonElement)
        .disabled
    ).toBe(false)
  );
  expect(mocks.discover).toHaveBeenCalledOnce();
  fireEvent.change(screen.getByLabelText('api_credentials.priority'), { target: { value: '-5' } });
  fireEvent.click(screen.getByText('api_credentials.fetch_models'));
  await waitFor(() => expect(mocks.discover).toHaveBeenCalledTimes(2));
  expect(mocks.discover.mock.lastCall?.[1].values.priority).toBe(-5);
  await waitFor(() =>
    expect(screen.getByLabelText('api_credentials.proxy').hasAttribute('disabled')).toBe(false)
  );
  fireEvent.change(screen.getByDisplayValue('https://example.invalid'), {
    target: { value: 'https://new.invalid' },
  });
  fireEvent.click(screen.getByText('api_credentials.fetch_models'));
  await waitFor(() => expect(mocks.discover).toHaveBeenCalledTimes(3));
});

it.each([
  [
    { error: 'proxy_unavailable', proxy_pool: 'catalog-pool' },
    'api_credentials.proxy_pool_unavailable',
  ],
  [{ error: 'proxy_unavailable' }, 'api_credentials.proxy_unavailable'],
])('explains a management proxy failure for a draft', async (data, label) => {
  mocks.discover.mockRejectedValue(
    Object.assign(new Error('proxy_unavailable'), { status: 503, data })
  );
  render(<ProviderCredentialEditor onClose={vi.fn()} onSaved={vi.fn()} />);
  fireEvent.click(screen.getByText('api_credentials.fetch_models'));
  expect((await screen.findByRole('alert')).textContent).toBe(label);
});

it('saves the pool override without changing the credential revision or key', async () => {
  mocks.get.mockResolvedValue({
    ...fixture,
    values: { ...fixture.values, 'connection-pool': { enabled: true, 'idle-conn-timeout': '90s' } },
  });
  render(<ProviderCredentialEditor id="stable-id" onClose={vi.fn()} onSaved={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText('network_settings.count'), {
    target: { value: '0' },
  });
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  expect(mocks.save.mock.calls[0][0].revision).toBe('version-a');
  expect(mocks.save.mock.calls[0][1]['connection-pool']).toEqual({
    enabled: true,
    'idle-conn-timeout': '90s',
    'max-idle-conns-per-host': 0,
  });
});

it('adds Nano Banana 3 once to a Gemini selection while preserving existing aliases', async () => {
  mocks.get.mockResolvedValue({ ...fixture, kind: 'gemini' });
  render(<ProviderCredentialEditor id="stable-id" onClose={vi.fn()} onSaved={vi.fn()} />);
  fireEvent.click(await screen.findByText('nano_banana.add'));
  expect(screen.getByText('nano_banana.add').closest('button')?.disabled).toBe(true);
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  expect(mocks.save.mock.calls[0][1].models).toEqual([
    {name:'upstream',alias:'public'}, {name:'gemini-nano-banana-3'},
  ]);
});

it('persists the Vertex streaming arguments switch only on Vertex credentials', async () => {
  mocks.get.mockResolvedValue({ ...fixture, kind: 'vertex' });
  render(<ProviderCredentialEditor id="stable-id" onClose={vi.fn()} onSaved={vi.fn()} />);
  fireEvent.click(await screen.findByRole('checkbox',{name:'vertex_arguments.label'}));
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  expect(mocks.save.mock.calls[0][1]['stream-function-call-arguments']).toBe(true);
});
it('creates a Meta Muse key with discovered models when the backend supports it', async () => {
  mocks.definitions.mockImplementation(async (name) =>
    name === 'meta' ? [{ id: 'muse-demo' }] : []
  );
  mocks.discover.mockResolvedValue([{ name: 'muse-demo' }]);
  mocks.create.mockResolvedValue({ id: 'new-meta' });
  const saved = vi.fn();
  render(<ProviderCredentialEditor onClose={vi.fn()} onSaved={saved} />);
  fireEvent.click(screen.getByText('api_credentials.kinds.codex'));
  fireEvent.click(await screen.findByText('api_credentials.kinds.meta'));
  expect(screen.getByPlaceholderText('https://api.meta.ai/v1')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'fixture-key' } });
  fireEvent.click(screen.getByText('api_credentials.fetch_models'));
  fireEvent.click(await screen.findByText('muse-demo'));
  fireEvent.click(screen.getByText('api_credentials.apply_models'));
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(mocks.create.mock.calls[0][0]).toBe('meta');
  expect(mocks.create.mock.calls[0][1]).toMatchObject({
    'api-key': 'fixture-key',
    'models-mode': 'selected',
    models: [{ name: 'muse-demo' }],
  });
});

it('keeps the image controls out of legacy channel edits without a capability', async () => {
  render(<ProviderCredentialEditor id="stable-id" onClose={vi.fn()} onSaved={vi.fn()} />);
  await screen.findByDisplayValue('Primary');
  expect(screen.queryByLabelText('codex_image_policy.label')).toBeNull();
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  expect(mocks.save.mock.calls[0][1]).not.toHaveProperty('disable-image-generation');
});

it('keeps unfinished reasoning budgets editable and saves the corrected Codex declaration', async () => {
  mocks.get.mockResolvedValue({
    ...fixture,
    values: {
      ...fixture.values,
      models: [
        {
          name: 'upstream',
          alias: 'public',
          'is-compat': true,
          'support-configuration-update': true,
          thinking: { levels: ['low'], modes: ['persistent'], zero_allowed: true },
        },
      ],
    },
  });
  const { container } = render(
    <ProviderCredentialEditor id="stable-id" workModesSupported onClose={vi.fn()} onSaved={vi.fn()} />
  );
  await screen.findByDisplayValue('upstream');
  await openModelSettings();
  expect(screen.getByText('model_row.compaction_cost')).toBeTruthy();
  expect(screen.getByText(/model_compatibility.compaction_hint/)).toBeTruthy();
  const [min, max] = container.querySelectorAll('details input[type="number"]');
  fireEvent.change(min, { target: { value: '1' } });
  expect(screen.getByRole('alert').textContent).toContain('model_thinking.invalid');
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() => expect(screen.getAllByText('model_thinking.invalid')).toHaveLength(2));
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.change(max, { target: { value: '1024' } });
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  expect(mocks.save.mock.calls[0][1].models[0]).toMatchObject({
    name: 'upstream',
    alias: 'public',
    'is-compat': true,
    'support-configuration-update': true,
    thinking: { min: 1, max: 1024, levels: ['low'], modes: ['persistent'], zero_allowed: true },
  });
});

it('uses the upstream model for tier overrides and fetches the catalog only on expansion', async () => {
  const saved = vi.fn();
  mocks.get.mockResolvedValue({ ...fixture, capabilities: { service_tier_policy: true } });
  mocks.catalog.mockResolvedValue([{ id: 'public', upstream_id: 'upstream' }]);
  render(<ProviderCredentialEditor id="stable-id" onClose={vi.fn()} onSaved={saved} />);
  const tier = await screen.findByLabelText('tier_policy.title · upstream');
  expect(mocks.catalog).not.toHaveBeenCalled();
  fireEvent.click(tier);
  fireEvent.click(await screen.findByRole('option', { name: 'tier_policy.force-fast' }));
  fireEvent.click(screen.getByText('tier_policy.exceptions'));
  await waitFor(() => expect(mocks.catalog).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(mocks.save.mock.calls[0][1]).toMatchObject({
    'service-tier-models': { upstream: 'force-fast' },
    'models-mode': 'selected',
    models: [{ name: 'upstream', alias: 'public' }],
  });
});

it('omits tier controls and payload fields when the server lacks support', async () => {
  const saved = vi.fn();
  render(<ProviderCredentialEditor id="stable-id" onClose={vi.fn()} onSaved={saved} />);
  await screen.findByDisplayValue('Primary');
  expect(screen.queryByText('tier_policy.title')).toBeNull();
  fireEvent.click(screen.getByText('common.save'));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(mocks.save.mock.calls[0][1]).not.toHaveProperty('service-tier-policy');
  expect(mocks.save.mock.calls[0][1]).not.toHaveProperty('service-tier-models');
});
