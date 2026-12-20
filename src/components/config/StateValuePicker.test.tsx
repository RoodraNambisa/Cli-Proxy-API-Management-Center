import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { StateValuePicker, type StateChoice } from './StateValuePicker';

test('a closed picker avoids catalog labels, then pages and finds the last of 10,000 entries', async () => {
  let reads = 0;
  const choices = Array.from(
    { length: 10000 },
    (_, i): StateChoice => ({
      value: 'key-' + i,
      get label() {
        reads++;
        return 'Account ' + i;
      },
      hideValue: true,
    })
  );
  const onChange = vi.fn();
  const view = render(
    <StateValuePicker
      label="Accounts"
      value={[]}
      choices={choices}
      maxItems={100}
      validate={() => undefined}
      emptyLabel="Empty"
      onChange={onChange}
    />
  );
  expect(reads).toBe(0);
  fireEvent.click(
    screen.getByRole('button', { name: new RegExp(i18n.t('codex_state.picker_choose')) })
  );
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getAllByRole('checkbox')).toHaveLength(50);
  expect(reads).toBeLessThan(500);
  fireEvent.click(dialog.getByRole('button', { name: i18n.t('codex_state.picker_more') }));
  expect(dialog.getAllByRole('checkbox')).toHaveLength(100);
  fireEvent.click(dialog.getByLabelText('Account 72'));
  fireEvent.change(dialog.getByRole('searchbox'), { target: { value: 'ACCOUNT 9999' } });
  expect(dialog.getAllByRole('checkbox')).toHaveLength(1);
  fireEvent.click(dialog.getByLabelText('Account 9999'));
  fireEvent.click(dialog.getByRole('button', { name: i18n.t('common.confirm') }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(['key-72', 'key-9999']);
  view.unmount();
});

test('a hidden identifier stays out of chip tooltips and accessible removal labels', () => {
  const onChange = vi.fn();
  const { container } = render(
    <StateValuePicker
      label="Accounts"
      value={['internal-index']}
      choices={[{ value: 'internal-index', label: 'Test account', hideValue: true }]}
      maxItems={2}
      validate={() => undefined}
      emptyLabel="Empty"
      onChange={onChange}
    />
  );
  expect(container.innerHTML).not.toContain('internal-index');
  fireEvent.click(
    screen.getByRole('button', {
      name: i18n.t('codex_state.picker_remove', { value: 'Test account' }),
    })
  );
  expect(onChange).toHaveBeenCalledWith([]);
});
