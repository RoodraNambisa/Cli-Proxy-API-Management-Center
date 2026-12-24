import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { parse } from 'yaml';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import i18n from '@/i18n';
import { useConfigStore } from '@/stores/useConfigStore';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';

vi.mock('@/features/traffic/useTraffic', async (original) => ({
  ...(await original<typeof import('@/features/traffic/useTraffic')>()),
  useAdmissionOptions: () => undefined,
}));

function support(value: unknown) {
  useConfigStore.setState({ config: { raw: { 'credential-usage-cost-supported': value } } });
}

beforeEach(() => {
  localStorage.clear();
  support('true');
});

test.each(['zh-CN', 'zh-TW', 'en', 'ru'])(
  'only offers the server cost switch and search result with explicit support in %s',
  async (language) => {
    await i18n.changeLanguage(language);
    const onChange = vi.fn();
    render(
      <MemoryRouter initialEntries={['/config?section=global-interface']}>
        <VisualConfigEditor
          values={DEFAULT_VISUAL_VALUES}
          baselineValues={DEFAULT_VISUAL_VALUES}
          onChange={onChange}
        />
      </MemoryRouter>
    );

    const area = within(document.getElementById('config-traffic-visibility')!);
    const title = i18n.t('traffic.show_credential_cost');
    const search = screen.getByRole('combobox');
    expect(area.queryByRole('checkbox', { name: title })).toBeNull();
    fireEvent.change(search, { target: { value: 'credential-usage-cost' } });
    expect(screen.queryByRole('option')).toBeNull();

    act(() => support(true));
    const toggle = area.getByRole<HTMLInputElement>('checkbox', { name: title });
    expect(toggle.checked).toBe(false);
    for (const name of ['traffic.show_keys', 'traffic.show_credentials']) {
      expect(area.getByRole<HTMLInputElement>('checkbox', { name: i18n.t(name) }).checked).toBe(
        true
      );
    }
    expect(screen.getByRole('option').textContent).toContain(title);
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(document.activeElement).toBe(toggle));
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ credentialUsageCost: true });

    for (const key of [
      'traffic.show_credential_cost',
      'traffic.credential_cost_hint',
      'credential_desk.cost',
      'credential_desk.cost_partial',
      'credential_desk.cost_unavailable',
    ]) {
      expect(i18n.getResource(language, 'translation', key)).toBeTruthy();
    }
  }
);

test('round-trips the cost setting alone and preserves concurrent edits, comments and inherited values', () => {
  support(true);
  const { result } = renderHook(() => useVisualConfig());
  const yaml = '# shared\nmanagement-ui:\n  api-key-traffic: false\n  future: keep\n';
  act(() => result.current.loadVisualValuesFromYaml(yaml));
  expect(result.current.visualValues.credentialUsageCost).toBe(false);
  act(() => result.current.setVisualValues({ credentialUsageCost: true }));
  expect(result.current.visualDirtyFields).toEqual(['credentialUsageCost']);
  const latest = yaml + '  credential-traffic: false\n';
  const saved = result.current.applyVisualChangesToYaml(latest, { strict: true });
  expect(saved).toContain('# shared');
  expect(parse(saved)['management-ui']).toEqual({
    'api-key-traffic': false,
    'credential-traffic': false,
    'credential-usage-cost': true,
    future: 'keep',
  });
  act(() => result.current.loadVisualValuesFromYaml(saved));
  expect(result.current.visualValues.credentialUsageCost).toBe(true);
  expect(result.current.visualDirty).toBe(false);
  const merged =
    'defaults: &prefs {credential-usage-cost: true, future: keep}\nmanagement-ui: {<<: *prefs}\n';
  act(() => result.current.loadVisualValuesFromYaml(merged));
  act(() => result.current.setVisualValues({ credentialUsageCost: false }));
  expect(parse(result.current.applyVisualChangesToYaml(merged))['management-ui']).toEqual({
    'credential-usage-cost': false,
    future: 'keep',
  });
  act(() => support(false));
  expect(result.current.visualDirty).toBe(false);
  expect(result.current.applyVisualChangesToYaml(merged)).toBe(merged);
  act(() =>
    result.current.setVisualValues({
      trafficVisibility: { apiKeyTraffic: true, credentialTraffic: false },
    })
  );
  expect(parse(result.current.applyVisualChangesToYaml(merged))['management-ui']).toEqual({
    'credential-traffic': false,
    'credential-usage-cost': true,
    future: 'keep',
  });
});
