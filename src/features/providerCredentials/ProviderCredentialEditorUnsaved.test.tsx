import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConfirmationModal } from '@/components/common/ConfirmationModal';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { providerCredentialsApi, type CredentialDetail } from './api';
import { ProviderCredentialEditor } from './ProviderCredentialEditor';

const settings = vi.hoisted(() => ({ language: '', tiers: false }));
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => settings.language + key }),
}));
vi.mock('@/services/api/client', () => ({
  apiClient: { captureConnection: () => ({ apiBase: 'fixture' }) },
}));
vi.mock('@/hooks/useChannelProviders', () => ({ useChannelProviders: () => ({ enabled: [] }) }));
vi.mock('@/hooks/useTierSupport', () => ({ useTierSupport: () => settings.tiers }));
vi.mock('@/stores', async () => import('@/stores/useNotificationStore'));

const parent: CredentialDetail = {
  id: 'parent',
  kind: 'openai',
  revision: 'first',
  is_parent: true,
  values: { 'channel-name': 'Parent', priority: 5 },
  keys: [{ id: 'child', name: 'Child key', disabled: false }],
};
const child: CredentialDetail = {
  id: 'child',
  kind: 'openai',
  revision: 'second',
  parent_id: parent.id,
  parent: parent.values,
  values: { 'channel-name': 'Child', priority: null, models: null },
};

function mount(id?: string) {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const view = (target?: string, workModesSupported = false) => (
    <>
      <ConfirmationModal />
      <ProviderCredentialEditor
        id={target}
        onClose={onClose}
        onSaved={onSaved}
        workModesSupported={workModesSupported}
      />
    </>
  );
  const ui = render(view(id));
  return {
    onClose,
    onSaved,
    update: (target?: string) => ui.rerender(view(target, true)),
  };
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const change = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });
const prompt = () => screen.getByRole('dialog', { name: 'common.unsaved_changes_title' });
const stay = () => click('common.stay');

beforeEach(() => {
  settings.language = '';
  settings.tiers = false;
  vi.spyOn(providerCredentialsApi, 'get').mockImplementation(async (id) =>
    id === 'parent' ? parent : child
  );
  vi.spyOn(providerCredentialsApi, 'save').mockResolvedValue({});
  vi.spyOn(providerCredentialsApi, 'create').mockResolvedValue({ id: 'child' });
  vi.spyOn(providerCredentialsApi, 'discover').mockResolvedValue([{ name: 'sample' }]);
});
afterEach(() => useNotificationStore.getState().hideConfirmation());

it('asks in both directions, keeps the current draft on cancel and resets it on discard', async () => {
  const { onClose } = mount('child');
  await screen.findByDisplayValue('Child');
  const priority = screen.getByLabelText('api_credentials.priority');
  change(priority, '0');
  click('api_credentials.edit_parent');
  expect(within(prompt()).getByText('channel_unsaved.switch')).toBeTruthy();
  stay();
  expect((priority as HTMLInputElement).value).toBe('0');
  expect(providerCredentialsApi.get).toHaveBeenCalledOnce();
  click('api_credentials.edit_parent');
  click('channel_unsaved.discard');
  const name = await screen.findByDisplayValue('Parent');
  change(name, 'Different parent');
  fireEvent.click(screen.getByText('api_credentials.channel_keys'));
  click('Child key');
  stay();
  expect(screen.getByDisplayValue('Different parent')).toBeTruthy();
  click('Child key');
  click('channel_unsaved.discard');
  await screen.findByDisplayValue('Child');
  click('common.cancel');
  expect(onClose).toHaveBeenCalledOnce();
  expect(providerCredentialsApi.save).not.toHaveBeenCalled();
});

it('keeps both overlays inert on backdrop clicks and closes only the top dialog on Escape', async () => {
  const { onClose } = mount('child');
  const input = await screen.findByDisplayValue('Child');
  const editor = screen.getByRole('dialog');
  change(input, 'Unsaved name');
  fireEvent.click(editor.parentElement!);
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  input.focus();
  fireEvent.keyDown(input, { key: 'Escape' });
  const confirmation = prompt();
  expect(document.querySelectorAll('.modal-overlay')[1]).toBe(confirmation.parentElement);
  fireEvent.click(confirmation.parentElement!);
  expect(screen.getAllByRole('dialog')).toHaveLength(2);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(editor.classList.contains('modal-closing')).toBe(false);
  await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
  expect(document.activeElement).toBe(input);
  expect(screen.getByDisplayValue('Unsaved name')).toBeTruthy();
  const close = within(editor).getByRole('button', { name: 'common.close' });
  close.focus();
  fireEvent.click(close);
  expect(editor.classList.contains('modal-closing')).toBe(false);
  within(prompt()).getByRole('button', { name: 'common.stay' }).focus();
  stay();
  await waitFor(() => expect(document.activeElement === close).toBe(true));
  expect(onClose).not.toHaveBeenCalled();
  click('common.cancel');
  click('channel_unsaved.discard');
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
});

it('protects a new channel, but leaves directly after reverting all edits', () => {
  const { onClose } = mount();
  const input = screen.getByLabelText('api_credentials.channel_name');
  change(input, 'New');
  click('common.cancel');
  stay();
  change(input, '');
  fireEvent.click(screen.getByLabelText('api_credentials.enabled'));
  fireEvent.click(screen.getByLabelText('api_credentials.enabled'));
  click('common.cancel');
  expect(onClose).toHaveBeenCalledOnce();
  expect(providerCredentialsApi.create).not.toHaveBeenCalled();
});

