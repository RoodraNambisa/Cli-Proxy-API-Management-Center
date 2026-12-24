import { useEffect } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { parse } from 'yaml';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { useConfigStore } from '@/stores/useConfigStore';
import { prioritySection, tierSection } from '@/features/config/findSettings';
import cn from '@/i18n/locales/zh-CN.json';

vi.mock('@/features/traffic/useTraffic', async (original) => ({
  ...(await original<typeof import('@/features/traffic/useTraffic')>()),
  useAdmissionOptions: () => undefined,
}));

const i18n = createInstance();
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: cn } } });
const original = `max-retry-credentials: 4
routing:
  session-affinity: true
  session-affinity-failover: true
  session-affinity-use-history: false
  session-affinity-ttl: 2h
  session-affinity-rebind-on-models: [demo]
  per-auth-concurrency: 8
  queue: {enabled: true, max-waiting: 10}
  service-tier-policy: allow-client
  priority-overrides:
    - priority: -3
      strategy: random
    - priority: 5
      max-retry-credentials: 2
      per-auth-concurrency: 4
      queue: {enabled: false}
      subscription-overrides:
        - plan-types: [pro]
          per-auth-request-limit: 12
        - plan-types: [plus]
          per-auth-concurrency: 1
`;

function Fixture() {
  const state = useVisualConfig();
  const load = state.loadVisualValuesFromYaml;
  useEffect(() => {
    load(original);
  }, [load]);
  return (
    <>
      <VisualConfigEditor
        sourceYaml={original}
        values={state.visualValues}
        baselineValues={state.baselineValues}
        validationErrors={state.visualValidationErrors}
        dirtyFields={state.visualDirtyFields}
        onChange={state.setVisualValues}
      />
      <output data-testid="yaml">
        {state.applyVisualChangesToYaml(original, { strict: true })}
      </output>
    </>
  );
}

const previous = useConfigStore.getState().config;
beforeEach(() => {
  localStorage.clear();
  useConfigStore.setState({
    config: {
      raw: {
        'admission-supported': true,
        'session-affinity-capacity-spillover-supported': true,
        'session-affinity-rebind-supported': true,
        'service-tier-policy-supported': true,
        'network-settings-supported': true,
      },
    },
  });
});
afterEach(() => {
  useConfigStore.setState({ config: previous });
});

