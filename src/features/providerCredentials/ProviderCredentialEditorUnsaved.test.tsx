import { openModelSettings } from '../../../tests/openModelSettings';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConfirmationModal } from '@/components/common/ConfirmationModal';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { type CredentialDetail } from '@/types/providerCredential';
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
  const alias = screen.getByPlaceholderText('model_row.alias');
  change(alias, 'Draft alias');
  click('common.cancel');
  stay();
  change(alias, '');
  click('common.cancel');
  expect(onClose).toHaveBeenCalledOnce();
});

const codex: CredentialDetail = {
  id: 'codex',
  kind: 'codex',
  revision: 'version',
  values: {
    'channel-name': 'Codex',
    'models-mode': 'selected',
    models: [
      {
        name: 'astra',
        alias: 'public',
        'force-mapping': true,
        'display-name': 'Astra',
        thinking: { levels: ['medium'], dynamic_allowed: true },
        unknown: { flag: false },
      },
      { name: 'other', alias: '', 'is-compat': true },
    ],
  },
};

async function editCodex(values: CredentialDetail['values'] = codex.values) {
  const detail = { ...codex, values };
  vi.mocked(providerCredentialsApi.get).mockResolvedValue(detail);
  const editor = mount('codex');
  editor.update('codex');
  await screen.findAllByDisplayValue('astra');
  fireEvent.click(screen.getByText('credential_editor.routing'));
  await openModelSettings();
  return editor;
}

it.each(['codex_work.update', 'model_compatibility.label'])(
  'keeps real changes to %s protected but closes directly after reverting',
  async (label) => {
    const { onClose } = await editCodex();
    const toggle = screen.getByLabelText(label + ' 1');
    fireEvent.click(toggle);
    click('common.cancel');
    stay();
    fireEvent.click(toggle);
    click('common.cancel');
    expect(onClose).toHaveBeenCalledOnce();
    expect(providerCredentialsApi.save).not.toHaveBeenCalled();
    expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
  }
);

it('restores an omitted model scope and preserves the original model data on an unrelated save', async () => {
  const values = { 'channel-name': 'Codex', models: codex.values.models };
  const { onClose } = await editCodex(values);
  const toggle = screen.getByLabelText('codex_work.update 1');
  fireEvent.click(toggle);
  fireEvent.click(toggle);
  change(screen.getByDisplayValue('Codex'), 'Renamed');
  click('common.cancel');
  stay();
  click('common.save');
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  const saved = vi.mocked(providerCredentialsApi.save).mock.calls[0][1];
  expect(saved['models-mode']).toBeUndefined();
  expect(saved.models).toStrictEqual(values.models);
});

it('keeps explicit off when a supported option was enabled originally', async () => {
  const { onClose } = await editCodex();
  await openModelSettings(1);
  fireEvent.click(screen.getByLabelText('model_compatibility.label 2'));
  click('common.cancel');
  stay();
  click('common.save');
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  const saved = vi.mocked(providerCredentialsApi.save).mock.calls[0][1];
  expect(saved.models?.[1]?.['is-compat']).toBe(false);
  expect(saved.models?.[0]).toStrictEqual(codex.values.models?.[0]);
});

it('restores parent model inheritance when a child alias edit is undone', async () => {
  vi.mocked(providerCredentialsApi.get).mockResolvedValue({
    ...child,
    parent: codex.values,
    values: { ...child.values, 'models-mode': null },
  });
  const { onClose } = mount('child');
  const alias = await screen.findByDisplayValue('public');
  fireEvent.click(screen.getByText('credential_editor.routing'));
  change(alias, 'local');
  click('common.cancel');
  stay();
  change(alias, 'public');
  click('common.cancel');
  expect(onClose).toHaveBeenCalledOnce();
});

