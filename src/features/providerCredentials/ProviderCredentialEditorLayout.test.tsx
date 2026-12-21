import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import * as serviceTier from '@/components/providers/ServiceTierPolicy';
import { ProviderCredentialEditor } from './ProviderCredentialEditor';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { type CredentialDetail } from '@/types/providerCredential';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/services/api/client', () => ({
  apiClient: { captureConnection: () => ({ apiBase: 'fixture' }) },
}));
vi.mock('@/hooks/useChannelProviders', () => ({ useChannelProviders: () => ({ enabled: [] }) }));
vi.mock('@/features/network/useNetworkSupport', () => ({ useNetworkSupport: () => true }));

const fixture: CredentialDetail = {
  id: 'target',
  kind: 'openai',
  revision: 'revision',
  capabilities: { service_tier_policy: true },
  values: {
    'channel-name': 'Test channel',
    'models-mode': 'selected',
    priority: 3,
    models: [{ name: 'first', alias: 'alias', 'display-name': 'First' }, { name: 'custom' }],
  },
};
const button = (name: string) => screen.getByRole('button', { name });
const section = (title: string) => screen.getByText(title).closest('details') as HTMLDetailsElement;
function mount(id?: string) {
  render(<ProviderCredentialEditor id={id} onClose={vi.fn()} onSaved={vi.fn()} />);
}

beforeEach(() => {
  vi.spyOn(providerCredentialsApi, 'get').mockResolvedValue(fixture);
  vi.spyOn(providerCredentialsApi, 'save').mockResolvedValue(undefined);
  vi.spyOn(providerCredentialsApi, 'create').mockResolvedValue({ id: 'new' });
  vi.spyOn(providerCredentialsApi, 'discover').mockResolvedValue([
    { name: 'first' },
    { name: 'second' },
    { name: 'third' },
  ]);
});