function mount(section = 'global-network') {
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/config?section=' + section]}>
        <Fixture />
      </MemoryRouter>
    </I18nextProvider>
  );
}
const get = (id: string) => document.getElementById(id)!;
const saved = () => parse(screen.getByTestId('yaml').textContent!);
const open = (id: string) => {
  const toggle = get(id).querySelector(`button[aria-controls="${id}-content"]`)!;
  if (toggle.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle);
};
async function jump(key: string, target: string) {
  const box = screen.getByRole('combobox');
  fireEvent.change(box, { target: { value: key } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(document.activeElement?.id).toBe(target));
}

test('renders global defaults before the overview and the priority editor', () => {
  mount();
  const order = Array.from(
    get('network').querySelectorAll('[data-config-target]'),
    (element) => element.id
  );
  expect(order).toEqual([
    'config-network-settings',
    'config-network-proxy',
    'config-network-retry',
    'config-network-routing',
    'config-network-session',
    tierSection,
    prioritySection,
  ]);
  expect(saved()).toEqual(parse(original));
});

test('keeps session switches together and puts TTL, policy and model exceptions in their own rows', async () => {
  mount('config-network-session');
  const switches = get('config-session-affinity').parentElement!;
  expect(switches.querySelectorAll('input[type="checkbox"]')).toHaveLength(8);
  expect(document.getElementById('config-ws-auth')).toBeNull();
  expect(
    switches.querySelector('input:not([type="checkbox"]),[aria-haspopup="listbox"],textarea')
  ).toBeNull();
  const fields = switches.nextElementSibling!;
  expect(fields.contains(get('config-session-affinity-ttl'))).toBe(true);
  expect(fields.contains(get('config-rebind-policy'))).toBe(true);
  expect(fields.nextElementSibling?.contains(get('never-models'))).toBe(true);
  const history = get('config-session-affinity-use-history').querySelector('input')!;
  const lcp = get('config-session-affinity-lcp').querySelector('input')!;
  expect(lcp.disabled).toBe(true);
  fireEvent.click(history);
  expect(lcp.disabled).toBe(false);
  await jump('routing.session-affinity-ttl', 'config-session-affinity-ttl');
  fireEvent.change(get('config-session-affinity-ttl'), { target: { value: '45m' } });
  await jump('routing.session-affinity-rebind-on-models', 'never-models');
  fireEvent.change(get('never-models'), { target: { value: 'demo\nsecond' } });
  expect(saved().routing).toMatchObject({
    'session-affinity-ttl': '45m',
    'session-affinity-rebind-on-models': ['demo', 'second'],
    'session-affinity-use-history': true,
  });
});

test('the ws-auth deep link opens AI Studio and edits only the existing root setting', async () => {
  localStorage.setItem('config-management:config-ai-studio-expanded', 'false');
  mount('config-ws-auth');
  const studio = cn.config_management.visual.sections.ai_studio;
  const toggle = screen.getByRole<HTMLInputElement>('checkbox', { name: studio.ws_auth });
  await waitFor(() => expect(document.activeElement).toBe(toggle));
  expect(get('config-ai-studio').contains(toggle)).toBe(true);
  expect(get('config-ws-auth').textContent).toContain(studio.ws_auth_notice);
  expect(toggle.checked).toBe(false);
  expect(saved()).toEqual(parse(original));
  fireEvent.click(toggle);
  expect(saved()).toEqual({ ...parse(original), 'ws-auth': true });
  expect(get('config-ai-studio').querySelector('[aria-label="modified"]')).toBeTruthy();
  const dirtyPages = document.querySelectorAll('nav button:has([aria-label="modified"])');
  expect(dirtyPages).toHaveLength(1);
  expect(dirtyPages[0].textContent).toBe(
    cn.config_management.settings_center.pages.global_credentials.title
  );
  fireEvent.click(toggle);
  expect(saved()).toEqual(parse(original));
  expect(get('config-ai-studio').querySelector('[aria-label="modified"]')).toBeNull();
});

test('AI Studio owns gateway validation and respects read-only mode', () => {
  const change = vi.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/config?section=global-credentials']}>
        <VisualConfigEditor
          values={{ ...DEFAULT_VISUAL_VALUES, wsAuth: true }}
          baselineValues={DEFAULT_VISUAL_VALUES}
          validationErrors={{ wsAuth: 'network_settings_invalid' }}
          onChange={change}
          disabled
        />
      </MemoryRouter>
    </I18nextProvider>
  );
  expect(get('config-ai-studio').querySelector('button')?.getAttribute('aria-expanded')).toBe(
    'true'
  );
  expect(get('config-ai-studio').querySelector('[role="alert"]')?.textContent).toBe(
    cn.config_management.visual.validation.network_settings_invalid
  );
  const { global_credentials, global_network } = cn.config_management.settings_center.pages;
  expect(screen.getByRole('button', { name: global_network.title })).toBeTruthy();
  const currentPage = within(screen.getByRole('button', { current: 'page' }));
  expect(currentPage.getByText(global_credentials.title)).toBeTruthy();
  expect(currentPage.getByText('1')).toBeTruthy();
  expect(get('config-ws-auth').querySelector('input')).toMatchObject({
    checked: true,
    disabled: true,
  });
  expect(change).not.toHaveBeenCalled();
});

