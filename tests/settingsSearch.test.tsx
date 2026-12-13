import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CONFIG_PAGE_DEFINITIONS } from '@/components/config/configCatalog';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import {
  settingsSearch,
  prioritySection,
  tierSection,
  type SettingsCapabilities,
} from '@/features/config/findSettings';
import { readVisualDocument } from '@/features/config/document/read';
import { useConfigStore } from '@/stores/useConfigStore';
import cn from '@/i18n/locales/zh-CN.json';

const i18n = createInstance();
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: cn } } });
vi.mock('@/hooks/useTierSupport', () => ({ useTierSupport: () => true }));
vi.mock('@/features/traffic/useTraffic', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/traffic/useTraffic')>()),
  useAdmissionOptions: () => ({ admission: true }),
}));
const pages = CONFIG_PAGE_DEFINITIONS.map((p) => ({
  ...p,
  title: i18n.t(p.titleKey),
  description: i18n.t(p.descriptionKey),
}));
const caps = { tierSupported: true, admissionSupported: true } as SettingsCapabilities;
const values = readVisualDocument(`routing:
  service-tier-policy: allow-client
  priority-overrides:
    - priority: 5
      service-tier-policy: force-fast
      per-auth-concurrency: 8
    - priority: -5
      service-tier-policy: force-standard
    - priority: 0
      per-auth-request-limit: 40
`);
function find(query: string, options = caps, input = values) {
  return settingsSearch(query, pages, options, input, i18n.t.bind(i18n));
}
const path = 'routing.priority-overrides[].service-tier-policy';

test('ranks request tier and configured overrides ahead of other Fast matches', () => {
  expect(find('Fast')[0]).toMatchObject({ targetId: tierSection, context: '允许客户端选择' });
  expect(find('Fast').every((hit) => !hit.key.includes('chatgpt'))).toBe(true);
  expect(find('强制 Fast').slice(0, 2)).toMatchObject([
    { targetId: prioritySection, priority: '5', field: 'tier', context: '强制 Fast' },
    { targetId: tierSection },
  ]);
  expect(find('force-fast')[0]).toMatchObject({ priority: '5', field: 'tier' });
  expect(
    find('强制 Fast', caps, { ...values, routingServiceTierPolicy: 'force-fast' })[0]
  ).toMatchObject({ targetId: tierSection });
  expect(find(path)[0]).toMatchObject({ targetId: prioritySection, yamlKey: path });
  expect(find(path.replace('[]', '[1]'))[0]).toMatchObject({ priority: '-5', field: 'tier' });
  expect(
    find(path, caps, {
      ...values,
      routingPriorityOverrides: values.routingPriorityOverrides.slice(0, 1),
    })[0]
  ).toMatchObject({ priority: '5', field: 'tier' });
});