it('does not prompt when returning to the original service tier rules in a different key order', async () => {
  settings.tiers = true;
  const { onClose } = await editCodex({
    ...codex.values,
    'service-tier-models': { astra: 'force-fast', other: 'force-standard' },
  });
  const tier = screen.getByLabelText('tier_policy.title · astra');
  fireEvent.click(tier);
  fireEvent.click(await screen.findByRole('option', { name: 'tier_policy.follow_global' }));
  click('common.cancel');
  stay();
  fireEvent.click(tier);
  fireEvent.click(await screen.findByRole('option', { name: 'tier_policy.force-fast' }));
  click('common.cancel');
  expect(onClose).toHaveBeenCalledOnce();
});

it('leaves a manually picked scope intact after a model switch round trip', async () => {
  const { onClose } = await editCodex({ ...codex.values, 'models-mode': 'default' });
  click('api_credentials.model_mode');
  fireEvent.click(await screen.findByRole('option', { name: 'api_credentials.selected_models' }));
  const toggle = screen.getByLabelText('codex_work.update 1');
  fireEvent.click(toggle);
  fireEvent.click(toggle);
  click('common.cancel');
  stay();
  expect(onClose).not.toHaveBeenCalled();
  click('api_credentials.model_mode');
  fireEvent.click(await screen.findByRole('option', { name: 'api_credentials.default_models' }));
  click('common.cancel');
  expect(onClose).toHaveBeenCalledOnce();
});

it('keeps an empty new row out of an inherited list and protects a partial alias', async () => {
  vi.mocked(providerCredentialsApi.get).mockResolvedValue({
    ...child,
    parent: codex.values,
    values: { ...child.values, 'models-mode': null },
  });
  const { onClose } = mount('child');
  await screen.findByDisplayValue('public');
  fireEvent.click(screen.getByText('credential_editor.routing'));
  click('api_credentials.add_model');
  const alias = screen.getAllByPlaceholderText('model_row.alias')[2];
  change(alias, 'unfinished');
  click('common.cancel');
  stay();
  change(alias, '');
  change(screen.getByDisplayValue('Child'), 'Renamed child');
  click('common.save');
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(vi.mocked(providerCredentialsApi.save).mock.calls[0][1]).toMatchObject({
    models: null,
    'models-mode': null,
    'channel-name': 'Renamed child',
  });
});

it('saves an alias change without writing a reverted option or rewriting untouched rows', async () => {
  const { onClose } = await editCodex();
  const toggle = screen.getByLabelText('codex_work.update 1');
  change(screen.getByDisplayValue('public'), 'renamed');
  fireEvent.click(toggle);
  fireEvent.click(toggle);
  click('common.save');
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  const models = vi.mocked(providerCredentialsApi.save).mock.calls[0][1].models;
  expect(models?.[0]).toEqual({ ...codex.values.models?.[0], alias: 'renamed' });
  expect(models?.[1]).toStrictEqual(codex.values.models?.[1]);
});

it('treats a default model scope with an empty list like an omitted one', async () => {
  vi.mocked(providerCredentialsApi.get).mockResolvedValue({
    ...codex,
    values: { 'channel-name': 'Empty' },
  });
  const { onClose } = mount('codex');
  await screen.findByDisplayValue('Empty');
  fireEvent.click(screen.getByText('credential_editor.routing'));
  for (const target of ['selected_models', 'default_models']) {
    click('api_credentials.model_mode');
    fireEvent.click(await screen.findByRole('option', { name: 'api_credentials.' + target }));
  }
  click('common.cancel');
  expect(onClose).toHaveBeenCalledOnce();
});

it('closes only model help on Escape and preserves both clean and changed channel fields', async () => {
  const { onClose } = await editCodex();
  const stayInEditor = async () => {
    const help = screen.getAllByRole('button', {
      name: 'config_management.visual.common.read_details',
    })[0];
    fireEvent.click(help);
    expect(screen.getAllByRole('dialog')).toHaveLength(2);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getAllByRole('dialog')[0].classList.contains('modal-closing')).toBe(false);
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
    fireEvent.keyDown(document, { key: 'Escape', repeat: true });
    expect(screen.getByRole('dialog').classList.contains('modal-closing')).toBe(false);
    expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  };
  await stayInEditor();
  const toggle = screen.getByLabelText('codex_work.update 1') as HTMLInputElement;
  fireEvent.click(toggle);
  await stayInEditor();
  expect(toggle.checked).toBe(true);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(prompt()).toBeTruthy();
  stay();
  fireEvent.click(toggle);
  fireEvent.keyDown(document, { key: 'Escape', isComposing: true });
  expect(screen.getByRole('dialog').classList.contains('modal-closing')).toBe(false);
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(providerCredentialsApi.save).not.toHaveBeenCalled();
});

