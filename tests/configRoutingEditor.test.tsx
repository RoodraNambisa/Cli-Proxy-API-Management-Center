import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { parse } from 'yaml';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { useConfigStore } from '@/stores/useConfigStore';
import { apiClient } from '@/services/api/client';
import en from '@/i18n/locales/en.json';

const i18n = createInstance();
await i18n.init({ lng: 'en', resources: { en: { translation: en } } });
const initial = useConfigStore.getState().config;
beforeEach(() => {
  vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({});
});
afterEach(() => {
  vi.useRealTimers();
  useConfigStore.setState({ config: initial });
  localStorage.clear();
});

const source = `routing:
  strategy: fill-first
  fill-first-range: 2
  claude-code-session-affinity: true
  queue: {enabled: true, max-waiting: 11, wait-timeout-seconds: 10}
  priority-overrides:
    - priority: 0
      strategy: random
      fill-first-range: 0
      queue: {enabled: false, extension: 0}
    - priority: -7
      strategy: fill-first
      queue: {enabled: true, max-waiting: 8, wait-timeout-seconds: 9}
      subscription-overrides:
        - providers: [codex]
          per-auth-request-limit: 20
        - plan-types: [plus]
          credentials: [scope-a, scope-b]
          per-auth-concurrency: 3
          extension: false
`;
const rule = 'routing.priority-overrides[1]';
const subscription = rule + '.subscription-overrides[1]';

function Editor() {
  const state = useVisualConfig();
  const load = state.loadVisualValuesFromYaml;
  useEffect(() => {
    load(source);
  }, [load]);
  return (
    <>
      <VisualConfigEditor
        values={state.visualValues}
        baselineValues={state.baselineValues}
        validationErrors={state.visualValidationErrors}
        dirtyFields={state.visualDirtyFields}
        onChange={state.setVisualValues}
      />
      <output data-testid="preview">
        {state.applyVisualChangesToYaml(source, { strict: true })}
      </output>
    </>
  );
}
function mount(
  raw: Record<string, unknown> = { 'admission-supported': true },
  section = 'global-basics'
) {
  useConfigStore.setState({ config: { raw } });
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/config?section=' + section]}>
        <Editor />
      </MemoryRouter>
    </I18nextProvider>
  );
}
const preview = () => screen.getByTestId('preview').textContent!;
const routing = () => parse(preview()).routing;
const byId = (id: string) => document.getElementById(id)!;
const set = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
async function search(term: string, selector: string) {
  const searchBox = screen.getByRole('combobox');
  set(searchBox, term);
  fireEvent.keyDown(searchBox, { key: 'Enter' });
  await waitFor(() => expect(document.activeElement?.matches(selector), term).toBe(true));
  return document.activeElement as HTMLInputElement;
}
function randomStrategy(control: Element) {
  fireEvent.click(control);
  const label = i18n.t('config_management.visual.sections.network.strategy_random');
  fireEvent.click(screen.getByRole('option', { name: label }));
}

test('keyboard navigation into a populated selector cannot remove a scope or open a picker', async () => {
  mount();
  const input = await search(
    subscription + '.credentials',
    '#rule--7-subscriptions-1-credentials input'
  );
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(preview()).toBe(source);
  expect(screen.queryByRole('dialog')).toBeNull();
  set(input, 'scope-c');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(routing()['priority-overrides'][1]['subscription-overrides'][1]).toEqual({
    'plan-types': ['plus'],
    credentials: ['scope-a', 'scope-b', 'scope-c'],
    'per-auth-concurrency': 3,
    extension: false,
  });
});

test('keeps invalid edits reachable after strategy changes and accepts an explicit correction', async () => {
  mount();
  const field = await search(rule + '.fill-first-range', '#rule--7-fill-first-range');
  set(field, '0');
  randomStrategy(byId('rule--7-strategy'));
  const range = byId('rule--7-fill-first-range');
  expect(range.getAttribute('aria-invalid')).toBe('true');
  expect(routing()['priority-overrides'].map((r: { priority: number }) => r.priority)).toEqual([
    0, -7,
  ]);
  set(range, '4');
  expect(routing()['priority-overrides'][1]['fill-first-range']).toBe(4);
  const inactive = await search(
    'routing.priority-overrides[0].fill-first-range',
    '#rule-0-fill-first-range'
  );
  expect(inactive.value).toBe('0');
  expect(inactive.getAttribute('aria-invalid')).not.toBe('true');
});

test('saves defaults that a fill-first priority still inherits and validates their combination', async () => {
  mount();
  set(await search('routing.fill-first-range', '#config-routing-fill-first-range'), '6');
  randomStrategy(byId('config-routing').querySelector('[aria-haspopup="listbox"]')!);
  const inherited = await search(rule + '.fill-first-range', '#rule--7-fill-first-range');
  expect(inherited.placeholder).toContain('6');
  expect(routing()['fill-first-range']).toBe(6);
  set(
    await search('routing.fill-first-per-auth-rpm', '#config-routing-fill-first-per-auth-rpm'),
    '12'
  );
  const limit = await search(rule + '.fill-first-per-auth-rpm', '#rule--7-fill-first-per-auth-rpm');
  expect(limit.getAttribute('aria-invalid')).toBe('true');
  set(limit, '0');
  expect(limit.getAttribute('aria-invalid')).not.toBe('true');
  expect(routing()['fill-first-per-auth-rpm']).toBe(12);
  expect(routing()['priority-overrides'][1]['fill-first-per-auth-rpm']).toBe(0);
});