test.each([
  ['优先级 5', '5', 'priority'],
  ['priority -5 Fast', '-5', 'tier'],
  ['优先级 0 请求上限', '0', 'limit'],
  ['優先級 5 並發', '5', 'concurrency'],
])('recognizes the number and field in %s', (text, priority, field) => {
  expect(find(text)[0]).toMatchObject({ targetId: prioritySection, priority, field });
});
test('distinguishes credential limits, key limits and priority limits; checks server support', () => {
  const hits = find('并发上限');
  expect(hits[0].targetId).toBe('config-routing-concurrency');
  expect(hits.map((h) => h.label)).toEqual(
    expect.arrayContaining(['客户端密钥限额', '按优先级限额'])
  );
  const legacy = { ...caps, tierSupported: false, admissionSupported: false };
  expect(find(path, legacy).some((h) => h.yamlKey === path)).toBe(false);
  expect(
    find('强制 Fast', legacy).some((h) => h.targetId === tierSection || h.field === 'tier')
  ).toBe(false);
  expect(find('并发上限', legacy).some((h) => h.targetId === 'config-routing-concurrency')).toBe(
    false
  );
});
function Location() {
  const { search } = useLocation();
  return <output data-testid="location">{search}</output>;
}
function renderSettings(page = '/config?section=global-basics') {
  const change = vi.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[page]}>
        <VisualConfigEditor values={values} baselineValues={values} onChange={change} />
        <Location />
      </MemoryRouter>
    </I18nextProvider>
  );
  return change;
}
beforeEach(() => {
  localStorage.clear();
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
test('keyboard selection opens the right priority and focuses the selector without editing', async () => {
  const change = renderSettings();
  fireEvent.keyDown(window, { ctrlKey: true, key: 'k' });
  const box = screen.getByRole('combobox');
  expect(document.activeElement).toBe(box);
  fireEvent.change(box, { target: { value: '强制 Fast' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(document.activeElement?.id).toBe('rule-5-tier'));
  expect(screen.getByTestId('location').textContent).toBe(
    '?section=' + prioritySection + '&priority=5&field=tier'
  );
  expect(change).not.toHaveBeenCalled();
});
test('a deep link opens the concurrency field even on a negative priority', async () => {
  const change = renderSettings(
    '/config?section=' + prioritySection + '&priority=-5&field=concurrency'
  );
  await waitFor(() => expect(document.activeElement?.id).toBe('rule--5-concurrency'));
  expect(change).not.toHaveBeenCalled();
});
test('an unknown priority is only added when explicitly requested', async () => {
  const change = renderSettings();
  const box = screen.getByRole('combobox');
  fireEvent.change(box, { target: { value: '优先级 19' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  const add = await screen.findByRole('button', { name: '新增优先级 19' });
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(add);
  expect(change.mock.calls[0][0].routingPriorityOverrides.at(-1).priority).toBe('19');
});

test('the tier overview links to the original editors and separates client choices from request settings', async () => {
  const previous = useConfigStore.getState().config;
  useConfigStore.setState({ config: { raw: { 'api-credential-management-supported': true } } });
  const change = renderSettings('/config?section=' + tierSection);
  expect(screen.getByRole('link', { name: 'API 渠道' }).getAttribute('href')).toBe(
    '/auth-files?source=api'
  );
  expect(screen.getByRole('link', { name: 'Codex 凭证' }).getAttribute('href')).toBe(
    '/auth-files?provider=codex'
  );
  expect(document.getElementById('routing-service-tier-select')?.textContent).toContain(
    '允许客户端选择'
  );
  act(() => useConfigStore.setState({ config: previous }));
  await waitFor(() => expect(screen.queryByRole('link', { name: 'API 渠道' })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: /优先级 5\s*强制 Fast/ }));
  await waitFor(() => expect(document.activeElement?.id).toBe('rule-5-tier'));
  expect(change).not.toHaveBeenCalled();
});
test('Codex client choices lead to the separate catalog settings', async () => {
  const change = renderSettings('/config?section=' + tierSection);
  fireEvent.click(screen.getByRole('button', { name: /模型规则（0）/ }));
  expect(screen.getByTestId('location').textContent).toBe(
    '?section=config-codex-service-tier-rules'
  );
  expect(document.getElementById('config-codex-service-tier-rules-content')?.hidden).toBe(false);
  expect(change).not.toHaveBeenCalled();
});

test('filters unsupported settings in named, indexed and add-priority searches', () => {
  const legacy = { ...caps, tierSupported: false, admissionSupported: false };
  for (const key of [
    'priority 5 spillover',
    'priority -5 concurrency',
    'priority 8 queue',
    '优先级 5 档位',
    '优先级 5 临时借号',
    '优先级排队',
    'priority tier',
    '優先級 5 並發',
    'routing.priority-overrides[0].subscription-overrides[0].per-auth-concurrency',
    'routing.priority-overrides[0].queue.max-waiting',
    'transient-error-cooldown-seconds',
  ]) {
    expect(find(key, legacy), key).toEqual([]);
  }
  expect(find('priority -5 per-auth-request-limit', legacy)[0]).toMatchObject({ field: 'limit' });
  expect(
    find('transient-error-cooldown-seconds', { ...caps, cooldownSupported: true })[0]
  ).toMatchObject({ targetId: 'cooldown-seconds' });
});
