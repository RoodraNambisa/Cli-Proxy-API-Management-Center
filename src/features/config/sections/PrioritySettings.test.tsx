import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import type { VisualConfigValues } from '@/types/visualConfig';
import { readVisualDocument } from '../document/read';
import { getVisualConfigValidationErrors } from '../document/validation';
import { useCachedSettingsCapabilities } from '../useSettingsCapabilities';
import { useSettingsIssues } from '../useSettingsIssues';
import { PrioritySettings } from './PrioritySettings';

const source = `routing:
  strategy: fill-first
  per-auth-request-limit: 12
  session-affinity-capacity-spillover: true
  priority-overrides:
    - {priority: 1, strategy: random}
    - priority: -2
      per-auth-request-limit: 0
      per-auth-request-window-minutes: 7
      session-affinity-capacity-spillover: false
      service-tier-policy: force-standard
`;
const originalLanguage = i18n.language;
afterEach(async () => {
  await i18n.changeLanguage(originalLanguage);
});

function mount() {
  const baselineValues = readVisualDocument(source);
  const changed = vi.fn<(values: Partial<VisualConfigValues>) => void>();
  function Editor() {
    const [values, setValues] = useState(baselineValues);
    const capabilities = useCachedSettingsCapabilities(true);
    const validationErrors = getVisualConfigValidationErrors(values, baselineValues);
    const onChange = (patch: Partial<VisualConfigValues>) => {
      changed(patch);
      setValues((current) => ({ ...current, ...patch }));
    };
    const form = { values, baselineValues, onChange, validationErrors };
    const issues = useSettingsIssues(form);
    return (
      <PrioritySettings
        {...form}
        {...issues}
        {...capabilities}
        disabled={false}
        dirtyFields={[]}
        chatGptWebConnectionGenerationKey="session"
        focusTarget="config-routing-priority-overrides"
        focusRequest={1}
        activePageId="global-network"
        selectedPriority="-2"
        providerOptions={[]}
        navigate={vi.fn()}
        jumpTo={vi.fn()}
        tierSupported
        spilloverSupported
      />
    );
  }
  render(<Editor />);
  return { changed, baselineValues };
}

const field = (key: string) => document.getElementById('rule--2-' + key)!;

it('preserves the expanded input and client identity after a sibling is removed and the priority is edited', () => {
  const { changed, baselineValues } = mount();
  const target = field('priority');
  const original = baselineValues.routingPriorityOverrides[1];
  const first = screen.getByTitle('1').closest('tr')!;
  fireEvent.click(
    within(first).getByRole('button', { name: i18n.t('config_management.visual.common.delete') })
  );
  expect(field('priority')).toBe(target);
  expect(changed.mock.calls[0][0].routingPriorityOverrides?.[0]).toBe(original);
  fireEvent.change(target, { target: { value: '-3' } });
  expect(target.isConnected).toBe(true);
  expect(target.closest('tr')?.hidden).toBe(false);
  expect(changed).toHaveBeenLastCalledWith({
    routingPriorityOverrides: [{ ...original, priority: '-3' }],
  });
  expect(original.priority).toBe('-2');
});

it.each(['zh-CN', 'zh-TW', 'en', 'ru'])(
  'preserves explicit off and returns to the global spillover policy in %s',
  async (language) => {
    await i18n.changeLanguage(language);
    const { changed, baselineValues } = mount();
    const inherited = i18n.t('tier_policy.follow_global', { value: i18n.t('codex_identity.on') });
    expect(field('spillover').textContent).toContain(i18n.t('codex_identity.off'));
    fireEvent.click(field('spillover'));
    fireEvent.click(screen.getByRole('option', { name: inherited }));
    expect(field('spillover').textContent).toContain(inherited);
    const [first, second] = baselineValues.routingPriorityOverrides;
    expect(changed.mock.calls[0][0].routingPriorityOverrides).toStrictEqual([
      first,
      { ...second, sessionAffinityCapacitySpillover: undefined },
    ]);
  }
);

it('shows the window and generic limit precedence only when the effective request limit is positive', () => {
  mount();
  const row = within(screen.getByTitle('-2').closest('tr')!);
  expect(row.queryByTitle('7')).toBeNull();
  const hint = i18n.t('config_management.visual.sections.network.routing_generic_limit_precedence');
  const rpm = field('fill-first-per-auth-rpm');
  const details = () => document.getElementById(rpm.id + '-details')!.textContent;
  expect(details()).not.toContain(hint);
  fireEvent.change(field('limit'), { target: { value: '' } });
  expect(row.getByTitle('7')).toBeTruthy();
  expect(details()).toContain(hint);
  expect(field('fill-first-per-auth-rpm')).toBe(rpm);
});