it('keeps nested Escape handling and preserves drafts across language and capability updates', async () => {
  const { update, onClose } = mount('child');
  change(await screen.findByDisplayValue('Child'), 'Edited');
  fireEvent.click(screen.getByText('credential_editor.routing'));
  click('api_credentials.fetch_models');
  const search = await screen.findByRole('searchbox');
  change(search, 'filter');
  fireEvent.keyDown(search, { key: 'Escape' });
  expect((search as HTMLInputElement).value).toBe('');
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  settings.language = 'other.';
  settings.tiers = true;
  update('child');
  expect(screen.getByDisplayValue('Edited')).toBeTruthy();
  expect(providerCredentialsApi.get).toHaveBeenCalledOnce();
  click('other.tier_policy.title');
  fireEvent.keyDown(screen.getByRole('button', { name: 'other.tier_policy.title' }), {
    key: 'Escape',
  });
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  click('other.common.cancel');
  click('other.common.stay');
  expect(onClose).not.toHaveBeenCalled();
});

it('keeps conflict drafts protected, and a successful retry closes without a prompt', async () => {
  vi.mocked(providerCredentialsApi.save).mockRejectedValueOnce({ status: 409 });
  const { onClose, onSaved } = mount('parent');
  change(await screen.findByDisplayValue('Parent'), 'Edited');
  click('common.save');
  await screen.findByText('api_credentials.conflict');
  click('common.cancel');
  stay();
  click('common.save');
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(onSaved).toHaveBeenCalledOnce();
  expect(providerCredentialsApi.save).toHaveBeenLastCalledWith(
    parent,
    expect.objectContaining({ 'channel-name': 'Edited' }),
    expect.anything(),
    expect.any(AbortSignal)
  );
  expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
});

it('keeps pending child inputs separate from parent edits and clears them on a target change', async () => {
  mount('parent');
  const name = await screen.findByDisplayValue('Parent');
  fireEvent.click(screen.getByText('api_credentials.channel_keys'));
  change(screen.getByLabelText('api_credentials.key_name'), 'Draft child');
  change(screen.getByLabelText('API Key'), 'mock-value');
  click('Child key');
  expect(prompt().textContent).not.toContain('mock-value');
  stay();
  click('common.save');
  expect(within(prompt()).getByText('channel_unsaved.save')).toBeTruthy();
  stay();
  expect(providerCredentialsApi.save).not.toHaveBeenCalled();
  change(name, 'Parent change');
  click('api_credentials.add_key');
  expect(within(prompt()).getByText('channel_unsaved.create')).toBeTruthy();
  stay();
  expect(providerCredentialsApi.create).not.toHaveBeenCalled();
  click('api_credentials.add_key');
  click('channel_unsaved.create_only');
  await screen.findByDisplayValue('Child');
  expect(providerCredentialsApi.create).toHaveBeenCalledOnce();
  click('api_credentials.edit_parent');
  await screen.findByDisplayValue('Parent');
  expect(screen.queryByDisplayValue('mock-value')).toBeNull();
  expect(screen.queryByDisplayValue('Draft child')).toBeNull();
});

it('ignores late loads and drops stale confirmations when the external target changes', async () => {
  let finish!: (value: CredentialDetail) => void;
  vi.mocked(providerCredentialsApi.get).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const { update, onClose } = mount('parent');
  update('child');
  change(await screen.findByDisplayValue('Child'), 'New draft');
  await act(async () => finish(parent));
  expect(screen.getByDisplayValue('New draft')).toBeTruthy();
  expect(vi.mocked(providerCredentialsApi.get).mock.calls[0][2]?.aborted).toBe(true);
  click('common.cancel');
  const stale = useNotificationStore.getState().confirmation.options!;
  update('parent');
  await screen.findByDisplayValue('Parent');
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  await act(async () => stale.onConfirm());
  expect(onClose).not.toHaveBeenCalled();
});

it('does not close the new editor when a previous save resolves late', async () => {
  let finish!: () => void;
  vi.mocked(providerCredentialsApi.save).mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  const { update, onClose, onSaved } = mount('parent');
  change(await screen.findByDisplayValue('Parent'), 'Older draft');
  click('common.save');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  update('child');
  change(await screen.findByDisplayValue('Child'), 'New draft');
  await act(async () => finish());
  expect(onClose).not.toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('New draft')).toBeTruthy();
});

it('does not treat an empty model alias as a change after reverting a draft', async () => {
  vi.mocked(providerCredentialsApi.get).mockResolvedValue({
    ...child,
    values: { 'channel-name': 'Child', models: [{ name: 'model' }], 'models-mode': 'selected' },
  });
  const { onClose } = mount('child');
  await screen.findByDisplayValue('Child');
  fireEvent.click(screen.getByText('credential_editor.routing'));
  const alias = screen.getByPlaceholderText('alias (optional)');
  change(alias, 'Draft alias');
  click('common.cancel');
  stay();
  change(alias, '');
  click('common.cancel');
  expect(onClose).toHaveBeenCalledOnce();
});