test('searching the AI Studio gateway from network settings focuses the toggle without editing', async () => {
  mount('config-network-session');
  const box = screen.getByRole('combobox');
  for (const term of ['ws-auth', 'AIStudio', 'Google AI Studio', 'WebSocket 鉴权', '/v1/ws']) {
    fireEvent.change(box, { target: { value: term } });
    expect(screen.getAllByRole('option')[0].textContent).toContain('AI Studio WebSocket 网关认证');
  }
  fireEvent.keyDown(box, { key: 'Enter' });
  const toggle = screen.getByRole('checkbox', { name: 'AI Studio WebSocket 网关认证' });
  await waitFor(() => expect(document.activeElement).toBe(toggle));
  expect(localStorage.getItem('config-management:visual-page')).toBe('global-credentials');
  fireEvent.click(get('config-ws-auth').querySelector('button')!);
  expect((await screen.findByRole('dialog')).textContent).toContain(
    cn.config_management.visual.sections.ai_studio.ws_auth_desc
  );
  expect(saved()).toEqual(parse(original));
});

test('keeps retry, capacity and subscription edits independent across search and disclosure changes', async () => {
  mount();
  await jump('max-retry-credentials', 'config-max-retry-credentials');
  expect(document.getElementById(prioritySection + '-content')).toBeNull();
  fireEvent.change(get('config-max-retry-credentials'), { target: { value: '7' } });
  const parent = 'routing.priority-overrides[1]';
  await jump(parent + '.max-retry-credentials', 'rule-5-max-retry-credentials');
  fireEvent.change(get('rule-5-max-retry-credentials'), { target: { value: '0' } });
  await jump(
    parent + '.subscription-overrides[1].per-auth-concurrency',
    'rule-5-subscriptions-1-concurrency'
  );
  const child = get('rule-5-subscriptions-1-concurrency');
  const targets = ['providers', 'plan-types', 'credentials', 'concurrency', 'limit', 'window'];
  const inOrder = [
    get('rule-5-queue'),
    ...targets.map((field) => get('rule-5-subscriptions-1-' + field)),
  ];
  for (const [index, element] of inOrder.slice(1).entries()) {
    expect(
      inOrder[index].compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  }
  fireEvent.change(child, { target: { value: '0' } });
  fireEvent.click(get(prioritySection).querySelector('button[aria-expanded]')!);
  await jump(parent + '.subscription-overrides[1].plan-types', 'rule-5-subscriptions-1-plan-types');
  expect((child as HTMLInputElement).value).toBe('0');
  await jump('routing.per-auth-concurrency', 'config-routing-concurrency');
  fireEvent.change(get('config-routing-concurrency'), { target: { value: '10' } });
  const expected = parse(original);
  expected['max-retry-credentials'] = 7;
  expected.routing['per-auth-concurrency'] = 10;
  const rule = expected.routing['priority-overrides'][1];
  rule['max-retry-credentials'] = 0;
  rule['subscription-overrides'][1]['per-auth-concurrency'] = 0;
  expect(saved()).toEqual(expected);
});

test('keeps disabled capabilities out of the session grid and search without losing saved fields', async () => {
  useConfigStore.setState({ config: { raw: {} } });
  mount('config-session-affinity');
  expect(document.getElementById('config-rebind-policy')).toBeNull();
  expect(document.getElementById('config-session-affinity-capacity-spillover')).toBeNull();
  expect(document.getElementById(tierSection)).toBeNull();
  expect(
    Array.from(get('network').querySelectorAll('[data-config-target]'), (el) => el.id)
  ).toEqual([
    'config-network-proxy',
    'config-network-retry',
    'config-network-routing',
    'config-network-session',
    prioritySection,
  ]);
  open('config-network-routing');
  expect(document.getElementById('config-routing-queue')).toBeNull();
  const box = screen.getByRole('combobox');
  fireEvent.change(box, { target: { value: 'routing.session-affinity-rebind-on' } });
  expect(screen.queryByRole('option')).toBeNull();
  await jump('每轮最多使用凭证数', 'config-max-retry-credentials');
  expect(saved()).toEqual(parse(original));
});
