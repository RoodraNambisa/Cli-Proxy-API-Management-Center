import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { parse } from 'yaml';
import { afterEach, expect, test, vi } from 'vitest';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import { CONFIG_SEARCH_DEFINITIONS } from '@/components/config/configCatalog';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { useConfigStore } from '@/stores/useConfigStore';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { validCodexStreamTimeout } from '@/utils/codexStreamTimeout';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const initial = useConfigStore.getState().config;
afterEach(() => {
  useConfigStore.setState({ config: initial });
});

test('detects the buffer timeout separately from the existing boolean', () => {
  const onChange = vi.fn();
  const title = 'config_management.visual.sections.network.codex_stream_bootstrap_timeout';
  const view = (enabled: boolean) => (
    <MemoryRouter initialEntries={['/config?section=config-codex-stream-timeout']}>
      <VisualConfigEditor
        baselineValues={DEFAULT_VISUAL_VALUES}
        values={{ ...DEFAULT_VISUAL_VALUES, codexStreamBootstrapBuffering: enabled }}
        onChange={onChange}
        renderRequestBodyPanels={() => null}
      />
    </MemoryRouter>
  );
  useConfigStore.setState({
    config: normalizeConfigResponse({ codex: { 'stream-bootstrap-buffering': true } }),
  });
  const { rerender } = render(view(true));
  expect(screen.queryByLabelText(title)).toBeNull();
  act(() =>
    useConfigStore.setState({
      config: normalizeConfigResponse({ codex: { 'stream-bootstrap-timeout': '' } }),
    })
  );
  fireEvent.change(screen.getByLabelText(title), { target: { value: '20s' } });
  expect(onChange).toHaveBeenCalledWith({ codexStreamBootstrapTimeout: '20s' });
  rerender(view(false));
  expect((screen.getByLabelText(title) as HTMLInputElement).disabled).toBe(true);
  expect(CONFIG_SEARCH_DEFINITIONS.find((item) => item.labelKey === title)?.yamlKeys).toContain(
    'codex.stream-bootstrap-timeout'
  );
});

test('preserves untouched server fields and canonicalizes edits', () => {
  const { result } = renderHook(() => useVisualConfig());
  const yaml = 'codex:\n  streamBootstrapTimeout: 2s\n  future-field: keep\n';
  act(() => result.current.loadVisualValuesFromYaml(yaml));
  expect(result.current.visualValues.codexStreamBootstrapTimeout).toBe('2s');
  act(() => result.current.setVisualValues({ codexStreamBootstrapTimeout: '20' }));
  expect(result.current.visualValidationErrors.codexStreamBootstrapTimeout).toBeTruthy();
  act(() => result.current.setVisualValues({ codexStreamBootstrapTimeout: '1m30s' }));
  expect(result.current.visualDirtyFields).toContain('codexStreamBootstrapTimeout');
  const saved = parse(result.current.applyVisualChangesToYaml(yaml)).codex;
  expect(saved['stream-bootstrap-timeout']).toBe('1m30s');
  expect(saved['future-field']).toBe('keep');
  expect(saved).not.toHaveProperty('streamBootstrapTimeout');
  act(() => result.current.setVisualValues({ codexStreamBootstrapTimeout: '' }));
  expect(parse(result.current.applyVisualChangesToYaml(yaml)).codex).not.toHaveProperty(
    'stream-bootstrap-timeout'
  );
  act(() => result.current.loadVisualValuesFromYaml('codex: {}\n'));
  act(() => result.current.setVisualValues({ codexStreamBootstrapBuffering: true }));
  expect(parse(result.current.applyVisualChangesToYaml('codex: {}\n')).codex).not.toHaveProperty(
    'stream-bootstrap-timeout'
  );
});

test('validates Go durations, unlimited aliases and overflow', () => {
  for (const v of [
    '',
    '0',
    '0s',
    'OFF',
    'never',
    'unlimited',
    'disabled',
    'none',
    '20s',
    '1m0.25s',
    '.5s',
    '100ms',
    '9223372036854775807ns',
  ]) {
    expect(validCodexStreamTimeout(v), v).toBe(true);
  }
  for (const v of ['20', 'x', '-1s', '1.2.3s', '1d', '9223372036854775808ns']) {
    expect(validCodexStreamTimeout(v), v).toBe(false);
  }
});
