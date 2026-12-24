import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { parse } from 'yaml';
import { afterEach, expect, test, vi } from 'vitest';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import { CONFIG_SEARCH_DEFINITIONS } from '@/components/config/configCatalog';
import { useConfigStore } from '@/stores/useConfigStore';
import { getVisualConfigValidationErrors, useVisualConfig } from '@/hooks/useVisualConfig';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import en from '@/i18n/locales/en.json';
import ru from '@/i18n/locales/ru.json';
import zhCN from '@/i18n/locales/zh-CN.json';
import zhTW from '@/i18n/locales/zh-TW.json';

vi.mock('react-i18next', async (load) => ({
  ...(await load<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const previous = useConfigStore.getState();
afterEach(() => {
  act(() => useConfigStore.setState(previous, true));
  localStorage.clear();
});

test('client tool settings preserve unrelated configuration, aliases and comments', () => {
  const original =
    '# keep\nshared: &settings\n  future: keep\n  enable-tool-search: true\n  web-search-result-cache: {enabled: true, ttl: 2h, limit: 5, extension: 10}\nclient:\n  codex: *settings\n  other: yes\n';
  const { result } = renderHook(() => useVisualConfig());
  act(() => {
    result.current.loadVisualValuesFromYaml(original);
  });
  const tools = result.current.visualValues.codexClientTools;
  expect(tools).toMatchObject({
    toolSearch: true,
    cacheEnabled: true,
    cacheTTL: '2h',
    cacheLimit: '5',
  });
  act(() =>
    result.current.setVisualValues({
      codexClientTools: {
        ...tools,
        applyPatch: true,
        toolSearch: false,
        cacheTTL: '1h30m',
        cacheLimit: '128',
      },
    })
  );
  expect(result.current.visualDirtyFields).toContain('codexClientTools');
  const yaml = result.current.applyVisualChangesToYaml(original);
  const doc = parse(yaml);
  expect(yaml).toContain('# keep');
  expect(doc.shared['enable-tool-search']).toBe(true);
  expect(doc.client.codex).toMatchObject({
    'enable-tool-search': false,
    'enable-apply-patch': true,
    future: 'keep',
    'web-search-result-cache': { enabled: true, ttl: '1h30m', limit: 128, extension: 10 },
  });
  expect(Object.keys(doc)).toEqual(['shared', 'client']);
  act(() => {
    result.current.loadVisualValuesFromYaml(yaml);
  });
  expect(result.current.visualDirty).toBe(false);
  act(() => {
    result.current.loadVisualValuesFromYaml('port: 8317\n');
  });
  act(() => result.current.setVisualValues({ debug: true }));
  expect(parse(result.current.applyVisualChangesToYaml('port: 8317\n')).client).toBeUndefined();
});

test('client capabilities are probed per field and controls follow settings search', () => {
  const onChange = vi.fn();
  const values = {
    ...DEFAULT_VISUAL_VALUES,
    codexClientTools: { ...DEFAULT_VISUAL_VALUES.codexClientTools, cacheEnabled: true },
  };
  const show = (codex: Record<string, unknown>) =>
    act(() => useConfigStore.setState({ config: normalizeConfigResponse({ client: { codex } }) }));
  show({});
  render(
    <MemoryRouter initialEntries={['/config?section=config-codex-tool-search']}>
      <VisualConfigEditor values={values} baselineValues={values} onChange={onChange} />
    </MemoryRouter>
  );
  expect(document.getElementById('config-codex-client-tools')).toBeNull();
  show({
    'enable-tool-search': false,
    'enable-apply-patch': false,
    'web-search-result-cache': { enabled: false },
  });
  fireEvent.click(screen.getByRole('checkbox', { name: 'codex_client_tools.search' }));
  expect(onChange).toHaveBeenCalledWith({
    codexClientTools: { ...values.codexClientTools, toolSearch: true },
  });
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '42' } });
  expect(onChange).toHaveBeenCalledWith({
    codexClientTools: { ...values.codexClientTools, cacheLimit: '42' },
  });
  expect(
    CONFIG_SEARCH_DEFINITIONS.find((item) => item.id === 'config-codex-apply-patch')?.yamlKeys
  ).toContain('client.codex.enable-apply-patch');
  for (const locale of [en, ru, zhCN, zhTW])
    expect(locale.codex_client_tools.patch_hint).toContain('apply_patch');
  show({ 'enable-apply-patch': false });
  expect(document.getElementById('config-codex-search-cache')).toBeNull();
});

test('rejects invalid duration and capacity', () => {
  for (const cacheTTL of ['', '1', '0h', '1d', '-1m', '1h broken']) {
    const errors = getVisualConfigValidationErrors({
      ...DEFAULT_VISUAL_VALUES,
      codexClientTools: {
        ...DEFAULT_VISUAL_VALUES.codexClientTools,
        cacheTTL,
        cacheLimit: '65537',
      },
    });
    expect(errors['codexClientTools.cacheTTL']).toBe('codex_cache_duration');
    expect(errors['codexClientTools.cacheLimit']).toBe('codex_cache_limit');
  }
});

test('session instruction support is independent and uses the inverse disable flag', () => {
  const raw = { client: { codex: { 'disable-session-instructions': false } } };
  useConfigStore.setState({ config: normalizeConfigResponse(raw) });
  const { result } = renderHook(() => useVisualConfig());
  const original = 'client:\n  codex:\n    enable-tool-search: true\n';
  act(() => {
    result.current.loadVisualValuesFromYaml(original);
  });
  const values = result.current.visualValues;
  render(
    <MemoryRouter initialEntries={['/config?section=config-codex-session-instructions']}>
      <VisualConfigEditor
        values={values}
        baselineValues={values}
        onChange={result.current.setVisualValues}
      />
    </MemoryRouter>
  );
  const control = screen.getByRole('checkbox', {
    name: 'codex_client_tools.instructions',
  }) as HTMLInputElement;
  expect(control.checked).toBe(true);
  fireEvent.click(control);
  expect(parse(result.current.applyVisualChangesToYaml(original)).client.codex).toEqual({
    'enable-tool-search': true,
    'disable-session-instructions': true,
  });
  for (const locale of [en, ru, zhCN, zhTW])
    expect(locale.codex_client_tools.instructions_hint).toContain('cpa_session_instructions');
});