it('keeps a real draft when the settings are collapsed and restores it on expansion', async () => {
  const { onClose } = await editCodex();
  const summary = document.querySelector<HTMLElement>('details[data-configured] > summary')!;
  fireEvent.click(screen.getByLabelText('codex_work.update 1'));
  fireEvent.click(summary);
  await waitFor(() => expect(screen.queryByLabelText('codex_work.update 1')).toBeNull());
  click('common.cancel');
  stay();
  await openModelSettings();
  const toggle = (await screen.findByLabelText('codex_work.update 1')) as HTMLInputElement;
  expect(toggle.checked).toBe(true);
  fireEvent.click(toggle);
  click('common.close');
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(providerCredentialsApi.save).not.toHaveBeenCalled();
});

it('reverts nested defaults without erasing an explicit empty thinking declaration', async () => {
  const { onClose } = await editCodex({
    ...codex.values,
    models: [{ name: 'astra', thinking: {} }],
  });
  for (const label of ['model_thinking.zero', 'model_thinking.dynamic', 'codex_work.ultra']) {
    const toggle = screen.getByLabelText(label + ' 1');
    fireEvent.click(toggle);
    fireEvent.click(toggle);
  }
  const level = screen.getByLabelText('model_thinking.levels 1: high');
  fireEvent.click(level);
  fireEvent.click(level);
  click('common.cancel');
  expect(onClose).toHaveBeenCalledOnce();
});

it('keeps resetting an explicit empty thinking declaration to inheritance dirty', async () => {
  await editCodex({
    ...codex.values,
    models: [{ name: 'astra', thinking: {} }],
  });
  click('model_thinking.reset');
  click('common.cancel');
  expect(prompt()).toBeTruthy();
  stay();
  click('common.save');
  await waitFor(() => expect(providerCredentialsApi.save).toHaveBeenCalledOnce());
  expect(vi.mocked(providerCredentialsApi.save).mock.calls[0][1].models?.[0].thinking).toBeUndefined();
});

it('undoes a nested toggle on an inherited model without creating an empty declaration', async () => {
  const { onClose } = await editCodex({ models: [{ name: 'astra' }] });
  fireEvent.click(screen.getByText('model_thinking.title'));
  const toggle = screen.getByLabelText('model_thinking.zero 1');
  fireEvent.click(toggle);
  click('common.cancel');
  stay();
  fireEvent.click(toggle);
  click('common.cancel');
  expect(onClose).toHaveBeenCalledOnce();
});

it('restores the saved mode order and level spelling after toggling a choice twice', async () => {
  const { onClose } = await editCodex({
    ...codex.values,
    models: [
      {
        name: 'astra',
        thinking: { levels: [' HIGH ', 'medium'], modes: ['persistent', 'ultra'] },
      },
    ],
  });
  for (const label of ['model_thinking.levels 1: high', 'codex_work.persistent 1']) {
    const toggle = screen.getByLabelText(label);
    fireEvent.click(toggle);
    fireEvent.click(toggle);
  }
  click('common.cancel');
  expect(onClose).toHaveBeenCalledOnce();
});

it('uses the saved row when undoing an alias across scope changes', async () => {
  const { onClose } = await editCodex({
    ...codex.values,
    models: [{ name: 'astra', thinking: { zero_allowed: true, future: 1 } }],
  });
  const alias = screen.getByLabelText('model_row.alias 1');
  change(alias, 'temporary');
  for (const scope of ['default_models', 'selected_models']) {
    click('api_credentials.model_mode');
    fireEvent.click(await screen.findByRole('option', { name: 'api_credentials.' + scope }));
  }
  click('common.cancel');
  stay();
  change(screen.getByDisplayValue('temporary'), '');
  click('common.cancel');
  expect(onClose).toHaveBeenCalledOnce();
});

