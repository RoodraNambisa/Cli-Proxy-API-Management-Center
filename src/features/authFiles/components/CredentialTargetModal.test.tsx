import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { apiKeysApi } from '@/services/api/apiKeys';
import { authFilesApi } from '@/services/api/authFiles';
import { CredentialTargetModal } from './CredentialTargetModal';

const file = {
  name: 'same.json',
  auth_index: 'index',
  credential_revision: 'current',
  routing_alias: 'original',
};
beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.spyOn(apiKeysApi, 'getAccessSnapshot').mockResolvedValue({
    keys: [],
    groups: [],
    credentialTargetingSupported: true,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});
async function edit() {
  const onSaved = vi.fn(async () => {});
  const view = render(<CredentialTargetModal file={file} onClose={vi.fn()} onSaved={onSaved} />);
  const input = await screen.findByLabelText(i18n.t('credential_target.alias'));
  await waitFor(() => expect(input.hasAttribute('disabled')).toBe(false));
  fireEvent.change(input, { target: { value: 'updated' } });
  const save = screen.getByRole('button', { name: i18n.t('common.save') });
  return { view, onSaved, input, save };
}

it('pins the selected account and drops follow-up work after unmount', async () => {
  let done!: () => void;
  const wait = new Promise<void>((resolve) => {
    done = resolve;
  });
  const patch = vi.spyOn(authFilesApi, 'patchFields').mockImplementation(async () => {
    await wait;
    return { status: 'ok' };
  });
  const { view, onSaved, save } = await edit();
  fireEvent.click(save);
  view.unmount();
  await act(async () => {
    done();
    await wait;
  });
  expect(patch).toHaveBeenCalledWith(
    file.name,
    { routing_alias: 'updated' },
    file.credential_revision
  );
  expect(onSaved).not.toHaveBeenCalled();
});
it('keeps the draft visible and disables a changed target', async () => {
  const { view, onSaved, input, save } = await edit();
  view.rerender(
    <CredentialTargetModal file={file} changedTarget onClose={vi.fn()} onSaved={onSaved} />
  );
  expect(input).toHaveProperty('value', 'updated');
  expect(save.hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('alert').textContent).toBe(i18n.t('codex_renewal.changed'));
});
