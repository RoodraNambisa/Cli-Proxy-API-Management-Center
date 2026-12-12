import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { PrioritySubscriptionOverrides } from './PrioritySubscriptionOverrides';

test('opens the invalid child and edits or removes it without changing its sibling', () => {
  const first = {
    clientId: 'first',
    providers: ['codex'],
    planTypes: ['plus'],
    perAuthRequestLimit: '12',
    perAuthRequestWindowMinutes: '5',
  };
  const second = {
    ...first,
    clientId: 'second',
    credentials: ['demo-id'],
    providers: [],
    planTypes: [],
    perAuthRequestLimit: '',
    perAuthRequestWindowMinutes: '',
  };
  const onChange = vi.fn();
  render(
    <PrioritySubscriptionOverrides
      rule={{ clientId: 'parent', priority: '-2', subscriptionOverrides: [first, second] }}
      savedIds={new Set(['first', 'second'])}
      providerOptions={[]}
      validationErrors={{
        'routingPriorityOverrides.parent.subscriptionOverrides.second.perAuthRequestLimit':
          'routing_subscription_limit_required',
      }}
      disabled={false}
      admissionSupported
      onChange={onChange}
    />
  );

  const table = within(screen.getByRole('table'));
  const editButtons = table
    .getAllByRole('button')
    .filter((button) => button.hasAttribute('aria-expanded'));
  expect(editButtons[0].getAttribute('aria-expanded')).toBe('false');
  expect(editButtons[1].getAttribute('aria-expanded')).toBe('true');
  const limit = table.getByRole('spinbutton', { name: i18n.t('traffic.credential_limit') });
  fireEvent.change(limit, { target: { value: '0' } });
  expect(onChange).toHaveBeenLastCalledWith([first, { ...second, perAuthConcurrency: '0' }]);
  const row = table.getByTitle('demo-id').closest('tr')!;
  fireEvent.click(
    within(row).getByRole('button', { name: i18n.t('config_management.visual.common.delete') })
  );
  expect(onChange).toHaveBeenLastCalledWith([first]);
});