it('keeps explicit off on a shifted alias and omits reverted flags on the next one', async () => {
  const models = [
    { name: 'astra', alias: 'removed' },
    {
      name: 'astra', alias: 'off', 'is-compat': false, 'support-configuration-update': true,
      thinking: { dynamic_allowed: false, future: 'keep' },
    },
    { name: 'astra', alias: 'unset', thinking: { levels: ['low'] } },
  ];
  await editCodex({ ...codex.values, models });
  fireEvent.click(screen.getAllByRole('button', { name: 'common.delete' })[0]);
  await openModelSettings();
  fireEvent.click(screen.getByLabelText('codex_work.update 1'));
  await openModelSettings(1);
  for (const label of ['model_compatibility.label', 'codex_work.update', 'model_thinking.zero']) {
    const toggle = screen.getByLabelText(label + ' 2');
    fireEvent.click(toggle);
    fireEvent.click(toggle);
  }
  change(screen.getByDisplayValue('unset'), 'renamed');
  click('common.cancel');
  stay();
  click('common.save');
  await waitFor(() => expect(providerCredentialsApi.save).toHaveBeenCalledOnce());
  expect(vi.mocked(providerCredentialsApi.save).mock.calls[0][1].models).toStrictEqual([
    { ...models[1], 'support-configuration-update': false },
    { ...models[2], alias: 'renamed' },
  ]);
});

it('blocks a partial alias alongside valid models until its name is supplied', async () => {
  const { onClose } = await editCodex();
  click('api_credentials.add_model');
  change(screen.getByLabelText('model_row.alias 3'), 'unfinished');
  change(screen.getByLabelText('model_row.name 3'), '  ');
  click('common.save');
  expect((await screen.findByRole('alert')).textContent).toBe('notification.openai_model_name_required');
  expect(providerCredentialsApi.save).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  change(screen.getByLabelText('model_row.name 3'), 'third');
  click('common.save');
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(vi.mocked(providerCredentialsApi.save).mock.calls[0][1].models?.[2]).toEqual({
    name: 'third', alias: 'unfinished',
  });
});

it('does not mark an inherited tier as a configured model', async () => {
  settings.tiers = true;
  await editCodex({
    ...codex.values,
    models: [{ name: 'astra' }],
    'service-tier-models': { astra: 'inherit' },
  });
  const panel = screen.getByLabelText('tier_policy.title · astra').closest('details')!;
  expect(panel.dataset.configured).toBe('false');
});

it('keeps the chosen default scope when reverting an option on an already edited row', async () => {
  const { onClose } = await editCodex();
  change(screen.getByDisplayValue('public'), 'new-alias');
  click('api_credentials.model_mode');
  fireEvent.click(await screen.findByRole('option', { name: 'api_credentials.default_models' }));
  const toggle = screen.getByLabelText('codex_work.update 1');
  fireEvent.click(toggle);
  fireEvent.click(toggle);
  click('common.save');
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  const saved = vi.mocked(providerCredentialsApi.save).mock.calls[0][1];
  expect(saved['models-mode']).toBe('default');
  expect(saved.models?.[0]).toEqual({ ...codex.values.models?.[0], alias: 'new-alias' });
});

it('preserves raw thinking flags when only the alias is editable', async () => {
  const model = { name: 'upstream', thinking: { zero_allowed: false, future: 'keep' } };
  vi.mocked(providerCredentialsApi.get).mockResolvedValue({
    ...child,
    values: { 'models-mode': 'selected', models: [model] },
  });
  const { onClose } = mount('child');
  await screen.findByDisplayValue('upstream');
  fireEvent.click(screen.getByText('credential_editor.routing'));
  change(screen.getByLabelText('model_row.alias 1'), 'edited');
  click('common.save');
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(vi.mocked(providerCredentialsApi.save).mock.calls[0][1].models).toStrictEqual([
    { ...model, alias: 'edited' },
  ]);
});
