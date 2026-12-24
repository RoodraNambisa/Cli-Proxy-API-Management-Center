import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { parse } from 'yaml';
import { afterEach, expect, test, vi } from 'vitest';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import {
  CONFIG_SEARCH_DEFINITIONS,
  CONFIG_PAGE_DEFINITIONS,
  configPageHasDirtyFields,
} from '@/components/config/configCatalog';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { useConfigStore } from '@/stores/useConfigStore';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import en from '@/i18n/locales/en.json';
import ru from '@/i18n/locales/ru.json';
import zhCN from '@/i18n/locales/zh-CN.json';
import zhTW from '@/i18n/locales/zh-TW.json';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const initial = useConfigStore.getState().config;
afterEach(() => {
  useConfigStore.setState({ config: initial });
});

test('only offers steering on capable servers, including false defaults', () => {
  const onChange = vi.fn();
  const title = 'config_management.visual.sections.network.codex_response_steering';
  useConfigStore.setState({
    config: normalizeConfigResponse({ codex: { 'stream-bootstrap-timeout': '0' } }),
  });
  render(
    <MemoryRouter initialEntries={['/config?section=config-codex-response-steering']}>
      <VisualConfigEditor
        baselineValues={DEFAULT_VISUAL_VALUES}
        values={DEFAULT_VISUAL_VALUES}
        onChange={onChange}
        renderRequestBodyPanels={() => null}
      />
    </MemoryRouter>
  );
  expect(screen.queryByRole('checkbox', { name: title })).toBeNull();
  act(() =>
    useConfigStore.setState({
      config: normalizeConfigResponse({ codex: { 'response-steering': false } }),
    })
  );
  fireEvent.click(screen.getByRole('checkbox', { name: title }));
  expect(onChange).toHaveBeenCalledWith({ codexResponseSteering: true });
  expect(CONFIG_SEARCH_DEFINITIONS.find((item) => item.labelKey === title)?.yamlKeys).toContain(
    'codex.response-steering'
  );
  for (const locale of [en, ru, zhCN, zhTW]) {
    const labels = locale.config_management.visual.sections.network;
    expect(labels.codex_response_steering).toBeTruthy();
    expect(labels.codex_response_steering_desc).toContain('response.steer');
    expect(labels.codex_stream_bootstrap_timeout).toBeTruthy();
    expect(labels.codex_stream_bootstrap_timeout_desc).toBeTruthy();
    expect(locale.config_management.visual.validation.codex_stream_bootstrap_timeout).toBeTruthy();
  }
});

test('tracks edits, preserves unrelated YAML and never materializes a new default on an old server', () => {
  const { result } = renderHook(() => useVisualConfig());
  const yaml =
    'codex:\n  responseSteering: true\n  stream-bootstrap-timeout: 20s\n  future-field: keep\n';
  act(() => result.current.loadVisualValuesFromYaml(yaml));
  expect(result.current.visualValues.codexResponseSteering).toBe(true);
  act(() => result.current.setVisualValues({ codexResponseSteering: false }));
  const page = CONFIG_PAGE_DEFINITIONS.find((entry) => entry.id === 'provider-codex')!;
  expect(configPageHasDirtyFields(page, result.current.visualDirtyFields)).toBe(true);
  const saved = parse(result.current.applyVisualChangesToYaml(yaml)).codex;
  expect(saved).toMatchObject({
    'response-steering': false,
    'stream-bootstrap-timeout': '20s',
    'future-field': 'keep',
  });
  expect(saved).not.toHaveProperty('responseSteering');
  act(() => result.current.loadVisualValuesFromYaml('codex: {}\n'));
  act(() => result.current.setVisualValues({ codexStreamBootstrapBuffering: true }));
  expect(parse(result.current.applyVisualChangesToYaml('codex: {}\n')).codex).not.toHaveProperty(
    'response-steering'
  );
  act(() => result.current.loadVisualValuesFromYaml('codex:\n  response-steering: "false"\n'));
  expect(result.current.visualParseError).toContain('response-steering');
});