test('targets individual queue inputs and explains a disabled queue without changing it', async () => {
  mount();
  for (const [key, id, value] of [
    ['routing', 'config-routing', '11'],
    [rule, 'rule--7', '8'],
  ]) {
    const waiting = await search(key + '.queue.max-waiting', '#' + id + '-queue-max-waiting');
    expect(waiting.value).toBe(value);
    set(waiting, '-1');
    expect(waiting.getAttribute('aria-invalid')).toBe('true');
    set(waiting, value);
    const timeout = await search(
      key + '.queue.wait-timeout-seconds',
      '#' + id + '-queue-wait-timeout-seconds'
    );
    set(timeout, '86401');
    expect(timeout.getAttribute('aria-invalid')).toBe('true');
    expect(waiting.getAttribute('aria-invalid')).not.toBe('true');
    set(timeout, id === 'config-routing' ? '10' : '9');
  }
  const budget = await search(
    'admission.max-queued-requests',
    '#config-routing-max-queued-requests'
  );
  set(budget, '-1');
  expect(budget.getAttribute('aria-invalid')).toBe('true');
  expect(byId('config-routing-concurrency').getAttribute('aria-invalid')).not.toBe('true');
  set(budget, '1024');
  await search('routing.priority-overrides[0].queue.max-waiting', '#rule-0-queue [role="note"]');
  expect(preview()).toBe(source);
});

test('anchors concurrency errors at the global, priority and subscription levels', async () => {
  mount();
  for (const [key, id] of [
    ['routing', 'config-routing'],
    [rule, 'rule--7'],
    [subscription, 'rule--7-subscriptions-1'],
  ]) {
    const control = await search(key + '.per-auth-concurrency', '#' + id + '-concurrency');
    set(control, '-2');
    expect(control.getAttribute('aria-invalid')).toBe('true');
    const other = byId(id + (key === 'routing' ? '-per-auth-request-limit' : '-limit'));
    expect(other.getAttribute('aria-invalid')).not.toBe('true');
    set(control, '0');
    expect(control.getAttribute('aria-invalid')).not.toBe('true');
  }
  const saved = routing()['priority-overrides'][1];
  expect(saved['per-auth-concurrency']).toBe(0);
  expect(saved['subscription-overrides'][1]['per-auth-concurrency']).toBe(0);
});

test('legacy affinity enables rebind until the user disables the effective switch', async () => {
  mount({ 'session-affinity-rebind-supported': true });
  const checkbox = await search(
    'routing.claude-code-session-affinity',
    '#config-session-affinity input'
  );
  expect(checkbox.checked).toBe(true);
  expect(
    within(byId('config-session-affinity')).getByText(/claude-code-session-affinity/)
  ).toBeTruthy();
  expect((byId('config-rebind-policy') as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(checkbox);
  expect((byId('config-rebind-policy') as HTMLButtonElement).disabled).toBe(true);
  expect(routing()).toMatchObject({
    'session-affinity': false,
    'claude-code-session-affinity': false,
  });
  fireEvent.click(checkbox);
  expect(preview()).toBe(source);
});

function pendingAdmission(section: string) {
  vi.useFakeTimers();
  let finish!: (value: unknown) => void;
  const pending = new Promise((done) => {
    finish = done;
  });
  vi.mocked(apiClient.getAtConnection).mockReturnValue(pending);
  mount({}, section);
  const focus = () =>
    act(() => {
      vi.advanceTimersByTime(100);
    });
  focus();
  return async () => {
    await act(async () => finish({ features: { admission: true } }));
    focus();
  };
}

test.each([
  ['config-routing-queue-wait-timeout-seconds', 'config-routing-queue-wait-timeout-seconds'],
  ['config-routing-priority-overrides&priority=-7&field=concurrency', 'rule--7-concurrency'],
])('resolves a deep link to %s only after the legacy options load', async (section, target) => {
  const finish = pendingAdmission(section);
  expect(byId(target)).toBeNull();
  expect(document.activeElement).toBe(document.body);
  await finish();
  expect(document.activeElement?.id).toBe(target);
  expect(preview()).toBe(source);
});

test('a late options response leaves the user in the field they moved to', async () => {
  const finish = pendingAdmission('config-routing-priority-overrides&priority=-7&field=strategy');
  expect(document.activeElement?.id).toBe('rule--7-strategy');
  const field = byId('rule--7-max-retry-credentials');
  field.focus();
  await finish();
  expect(document.activeElement).toBe(field);
});