it('keeps identity, enabled, priority and tier visible above the optional sections', async () => {
  const tier = vi.spyOn(serviceTier, 'TierEditor');
  mount('target');
  const name = await screen.findByDisplayValue('Test channel');
  for (const control of [
    name,
    screen.getByLabelText('api_credentials.enabled'),
    screen.getByLabelText('api_credentials.priority'),
    button('tier_policy.title'),
  ]) {
    expect(control.closest('details')).toBeNull();
  }
  expect(section('credential_editor.routing').open).toBe(false);
  expect(section('credential_editor.advanced').open).toBe(false);
  expect(tier.mock.lastCall?.[0]).toMatchObject({
    authName: 'target',
    configId: 'target',
    priority: 3,
  });
  fireEvent.click(button('tier_policy.title'));
  fireEvent.keyDown(button('tier_policy.title'), { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(screen.getByRole('dialog').classList.contains('modal-closing')).toBe(false);
});

it('passes the child config identity only for a child, including after editing its parent', async () => {
  const tier = vi.spyOn(serviceTier, 'TierEditor');
  const parent = {
    ...fixture,
    id: 'parent',
    is_parent: true,
    keys: [{ id: 'target', name: 'Child key', disabled: false }],
    values: { ...fixture.values, 'channel-name': 'Parent' },
  };
  vi.mocked(providerCredentialsApi.get).mockImplementation(async (id) =>
    id === 'parent' ? parent : { ...fixture, parent_id: 'parent', parent: parent.values }
  );
  mount('target');
  await screen.findByDisplayValue('Test channel');
  fireEvent.click(button('api_credentials.edit_parent'));
  await screen.findByDisplayValue('Parent');
  expect(tier.mock.lastCall?.[0].authName).toBeUndefined();
  expect(tier.mock.lastCall?.[0].configId).toBeUndefined();
  expect(screen.getByLabelText('api_credentials.proxy').hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByText('api_credentials.channel_keys'));
  fireEvent.click(button('Child key'));
  await screen.findByDisplayValue('Test channel');
  expect(tier.mock.lastCall?.[0]).toMatchObject({ authName: 'target', configId: 'target' });
});

it('filters the discovery catalog without trimming the saved model scope, aliases or manual entries', async () => {
  mount('target');
  await screen.findByDisplayValue('Test channel');
  fireEvent.click(screen.getByText('credential_editor.routing'));
  fireEvent.click(button('api_credentials.fetch_models'));
  const search = await screen.findByRole('searchbox');
  fireEvent.change(search, { target: { value: 'SEC' } });
  expect(screen.queryByRole('checkbox', { name: 'first' })).toBeNull();
  expect(screen.getByText('credential_editor.outside_search')).toBeTruthy();
  fireEvent.click(button('api_credentials.select_filtered'));
  fireEvent.click(button('credential_editor.clear_visible'));
  expect((screen.getByRole('checkbox', { name: 'second' }) as HTMLInputElement).checked).toBe(
    false
  );
  fireEvent.click(button('api_credentials.select_filtered'));
  fireEvent.click(button('api_credentials.apply_models'));
  expect(section('credential_editor.routing').open).toBe(true);
  fireEvent.click(screen.getByText('credential_editor.routing'));
  expect(section('credential_editor.routing').open).toBe(false);
  fireEvent.click(button('common.save'));
  await waitFor(() => expect(providerCredentialsApi.save).toHaveBeenCalledOnce());
  const values = vi.mocked(providerCredentialsApi.save).mock.calls[0][1];
  expect(values['models-mode']).toBe('selected');
  expect(values.models).toEqual([
    { name: 'first', alias: 'alias', 'display-name': 'First' },
    { name: 'custom' },
    { name: 'second' },
  ]);
});

it('does not replace inherited models just because a catalog was searched', async () => {
  vi.mocked(providerCredentialsApi.get).mockResolvedValue({
    ...fixture,
    parent: fixture.values,
    parent_id: 'parent',
    values: { 'channel-name': 'Child', models: null, 'models-mode': null },
  });
  mount('target');
  await screen.findByDisplayValue('Child');
  fireEvent.click(screen.getByText('credential_editor.routing'));
  fireEvent.click(button('api_credentials.fetch_models'));
  const search = await screen.findByRole('searchbox');
  fireEvent.change(search, { target: { value: 'no match' } });
  expect(button('api_credentials.select_filtered').hasAttribute('disabled')).toBe(true);
  fireEvent.keyDown(search, { key: 'Escape' });
  expect((search as HTMLInputElement).value).toBe('');
  expect(screen.getByRole('dialog').classList.contains('modal-closing')).toBe(false);
  fireEvent.click(button('common.save'));
  await waitFor(() => expect(providerCredentialsApi.save).toHaveBeenCalledOnce());
  expect(vi.mocked(providerCredentialsApi.save).mock.calls[0][1]).toMatchObject({
    models: null,
    'models-mode': null,
  });
});

it('opens model setup for creation and reports missing required models in its summary', async () => {
  mount();
  const routing = section('credential_editor.routing');
  expect(routing.open).toBe(true);
  fireEvent.click(screen.getByText('credential_editor.routing'));
  fireEvent.click(button('common.save'));
  await screen.findByRole('alert');
  expect(within(routing).getByText('credential_editor.invalid')).toBeTruthy();
  expect(providerCredentialsApi.create).not.toHaveBeenCalled();
});

it('does not fall back to creation when the current target cannot load', async () => {
  vi.mocked(providerCredentialsApi.get).mockRejectedValue(new Error('load failed'));
  mount('target');
  expect((await screen.findByRole('alert')).textContent).toBe('load failed');
  expect(button('common.save').hasAttribute('disabled')).toBe(true);
  fireEvent.click(button('common.save'));
  expect(providerCredentialsApi.create).not.toHaveBeenCalled();
  expect(providerCredentialsApi.save).not.toHaveBeenCalled();
});

it('preserves all aliases and their independent options in the original order', async () => {
  const models = [
    { name: 'first', alias: 'a', 'display-name': 'First A' },
    { name: 'custom', alias: 'manual' },
    { name: 'first', alias: 'b', 'display-name': 'First B' },
    { name: 'third' },
  ];
  vi.mocked(providerCredentialsApi.get).mockResolvedValue({
    ...fixture,
    values: { ...fixture.values, models },
  });
  mount('target');
  await screen.findByDisplayValue('Test channel');
  fireEvent.click(screen.getByText('credential_editor.routing'));
  fireEvent.click(button('api_credentials.fetch_models'));
  fireEvent.click(await screen.findByRole('checkbox', { name: 'second' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'third' }));
  fireEvent.click(button('api_credentials.apply_models'));
  fireEvent.click(button('common.save'));
  await waitFor(() => expect(providerCredentialsApi.save).toHaveBeenCalledOnce());
  expect(vi.mocked(providerCredentialsApi.save).mock.calls[0][1].models).toEqual([
    ...models.slice(0, 3),
    { name: 'second' },
  ]);
});

it('shares one tier control between aliases and links from the exception summary', async () => {
  vi.mocked(providerCredentialsApi.get).mockResolvedValue({
    ...fixture,
    values: {
      ...fixture.values,
      models: [
        { name: 'first', alias: 'a' },
        { name: 'first', alias: 'b' },
      ],
      'service-tier-models': { first: 'force-fast' },
    },
  });
  mount('target');
  await screen.findByDisplayValue('Test channel');
  fireEvent.click(screen.getByText('tier_policy.exceptions'));
  const jump = await screen.findByRole('button', { name: /first.*tier_policy.force-fast/ });
  expect(screen.getAllByLabelText('tier_policy.title · first')).toHaveLength(1);
  fireEvent.click(jump);
  expect(section('credential_editor.routing').open).toBe(true);
  expect(document.activeElement).toBe(screen.getByLabelText('tier_policy.title · first'));
  expect(providerCredentialsApi.save).not.toHaveBeenCalled();
});
