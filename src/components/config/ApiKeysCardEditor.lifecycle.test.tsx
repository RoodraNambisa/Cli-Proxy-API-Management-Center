import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { KeyGroupSession } from '@/components/config/KeyGroupSession';
import { apiKeysApi } from '@/services/api/apiKeys';
import { KeyAdmissionEditor } from '@/features/traffic/KeyAdmissionEditor';
import { ApiKeysCardEditor } from './ApiKeysCardEditor';

vi.mock('react-i18next', async (load) => ({
  ...(await load<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/hooks/useChannelProviders', () => ({ useChannelProviders: () => ({ runtime: [] }) }));
vi.mock('@/features/traffic/useTraffic', () => ({
  useTrafficBatch: () => ({ visible: false, items: {}, stale: false, unsupported: false }),
}));
vi.mock('@/utils/clipboard', () => ({ copyToClipboard: vi.fn(async () => true) }));

const labels = 'config_management.visual.api_keys.';
const button = (name: string) => screen.getByRole('button', { name });
const keys = ['fixture-item-first', 'fixture-item-second'];
const names = { [keys[0]]: 'First', [keys[1]]: 'Second' };
const value = keys.join('\n');
const snapshot = { keys, groups: [], namesSupported: true };
const onChange = vi.fn();

beforeEach(() => {
  onChange.mockClear();
  vi.spyOn(apiKeysApi, 'getAccessSnapshot').mockResolvedValue(snapshot);
});

it('loads only an active saved list and leaves the local form intact during a manual refresh', async () => {
  const read = vi.mocked(apiKeysApi.getAccessSnapshot);
  const props = { value, names, savedValue: value, onChange };
  const view = render(<ApiKeysCardEditor {...props} active={false} />);
  expect(read).not.toHaveBeenCalled();
  view.rerender(<ApiKeysCardEditor {...props} disabled savedValue="" />);
  expect(read).not.toHaveBeenCalled();
  await act(async () => view.rerender(<ApiKeysCardEditor {...props} />));
  view.rerender(<ApiKeysCardEditor {...props} value={value + '\nfixture-extra'} />);
  expect(read).toHaveBeenCalledOnce();
  let finish!: (data: typeof snapshot) => void;
  read.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  fireEvent.click(button(labels + 'provider_refresh'));
  expect(button(labels + 'provider_refresh')).toHaveProperty('disabled', true);
  fireEvent.click(button(labels + 'add'));
  const dialog = within(screen.getByRole('dialog'));
  const name = dialog.getByLabelText(labels + 'name_label');
  expect(name).toHaveProperty('disabled', true);
  const input = dialog.getByLabelText(labels + 'input_label');
  fireEvent.change(input, { target: { value: 'fixture-draft' } });
  await act(async () => {
    finish(snapshot);
  });
  expect(name).toHaveProperty('disabled', false);
  expect(input).toHaveProperty('value', 'fixture-draft');
  expect(read).toHaveBeenCalledTimes(2);
  expect(onChange).not.toHaveBeenCalled();
});

it('uses the filtered row identity and clears fields and errors between edit and add', async () => {
  render(<ApiKeysCardEditor value={value} names={names} onChange={onChange} />);
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'Second' } });
  expect(screen.getByRole('table').textContent).not.toContain(keys[1]);
  fireEvent.click(button('config_management.visual.common.edit'));
  const name = await screen.findByLabelText(labels + 'name_label');
  expect(name).toHaveProperty('value', 'Second');
  const input = screen.getByLabelText(labels + 'input_label');
  expect(input).toHaveProperty('value', keys[1]);
  fireEvent.change(input, { target: { value: keys[0] } });
  fireEvent.click(button('config_management.visual.common.update'));
  expect(screen.getByText('key_workspace.duplicate')).toBeTruthy();
  fireEvent.click(button('config_management.visual.common.cancel'));
  fireEvent.click(button(labels + 'add'));
  expect(screen.getByLabelText(labels + 'input_label')).toHaveProperty('value', '');
  expect(screen.getByLabelText(labels + 'name_label')).toHaveProperty('value', '');
  expect(screen.queryByText('key_workspace.duplicate')).toBeNull();
  expect(search).toHaveProperty('value', 'Second');
  expect(onChange).not.toHaveBeenCalled();
});

it('clears the name alert on input while retaining the unsaved value and its validation hint', async () => {
  await act(async () => {
    render(<ApiKeysCardEditor value={value} names={names} onChange={onChange} />);
  });
  fireEvent.click(button(labels + 'add'));
  const dialog = within(screen.getByRole('dialog'));
  const name = dialog.getByLabelText(labels + 'name_label');
  const input = dialog.getByLabelText(labels + 'input_label');
  fireEvent.change(input, { target: { value: keys[0] } });
  const add = dialog.getByRole('button', { name: 'config_management.visual.common.add' });
  fireEvent.click(add);
  const duplicate = dialog.getByText('key_workspace.duplicate');
  expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(duplicate.id);
  fireEvent.change(name, { target: { value: 'x'.repeat(101) } });
  fireEvent.click(add);
  expect(dialog.getByRole('alert').textContent).toBe(labels + 'name_error');
  expect(name.getAttribute('aria-invalid')).toBe('true');
  fireEvent.change(name, { target: { value: 'corrected' } });
  expect(dialog.queryByRole('alert')).toBeNull();
  expect(name.getAttribute('aria-invalid')).toBe('false');
  expect(dialog.getByText('key_workspace.duplicate')).toBe(duplicate);
  expect(input).toHaveProperty('value', keys[0]);
  expect(onChange).not.toHaveBeenCalled();
});

it('keeps a pending row mounted and reports its draft count until cancellation', async () => {
  const setPending = vi.fn();
  vi.mocked(apiKeysApi.getAccessSnapshot).mockResolvedValue({
    ...snapshot,
    admissionSupported: true,
    groups: [{ apiKey: keys[0], providers: [], concurrencyLimit: 2 }],
  });
  const save = vi
    .spyOn(apiKeysApi, 'updateAdmission')
    .mockRejectedValue(new Error('unexpected write'));
  render(
    <KeyGroupSession.Provider value={{ pending: 0, revision: 0, updates: apiKeysApi, setPending }}>
      <ApiKeysCardEditor value={value} names={names} onChange={onChange} />
    </KeyGroupSession.Provider>
  );
  const row = within(screen.getByRole('row', { name: /First/ }));
  fireEvent.click(row.getByRole('button', { name: /restrictions: First/ }));
  const input = await screen.findByRole('spinbutton', { name: 'traffic.concurrency_limit' });
  fireEvent.change(input, { target: { value: '7' } });
  expect(setPending).toHaveBeenLastCalledWith(1);
  expect(row.getByRole('button', { name: 'config_management.visual.common.edit' })).toHaveProperty(
    'disabled',
    true
  );
  expect(
    row.getByRole('button', { name: 'config_management.visual.common.delete' })
  ).toHaveProperty('disabled', true);
  expect(row.getByRole('button', { name: 'common.copy' })).toHaveProperty('disabled', false);
  expect(button(labels + 'provider_refresh')).toHaveProperty('disabled', true);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Second' } });
  expect(input.isConnected).toBe(true);
  fireEvent.click(button('key_workspace.pending'));
  expect(screen.getByRole('spinbutton', { name: 'traffic.concurrency_limit' })).toBe(input);
  expect(input).toHaveProperty('value', '7');
  fireEvent.click(button('common.cancel'));
  expect(setPending).toHaveBeenLastCalledWith(0);
  expect(button(labels + 'provider_refresh')).toHaveProperty('disabled', false);
  expect(save).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
});

it('loads the replacement immediately even while a previous list is waiting', async () => {
  const read = vi.mocked(apiKeysApi.getAccessSnapshot);
  let finish!: (v: typeof snapshot) => void;
  read
    .mockReturnValueOnce(
      new Promise((r) => {
        finish = r;
      })
    )
    .mockResolvedValueOnce({ ...snapshot, keys: [keys[1]], namesSupported: false });
  const view = render(<ApiKeysCardEditor value={value} names={names} onChange={onChange} />);
  await act(async () =>
    view.rerender(<ApiKeysCardEditor value={keys[1]} names={names} onChange={onChange} />)
  );
  expect(read).toHaveBeenCalledTimes(2);
  fireEvent.click(button(labels + 'add'));
  const name = screen.getByLabelText(labels + 'name_label');
  expect(name).toHaveProperty('disabled', true);
  await act(async () => finish(snapshot));
  expect(name).toHaveProperty('disabled', true);
  expect(read).toHaveBeenCalledTimes(2);
});
it('stops offering old permissions after a refresh fails with no message', async () => {
  const read = vi.mocked(apiKeysApi.getAccessSnapshot);
  read
    .mockResolvedValueOnce({
      ...snapshot,
      admissionSupported: true,
      groups: [{ apiKey: keys[0], providers: [], concurrencyLimit: 2 }],
    })
    .mockRejectedValueOnce({});
  await act(async () => {
    render(<ApiKeysCardEditor value={value} names={names} onChange={onChange} />);
  });
  const row = within(screen.getByRole('row', { name: /First/ }));
  fireEvent.click(row.getByRole('button', { name: /restrictions: First/ }));
  expect(screen.getByRole('spinbutton', { name: 'traffic.concurrency_limit' })).toBeTruthy();
  await act(async () => {
    fireEvent.click(button(labels + 'provider_refresh'));
  });
  expect(screen.queryByRole('spinbutton', { name: 'traffic.concurrency_limit' })).toBeNull();
  expect(screen.getByText(labels + 'provider_load_failed')).toBeTruthy();
});

it('prevents a late admission write from patching a different editor', async () => {
  let done!: (v: unknown) => void;
  const pending = new Promise((resolve) => {
    done = resolve;
  });
  const update = vi.spyOn(apiKeysApi, 'updateAdmission').mockReturnValueOnce(pending);
  const saved = vi.fn();
  const view = render(<KeyAdmissionEditor apiKey={keys[0]} disabled={false} onSaved={saved} />);
  fireEvent.change(screen.getByRole('spinbutton', { name: 'traffic.concurrency_limit' }), {
    target: { value: '5' },
  });
  fireEvent.click(button('traffic.save_limits'));
  expect(update).toHaveBeenCalledOnce();
  view.unmount();
  await act(async () => {
    done({});
    await pending;
  });
  expect(saved).not.toHaveBeenCalled();
});
